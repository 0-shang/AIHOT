// Video local disk cache and HTTP range streamer.
// Videos from X/Twitter and RSS are cached on the local disk to allow instant playback
// with full HTTP 206 Partial Content (Range) support, completely avoiding cross-border lag.
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, promises as fs } from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import type { FastifyReply, FastifyRequest } from "fastify";
import { config } from "../config.ts";

const VIDEO_CACHE_DIR = path.join(config.dataDir, "videocache");
let dirEnsured = false;

async function ensureDir() {
  if (dirEnsured) return;
  await fs.mkdir(VIDEO_CACHE_DIR, { recursive: true });
  dirEnsured = true;
}

export function videoCacheKey(url: string): string {
  return createHash("sha256").update(url).digest("hex").slice(0, 32);
}

export function videoFilePath(url: string): string {
  return path.join(VIDEO_CACHE_DIR, `${videoCacheKey(url)}.mp4`);
}

// In-flight download promises to deduplicate concurrent requests for the same video.
const inFlightDownloads = new Map<string, Promise<string | null>>();

// 磁盘配额管理：严格限制最大占用 1.0 GB，触发清理时回退至 750 MB，保证 VPS 永不爆盘
const MAX_CACHE_BYTES = 1024 * 1024 * 1024;
const TARGET_CACHE_BYTES = 750 * 1024 * 1024;

async function cleanOldVideosIfNeeded(): Promise<void> {
  try {
    await ensureDir();
    const files = await fs.readdir(VIDEO_CACHE_DIR);
    const videoFiles: Array<{ path: string; size: number; mtime: number }> = [];
    let totalSize = 0;

    for (const name of files) {
      if (!name.endsWith(".mp4")) continue;
      const fullPath = path.join(VIDEO_CACHE_DIR, name);
      try {
        const stat = await fs.stat(fullPath);
        videoFiles.push({ path: fullPath, size: stat.size, mtime: stat.mtimeMs });
        totalSize += stat.size;
      } catch {
        // ignore
      }
    }

    if (totalSize <= MAX_CACHE_BYTES) return;

    // 按修改时间从旧到新排序，最老的视频最先被淘汰
    videoFiles.sort((a, b) => a.mtime - b.mtime);

    for (const file of videoFiles) {
      try {
        await fs.unlink(file.path);
        totalSize -= file.size;
        if (totalSize <= TARGET_CACHE_BYTES) break;
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore
  }
}

interface ActiveSession {
  totalSize: number;
  contentType: string;
  headBuffer: Buffer;
  isHeaderReady: boolean;
  isComplete: boolean;
  error?: Error;
  subscribers: Array<(data: Buffer | null, err?: Error) => void>;
}

const activeSessions = new Map<string, ActiveSession>();

/** Check if video is already fully cached on local disk */
export async function isVideoCached(url: string): Promise<boolean> {
  const filePath = videoFilePath(url);
  try {
    const stat = await fs.stat(filePath);
    return stat.size > 1024;
  } catch {
    return false;
  }
}

/** Fire-and-forget prefetch to populate Cloudflare Edge CDN cache in the background */
export function prefetchVideo(url: string | null | undefined): void {
  import("./prewarm.ts").then(({ prewarmCloudflareVideo }) => {
    prewarmCloudflareVideo(url);
  }).catch(() => {});
}

/**
 * Handle incoming video proxy requests with Request Coalescing.
 * Guarantees only ONE upstream connection to Twitter per video URL,
 * and replies instantly (<15ms) to iOS Safari 'Range: bytes=0-1' probes.
 */
export async function handleVideoProxy(
  url: string,
  req: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  // 1. If already cached on local disk, serve immediately with 206 Partial Content
  if (await isVideoCached(url)) {
    await serveLocalVideoFile(videoFilePath(url), req, reply);
    return;
  }

  // 2. Start or attach to existing in-flight session
  let session = activeSessions.get(url);
  if (!session) {
    session = startInFlightSession(url);
    activeSessions.set(url, session);
  }

  // Wait for header to be ready (usually 100-300ms from Twitter)
  await waitForHeader(session);
  if (session.error || !session.isHeaderReady) {
    reply.code(502).type("text/plain").send("Upstream video unavailable");
    return;
  }

  const rangeHeader = req.headers.range;
  const isProbe = rangeHeader && /bytes=\s*0-1\s*$/i.test(rangeHeader);

  // 3. Ultra-fast response for iOS Safari range probe (Range: bytes=0-1)
  if (isProbe && session.headBuffer.length >= 2) {
    reply.hijack();
    reply.raw.writeHead(206, {
      "Content-Type": session.contentType || "video/mp4",
      "Content-Range": `bytes 0-1/${session.totalSize}`,
      "Content-Length": 2,
      "Accept-Ranges": "bytes",
      "Cache-Control": "public, max-age=31536000, s-maxage=31536000, immutable",
      "Cloudflare-CDN-Cache-Control": "public, max-age=31536000",
      "X-Content-Type-Options": "nosniff",
    });
    reply.raw.end(session.headBuffer.subarray(0, 2));
    return;
  }

  // 4. If full file finished downloading during probe, serve directly from disk
  if (session.isComplete && (await isVideoCached(url))) {
    await serveLocalVideoFile(videoFilePath(url), req, reply);
    return;
  }

  // 5. Stream data dynamically to the client while background download progresses
  reply.hijack();
  const statusCode = rangeHeader ? 206 : 200;
  const resHeaders: Record<string, string | number> = {
    "Content-Type": session.contentType || "video/mp4",
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=31536000, s-maxage=31536000, immutable",
    "Cloudflare-CDN-Cache-Control": "public, max-age=31536000",
    "X-Content-Type-Options": "nosniff",
  };

  if (statusCode === 206) {
    resHeaders["Content-Range"] = `bytes 0-${session.totalSize - 1}/${session.totalSize}`;
    resHeaders["Content-Length"] = session.totalSize;
  } else {
    resHeaders["Content-Length"] = session.totalSize;
  }

  reply.raw.writeHead(statusCode, resHeaders);

  // Send already buffered head chunks
  if (session.headBuffer.length > 0) {
    reply.raw.write(session.headBuffer);
  }

  if (session.isComplete) {
    reply.raw.end();
    return;
  }

  // Subscribe to subsequent live chunks
  const onChunk = (chunk: Buffer | null, err?: Error) => {
    if (err) {
      reply.raw.destroy();
      return;
    }
    if (chunk === null) {
      reply.raw.end();
      return;
    }
    reply.raw.write(chunk);
  };

  session.subscribers.push(onChunk);
  req.raw.on("close", () => {
    if (session) {
      session.subscribers = session.subscribers.filter((s) => s !== onChunk);
    }
  });
}

function waitForHeader(session: ActiveSession, timeoutMs = 15_000): Promise<void> {
  if (session.isHeaderReady || session.error) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(), timeoutMs);
    const check = () => {
      if (session.isHeaderReady || session.error) {
        clearTimeout(timer);
        resolve();
      } else {
        setTimeout(check, 20);
      }
    };
    check();
  });
}

function startInFlightSession(url: string): ActiveSession {
  const session: ActiveSession = {
    totalSize: 0,
    contentType: "video/mp4",
    headBuffer: Buffer.alloc(0),
    isHeaderReady: false,
    isComplete: false,
    subscribers: [],
  };

  (async () => {
    await ensureDir();
    const finalPath = videoFilePath(url);
    const tmpPath = `${finalPath}.${Date.now()}.tmp`;
    const outStream = createWriteStream(tmpPath);

    const parsed = new URL(url);
    const client = parsed.protocol === "https:" ? https : http;

    const req = client.get(
      url,
      {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          Accept: "*/*",
        },
      },
      (res) => {
        if (res.statusCode && [301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
          res.resume();
          outStream.close();
          fs.unlink(tmpPath).catch(() => {});
          // Follow redirect
          const redirectSession = startInFlightSession(new URL(res.headers.location, url).toString());
          activeSessions.set(url, redirectSession);
          return;
        }

        session.contentType = res.headers["content-type"] || "video/mp4";
        session.totalSize = Number.parseInt(res.headers["content-length"] || "0", 10);
        session.isHeaderReady = true;

        res.on("data", (chunk: Buffer) => {
          outStream.write(chunk);
          if (session.headBuffer.length < 256 * 1024) {
            session.headBuffer = Buffer.concat([session.headBuffer, chunk]);
          }
          for (const sub of session.subscribers) {
            try { sub(chunk); } catch {}
          }
        });

        res.on("end", async () => {
          outStream.end();
          session.isComplete = true;
          for (const sub of session.subscribers) {
            try { sub(null); } catch {}
          }
          activeSessions.delete(url);

          try {
            const stat = await fs.stat(tmpPath);
            if (stat.size > 1024) {
              await fs.rename(tmpPath, finalPath);
              cleanOldVideosIfNeeded().catch(() => {});
            } else {
              await fs.unlink(tmpPath).catch(() => {});
            }
          } catch {}
        });

        res.on("error", (err) => {
          outStream.close();
          fs.unlink(tmpPath).catch(() => {});
          session.error = err;
          for (const sub of session.subscribers) {
            try { sub(null, err); } catch {}
          }
          activeSessions.delete(url);
        });
      }
    );

    req.setTimeout(45_000, () => {
      req.destroy(new Error("Timeout downloading video"));
    });
    req.on("error", (err) => {
      outStream.close();
      fs.unlink(tmpPath).catch(() => {});
      session.error = err;
      activeSessions.delete(url);
    });
  })().catch((err) => {
    session.error = err;
    activeSessions.delete(url);
  });

  return session;
}

/**
 * Serves a locally cached video file with full HTTP 206 Partial Content (Range) support.
 * This guarantees instant (<10ms) playback startup and fluid scrubbing for video players.
 */
export async function serveLocalVideoFile(
  filePath: string,
  req: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  const stat = await fs.stat(filePath);
  const totalSize = stat.size;
  const range = req.headers.range;

  reply.hijack();

  const commonHeaders: Record<string, string | number> = {
    "Content-Type": "video/mp4",
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=31536000, s-maxage=31536000, immutable",
    "Cloudflare-CDN-Cache-Control": "public, max-age=31536000",
    "CDN-Cache-Control": "public, max-age=31536000",
    "X-Content-Type-Options": "nosniff",
    "Last-Modified": stat.mtime.toUTCString(),
  };

  if (!range) {
    // Normal 200 response
    reply.raw.writeHead(200, {
      ...commonHeaders,
      "Content-Length": totalSize,
    });
    if (req.method === "HEAD") {
      reply.raw.end();
      return;
    }
    const stream = createReadStream(filePath);
    stream.pipe(reply.raw);
    req.raw.on("close", () => stream.destroy());
    return;
  }

  // Range request (HTTP 206)
  const parts = range.replace(/bytes=/, "").split("-");
  const startStr = parts[0]?.trim();
  const endStr = parts[1]?.trim();

  let start = startStr ? Number.parseInt(startStr, 10) : 0;
  let end = endStr ? Number.parseInt(endStr, 10) : totalSize - 1;

  if (Number.isNaN(start)) start = 0;
  if (Number.isNaN(end) || end >= totalSize) end = totalSize - 1;

  if (start > end || start >= totalSize) {
    reply.raw.writeHead(416, {
      "Content-Range": `bytes */${totalSize}`,
      ...commonHeaders,
    });
    reply.raw.end();
    return;
  }

  const chunkSize = end - start + 1;
  reply.raw.writeHead(206, {
    ...commonHeaders,
    "Content-Range": `bytes ${start}-${end}/${totalSize}`,
    "Content-Length": chunkSize,
  });

  if (req.method === "HEAD") {
    reply.raw.end();
    return;
  }

  const stream = createReadStream(filePath, { start, end });
  stream.pipe(reply.raw);
  req.raw.on("close", () => stream.destroy());
}
