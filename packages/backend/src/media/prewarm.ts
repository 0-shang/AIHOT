// Cloudflare Edge Cache Pre-warmer.
// When new videos are ingested or published, this pre-warmer acts as the "first viewer"
// by fetching the signed video proxy URL through Cloudflare.
// Cloudflare caches the video on its global edge CDN with the configured Edge TTL.
// Responses are streamed and discarded in small chunks, consuming 0 disk space and ~64 KB RAM.
import { config } from "../config.ts";
import { sql } from "../db.ts";
import { proxiedVideo } from "./imgproxy.ts";

const prewarmedUrls = new Set<string>();
const prewarmQueue: string[] = [];
let isProcessingQueue = false;

/**
 * Enqueue a raw video URL to be pre-warmed on Cloudflare Edge Cache.
 * Zero disk writes, minimal memory overhead, strictly serialized.
 */
export function prewarmCloudflareVideo(rawVideoUrl: string | null | undefined): void {
  if (process.env.NODE_ENV === "test") return;
  if (!rawVideoUrl || !/^https?:\/\//i.test(rawVideoUrl)) return;
  if (prewarmedUrls.has(rawVideoUrl)) return;

  prewarmedUrls.add(rawVideoUrl);
  // Keep memory of seen URLs bounded to the last 1000 items
  if (prewarmedUrls.size > 1000) {
    const first = prewarmedUrls.values().next().value;
    if (first) prewarmedUrls.delete(first);
  }

  prewarmQueue.push(rawVideoUrl);
  processPrewarmQueue().catch(() => {});
}

async function processPrewarmQueue(): Promise<void> {
  if (isProcessingQueue) return;
  isProcessingQueue = true;

  try {
    while (prewarmQueue.length > 0) {
      const url = prewarmQueue.shift();
      if (!url) continue;

      const proxyUrl = proxiedVideo(url, true);
      if (!proxyUrl || !proxyUrl.startsWith("http")) continue;

      try {
        const res = await fetch(proxyUrl, {
          headers: {
            "User-Agent": "ClutchWire-Prewarmer/1.0 (Cloudflare Edge Cache)",
            Accept: "*/*",
          },
          signal: AbortSignal.timeout(45_000),
        });

        // Drain response body in small chunks without buffering in RAM
        if (res.ok && res.body) {
          const reader = res.body.getReader();
          while (true) {
            const { done } = await reader.read();
            if (done) break;
          }
        }
      } catch {
        // Upstream fetch or network timeout - ignore silently, never crash
      }

      // 500ms courtesy pause between requests to preserve VPS bandwidth and CPU
      await new Promise((r) => setTimeout(r, 500));
    }
  } finally {
    isProcessingQueue = false;
  }
}

/**
 * Pre-warm the most recently published videos in the database.
 * Typically called on worker startup to ensure recent items on the homepage are hot in CDN.
 */
export async function prewarmRecentVideos(limit = 35): Promise<number> {
  if (process.env.NODE_ENV === "test") return 0;
  try {
    const rows = await sql<{ video_url: string }[]>`
      SELECT coalesce(
        (SELECT m->>'videoUrl' FROM jsonb_array_elements(media) m WHERE m->>'kind' = 'video' LIMIT 1),
        (SELECT m->>'videoUrl' FROM jsonb_array_elements(x_post->'media') m WHERE m->>'kind' = 'video' LIMIT 1)
      ) AS video_url
      FROM articles
      WHERE (media IS NOT NULL OR x_post->'media' IS NOT NULL)
        AND published_at IS NOT NULL
      ORDER BY published_at DESC
      LIMIT ${limit}
    `;

    let count = 0;
    for (const r of rows) {
      if (r.video_url && /^https?:\/\//i.test(r.video_url)) {
        prewarmCloudflareVideo(r.video_url);
        count++;
      }
    }
    return count;
  } catch {
    return 0;
  }
}
