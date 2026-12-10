// Article body extraction: readable text from the article page, or "unconfirmed" — never a wrong body.
// Jina Reader is the budgeted fallback for pages that only render in a browser.
import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import { sql } from "../db.ts";
import { guardedFetch } from "../lib/http-fetch.ts";
import { collapseWhitespace, stripTags } from "../lib/text.ts";
import { jinaRead } from "../providers/jina.ts";
import { BudgetExceededError } from "../providers/receipts.ts";
import { getArticle } from "../providers/socialdata.ts";
import { onlyXArticleLink, xArticleText } from "../sources/x.ts";
import { isSubstantiveBody, sanitizeBody, trimTrailingChrome } from "./sanitize.ts";
import { contentHash } from "./materials.ts";

export interface ExtractedBody {
  html: string;
  text: string;
  images: Array<{ kind: "image"; url: string; width: number | null; height: number | null }>;
  via: "readability" | "jina";
}

const MIN_BODY_CHARS = 200;

export function readable(html: string, url: string): ExtractedBody | null {
  const { document } = parseHTML(html);
  try {
    const base = document.createElement("base");
    base.setAttribute("href", url);
    document.head?.appendChild(base);
  } catch {
    // no head
  }
  const article = new Readability(document as unknown as ConstructorParameters<typeof Readability>[0], { charThreshold: MIN_BODY_CHARS, keepClasses: false }).parse();
  if (!article?.content) return null;
  const clean = trimTrailingChrome(sanitizeBody(article.content, url));
  const text = stripTags(clean);
  if (text.length < MIN_BODY_CHARS || !isSubstantiveBody(clean, text)) return null;
  const images: ExtractedBody["images"] = [];
  for (const m of clean.matchAll(/<img\b[^>]*\bsrc="([^"]+)"[^>]*>/gi)) {
    const w = /\bwidth="(\d+)"/.exec(m[0]);
    const h = /\bheight="(\d+)"/.exec(m[0]);
    images.push({ kind: "image", url: m[1]!.replace(/&amp;/g, "&"), width: w ? Number(w[1]) : null, height: h ? Number(h[1]) : null });
    if (images.length >= 12) break;
  }
  return { html: clean, text, images, via: "readability" };
}

function markdownToHtml(md: string): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const inline = (s: string) =>
    esc(s)
      .replace(/!\[([^\]]*)\]\((https?:[^)\s]+)\)/g, '<img src="$2" alt="$1">')
      .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2">$1</a>')
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/`([^`]+)`/g, "<code>$1</code>");
  const blocks = md.split(/\n{2,}/);
  return blocks
    .map((b) => {
      const t = b.trim();
      if (!t) return "";
      if (/^```/.test(t)) return `<pre><code>${esc(t.replace(/^```\w*\n?|```$/g, ""))}</code></pre>`;
      const h = /^(#{1,4})\s+(.+)$/.exec(t);
      if (h) return `<h${Math.min(h[1]!.length + 1, 4)}>${inline(h[2]!)}</h${Math.min(h[1]!.length + 1, 4)}>`;
      if (/^[-*]\s/.test(t)) return `<ul>${t.split("\n").map((l) => `<li>${inline(l.replace(/^[-*]\s+/, ""))}</li>`).join("")}</ul>`;
      if (/^>\s?/.test(t)) return `<blockquote><p>${inline(t.replace(/^>\s?/gm, ""))}</p></blockquote>`;
      return `<p>${inline(t).replace(/\n/g, "<br>")}</p>`;
    })
    .join("");
}

/** Resolves encrypted/redirected Google News URLs to the real publisher's destination URL. */
export async function resolveGoogleNewsUrl(url: string): Promise<string | null> {
  if (!/(?:^|\.)news\.google\.com$/i.test(new URL(url).hostname)) return null;
  try {
    const artIdMatch = url.match(/(?:articles|read)\/([^?]+)/);
    if (!artIdMatch) return null;
    const artId = artIdMatch[1]!;
    const fetchUrl = `https://news.google.com/rss/articles/${artId}?hl=en-US&gl=US&ceid=US:en`;

    const resp = await guardedFetch(fetchUrl, {
      headers: {
        "user-agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      },
      timeoutMs: 15_000,
      maxBytes: 2 * 1024 * 1024,
    });
    if (resp.status !== 200) return null;
    const html = resp.text();
    const sgMatch = html.match(/data-n-a-sg="([^"]+)"/);
    const tsMatch = html.match(/data-n-a-ts="([^"]+)"/);
    if (!sgMatch || !tsMatch) return null;
    const sg = sgMatch[1]!;
    const ts = tsMatch[1]!;

    const ctx = [
      ["X", "X", ["X", "X"], null, null, 1, 1, "US:en", null, 1, null, null, null, null, null, 0, 1],
      "X",
      "X",
      1,
      [1, 1, 1],
      1,
      1,
      null,
      0,
      0,
      null,
      0,
    ];
    const inner = ["garturlreq", ctx, artId, parseInt(ts, 10), sg];
    const envelope = [["Fbv4je", JSON.stringify(inner), null, "0"]];
    const payload = "f.req=" + encodeURIComponent(JSON.stringify([envelope]));

    const postResp = await guardedFetch("https://news.google.com/_/DotsSplashUi/data/batchexecute", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded;charset=UTF-8",
        "user-agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      },
      body: payload,
      timeoutMs: 15_000,
      maxBytes: 2 * 1024 * 1024,
    });
    if (postResp.status !== 200) return null;
    const postText = postResp.text();

    let body = postText;
    if (body.includes("\n\n")) body = body.split("\n\n")[1]!;
    body = body.trimStart();
    if (body.startsWith(")]}'")) {
      body = body.includes("\n") ? body.split("\n")[1]! : body.slice(4);
      body = body.trimStart();
    }
    const rows = JSON.parse(body);
    for (const row of rows) {
      if (!Array.isArray(row) || row.length < 3) continue;
      let p = row[2];
      if (typeof p === "string") {
        try {
          p = JSON.parse(p);
        } catch {}
      }
      if (Array.isArray(p) && p[0] === "garturlres" && typeof p[1] === "string") {
        return p[1];
      }
    }
    return null;
  } catch {
    return null;
  }
}

/** Resolves SportSpyder aggregator article URLs to the real publisher's original source URL. */
export async function resolveSportSpyderUrl(url: string): Promise<string | null> {
  try {
    const u = new URL(url);
    if (!/(?:^|\.)sportspyder\.com$/i.test(u.hostname)) return null;
    if (!/\/articles\/\d+/i.test(u.pathname)) return null;
    const page = await jinaRead(url, { purpose: "body_fallback", subject: "sportspyder_resolve" });
    const text = page.markdown;
    const match = text.match(/\[Open (?:Article|Video|Podcast)\]\((https?:\/\/[^\s\)]+)\)/i)
      ?? text.match(/#####\s+\[.*?\]\((https?:\/\/[^\s\)]+)\)/i);
    if (match?.[1]) {
      return match[1];
    }
    const extMatches = [...text.matchAll(/\[(?:Image \d+:[^\]]*|[^\]]+)\]\((https?:\/\/[^\s\)]+)\)/g)];
    for (const m of extMatches) {
      const link = m[1];
      if (!link) continue;
      try {
        const linkHost = new URL(link).hostname;
        if (!/(sportspyder\.com|cloudfront\.net|twitter\.com|facebook\.com|linkedin\.com)/i.test(linkHost)) {
          return link;
        }
      } catch {}
    }
    return null;
  } catch {
    return null;
  }
}

/** Resolves SportSpyder podcast episode into direct audio stream, cover, duration, and rich description. */
export async function resolveSportSpyderEpisode(url: string): Promise<{
  audioUrl: string | null;
  duration: number | null;
  durationLabel: string | null;
  imageUrl: string | null;
  podcastTitle: string | null;
  author: string | null;
  descriptionHtml: string;
  descriptionText: string;
} | null> {
  const match = url.match(/\/episodes\/(\d+)/i);
  if (!match?.[1]) return null;
  const episodeId = match[1];
  try {
    const page = await jinaRead(`https://sportspyder.com/api/v1/podcast_episodes/${episodeId}`, {
      purpose: "body_fallback",
      subject: "sportspyder_podcast",
    });
    const text = page.markdown;
    const jsonStart = text.indexOf('{"meta":');
    if (jsonStart === -1) return null;
    const jsonStr = text.slice(jsonStart);
    const data = JSON.parse(jsonStr);
    const ep = data.podcast_episodes?.[0];
    if (!ep) return null;
    const durationSec = typeof ep.duration === "number" ? ep.duration : parseInt(ep.duration, 10) || null;
    let durationLabel: string | null = null;
    if (durationSec) {
      const mins = Math.round(durationSec / 60);
      if (mins >= 60) {
        const h = Math.floor(mins / 60);
        const m = mins % 60;
        durationLabel = m > 0 ? `${h}h ${m}m` : `${h}h`;
      } else {
        durationLabel = `${mins} min`;
      }
    }
    const descriptionHtml = ep.description || ep.summary || "";
    const descriptionText = stripTags(descriptionHtml);
    return {
      audioUrl: ep.enclosure_url || null,
      duration: durationSec,
      durationLabel,
      imageUrl: ep.image_url || ep.podcast?.image_url || null,
      podcastTitle: ep.podcast?.title || null,
      author: ep.author || null,
      descriptionHtml,
      descriptionText,
    };
  } catch {
    return null;
  }
}

export async function extractFromUrl(url: string, opts: { allowJina: boolean; subject: string }): Promise<ExtractedBody | null> {
  let targetUrl = url;
  if (/news\.google\.com/i.test(url)) {
    targetUrl = (await resolveGoogleNewsUrl(url)) ?? url;
  } else if (/sportspyder\.com\/(?:[^\s/]+\/)?articles\/\d+/i.test(url)) {
    targetUrl = (await resolveSportSpyderUrl(url)) ?? url;
  }
  try {
    const res = await guardedFetch(targetUrl, { timeoutMs: 20_000, maxBytes: 6 * 1024 * 1024 });
    const type = res.headers.get("content-type") ?? "";
    if (res.status === 200 && /html/.test(type)) {
      const got = readable(res.text(), res.url);
      if (got) return got;
    }
  } catch {
    // fall through to Jina
  }
  if (!opts.allowJina) return null;
  try {
    const page = await jinaRead(targetUrl, { purpose: "body_fallback", subject: opts.subject });
    const html = trimTrailingChrome(sanitizeBody(markdownToHtml(page.markdown), targetUrl));
    const text = stripTags(html);
    if (text.length < MIN_BODY_CHARS || !isSubstantiveBody(html, text)) return null;
    return { html, text, images: [], via: "jina" };
  } catch (error) {
    if (error instanceof BudgetExceededError || (error instanceof Error && error.message.includes("JINA_API_KEY is not configured"))) return null;
    throw error;
  }
}

/** Pages extraction can fetch: ordinary web pages (X posts and WeChat articles arrive whole or not at all). */
export function pageFetchable(url: string, sourceKind: string): boolean {
  if (sourceKind === "x_search" || sourceKind === "mp_account" || sourceKind.includes("podcast")) return false;
  try {
    const u = new URL(url);
    if (/(^|\.)(spreaker\.com|megaphone\.fm|omny\.fm|podbean\.com|transistor\.fm|buzzsprout\.com|spotify\.com|apple\.com|youtube\.com|youtu\.be)$/i.test(u.hostname)) return false;
    if (/\.(mp3|m4a|wav|aac|ogg)(\?|$)/i.test(u.pathname)) return false;
    return /^https?:$/.test(u.protocol) && !/(^|\.)(x\.com|twitter\.com|mp\.weixin\.qq\.com|youtube\.com|youtu\.be)$/i.test(u.hostname);
  } catch {
    return false;
  }
}

/** Fetches and stores the body of one article. Unconfirmed bodies are recorded as such. */
export async function extractArticleBody(articleId: string, allowJina = process.env.JINA_BODY_FALLBACK !== "false"): Promise<"ok" | "unconfirmed" | "skipped"> {
  const [a] = await sql<{ id: string; url: string; body_status: string; revision: number; x_post: { tweetId?: string } | null }[]>`
    SELECT id, url, body_status, revision, x_post FROM articles WHERE id = ${articleId}`;
  if (!a || a.body_status === "ok") return "skipped";
  if (a.x_post?.tweetId) return extractXArticle(a.id, a.x_post.tweetId);

  if (/sportspyder\.com\/(?:[^\s/]+\/)?episodes\/\d+/i.test(a.url)) {
    const ep = await resolveSportSpyderEpisode(a.url);
    if (ep) {
      const mediaList: any[] = [];
      if (ep.imageUrl) {
        mediaList.push({ kind: "image", url: ep.imageUrl, width: 300, height: 300, alt: ep.podcastTitle ?? a.url });
      }
      const rawPodcast = {
        podcast: {
          audioUrl: ep.audioUrl,
          duration: ep.duration,
          durationLabel: ep.durationLabel,
          imageUrl: ep.imageUrl,
          podcastTitle: ep.podcastTitle,
          author: ep.author,
        },
      };
      await sql.begin(async (tx) => {
        const [row] = await tx<{ title: string; excerpt: string | null }[]>`SELECT title, excerpt FROM articles WHERE id = ${articleId} FOR UPDATE`;
        if (!row) return;
        const hash = contentHash({ title: row.title, bodyText: ep.descriptionText, excerpt: row.excerpt });
        const [r] = await tx<{ revision: number }[]>`
          UPDATE articles SET body_html = ${ep.descriptionHtml}, body_text = ${ep.descriptionText}, body_status = 'ok',
            media = CASE WHEN jsonb_array_length(media) = 0 THEN ${tx.json(mediaList as never)}::jsonb ELSE media END,
            raw = coalesce(raw, '{}'::jsonb) || ${tx.json(rawPodcast as never)}::jsonb,
            revision = revision + 1, content_hash = ${hash}, processing_state = 'new', updated_at = now()
          WHERE id = ${articleId} RETURNING revision`;
        await tx`INSERT INTO article_revisions (article_id, revision, content_hash, title, body_text)
                 VALUES (${articleId}, ${r!.revision}, ${hash}, ${row.title}, ${ep.descriptionText})`;
      });
      return "ok";
    }
  }
  let resolvedUrl: string | null = null;
  if (/news\.google\.com/i.test(a.url)) {
    resolvedUrl = await resolveGoogleNewsUrl(a.url);
  } else if (/sportspyder\.com\/(?:[^\s/]+\/)?articles\/\d+/i.test(a.url)) {
    resolvedUrl = await resolveSportSpyderUrl(a.url);
  }

  // 凡是跳转到 Yahoo 的，直接废弃并下架
  if (resolvedUrl && /yahoo\.com|sports\.yahoo/i.test(resolvedUrl)) {
    await sql`UPDATE articles SET body_status = 'blocked', url = ${resolvedUrl}, updated_at = now() WHERE id = ${articleId}`;
    await sql`UPDATE publications SET visibility = 'withdrawn', eligible = false, selected = false WHERE article_id = ${articleId}`;
    return "skipped";
  }

  const fetchUrl = resolvedUrl ?? a.url;
  const got = await extractFromUrl(fetchUrl, { allowJina, subject: `article:${a.id}` });
  if (!got) {
    await sql`UPDATE articles SET body_status = 'unconfirmed',
      url = COALESCE(${resolvedUrl}, url),
      updated_at = now() WHERE id = ${articleId} AND body_status <> 'ok'`;
    return "unconfirmed";
  }
  // The body is new content: a new revision, so an analysis of the body-less input counts as stale.
  await sql.begin(async (tx) => {
    const [row] = await tx<{ title: string; excerpt: string | null }[]>`SELECT title, excerpt FROM articles WHERE id = ${articleId} FOR UPDATE`;
    if (!row) return;
    const hash = contentHash({ title: row.title, bodyText: got.text, excerpt: row.excerpt });
    const [r] = await tx<{ revision: number }[]>`
      UPDATE articles SET body_html = ${got.html}, body_text = ${got.text}, body_status = 'ok',
        url = COALESCE(${resolvedUrl}, url),
        media = CASE WHEN jsonb_array_length(media) = 0 THEN ${tx.json(got.images as never)}::jsonb ELSE media END,
        revision = revision + 1, content_hash = ${hash}, processing_state = 'new', updated_at = now()
      WHERE id = ${articleId} RETURNING revision`;
    await tx`INSERT INTO article_revisions (article_id, revision, content_hash, title, body_text)
             VALUES (${articleId}, ${r!.revision}, ${hash}, ${row.title}, ${got.text})`;
  });
  return "ok";
}

/**
 * The X Article a post published (SocialData, paid, by the post's own id). The article joins the
 * post's body as a new revision; a post that is only the article's link takes the article's title.
 * No article (the link points at someone else's, or X has none) leaves the post "unconfirmed", and
 * the judging steps are told the article was not fetched.
 */
async function extractXArticle(articleId: string, tweetId: string): Promise<"ok" | "unconfirmed"> {
  const found = await getArticle(tweetId, { purpose: "x_article", subject: `article:${articleId}` });
  const got = found ? xArticleText(found) : null;
  if (!got) {
    await sql`UPDATE articles SET body_status = 'unconfirmed', updated_at = now() WHERE id = ${articleId} AND body_status <> 'ok'`;
    return "unconfirmed";
  }
  await sql.begin(async (tx) => {
    const [row] = await tx<{ title: string; excerpt: string | null; body_text: string | null; x_post: { text?: string } | null }[]>`
      SELECT title, excerpt, body_text, x_post FROM articles WHERE id = ${articleId} FOR UPDATE`;
    if (!row) return;
    const title = got.title && onlyXArticleLink(row.x_post?.text) ? got.title : row.title;
    const bodyText = [row.body_text ?? "", got.title ? `# ${got.title}` : "", got.text].filter(Boolean).join("\n\n");
    const hash = contentHash({ title, bodyText, excerpt: row.excerpt });
    const [r] = await tx<{ revision: number }[]>`
      UPDATE articles SET title = ${title}, body_text = ${bodyText}, x_article = ${tx.json(got as never)}, body_status = 'ok',
        revision = revision + 1, content_hash = ${hash}, processing_state = 'new', updated_at = now()
      WHERE id = ${articleId} RETURNING revision`;
    await tx`INSERT INTO article_revisions (article_id, revision, content_hash, title, body_text)
             VALUES (${articleId}, ${r!.revision}, ${hash}, ${title}, ${bodyText})`;
  });
  return "ok";
}

export { collapseWhitespace };
