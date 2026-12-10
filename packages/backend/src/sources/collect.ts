// Collection run for one source: fetch listing → filter → store material → enqueue processing.
// A failed fetch never advances the success cursor; the source's health reflects consecutive failures.
import { sql } from "../db.ts";
import { identityKeyFor, upsertMaterial } from "../content/materials.ts";
import { enqueue, QUEUES } from "../jobs/queue.ts";
import { queueProcessing } from "../jobs/content.ts";
import { BudgetExceededError } from "../providers/receipts.ts";
import { fetchRss } from "./rss.ts";
import { allowed, fetchDetail, fetchWebList, type DetailNeed } from "./web-list.ts";
import { unsupportedConfig } from "./config-keys.ts";
import { fetchJsonList } from "./json-list.ts";
import { fetchXSearch, planXShards, readXSearch, shardHandle, shardQuery, SHARDABLE_SQL, tweetToCandidate, type XBacklog, type XRead } from "./x.ts";
import { FetchError, type Candidate, type SourceRow } from "./types.ts";

export interface CollectResult {
  sourceId: string;
  status: "ok" | "failed" | "skipped";
  found: number;
  created: number;
  revised: number;
  error?: string;
}

const MAX_ITEMS_PER_RUN = 60;

export function noiseFiltered(c: Candidate, source: SourceRow): boolean {
  // 彻底过滤 Yahoo 文章：凡是转到 Yahoo 或标题/摘要来自 Yahoo 的内容，直接丢弃
  if (
    c.url.includes("yahoo.com") ||
    c.url.includes("sports.yahoo") ||
    (c.title && /\b(yahoo|yahoo\s*sports)\b/i.test(c.title)) ||
    (c.excerpt && /\b(yahoo|yahoo\s*sports)\b/i.test(c.excerpt))
  ) {
    return true; // 丢弃：来自 Yahoo
  }

  // SportsTalk 790 综合电台：仅筛选火箭队相关内容，未提及火箭核心实体则丢弃
  if (source.id.includes("sportstalk790")) {
    const haySt = `${c.title}\n${c.excerpt ?? ""}`;
    const rocketsKeywords = /\b(rockets|houston rockets|clutch city|toyota center|udoka|ime udoka|sengun|alperen sengun|alpi|jalen green|amen thompson|reed sheppard|sheppard|vanvleet|freddie|durant|kevin durant|jabari smith|tari eason|cam whitmore|whitmore|steven adams|adams|rafael stone|stone)\b|火箭|休斯敦火箭|休斯顿火箭|乌度卡|申京|格林|阿门|谢泼德|范弗里特|杜兰特|小贾巴里|史密斯|伊森|惠特莫尔|亚当斯|斯通|丰田中心/i;
    if (!rocketsKeywords.test(haySt)) {
      return true; // 丢弃：未提及火箭
    }
  }

  // 0. 2027 选秀 / NCAA 热门新秀信源：
  // - x-draft-*（选秀专家推特流）：不做前 20 新秀白名单筛选，全部入库
  // - rss-draft-*：严格过滤，仅放行 2027 届前 20 热门新秀相关内容
  if (source.id.startsWith("x-draft-")) {
    return false;
  }
  if (source.id.startsWith("rss-draft-")) {
    const hayDraft = `${c.title}\n${c.excerpt ?? ""}`;
    const top20Prospects2027 =
      /(tyran\s+stokes|quentin\s+coleman|caleb\s+holt|jordan\s+smith|stefan\s+joksimovi|bruce\s+branch|ivan\s+kharchenkov|amari\s+allen|alijah\s+arenas|colben\s+landrew|motiejus\s+krivas|patrick\s+ngongba|thomas\s+haugh|luigi\s+suigo|jason\s+crowe|braylon\s+mullins|hugo\s+yimga|cameron\s+williams|tounde\s+yessoufou|davis\s+fogle)/i;
    return !top20Prospects2027.test(hayDraft);
  }

  // 综合 NBA 源（如 NBA Analysis Network）：必须包含火箭队主体或核心人员，否则属于其他球队内容，直接丢弃
  if (source.id.includes("nbaanalysis") || source.id.includes("general")) {
    const hayAnalysis = `${c.title}\n${c.excerpt ?? ""}`;
    const rocketsKeywords = /\b(rockets|houston rockets|clutch city|toyota center|udoka|ime udoka|sengun|alperen sengun|alpi|jalen green|amen thompson|reed sheppard|sheppard|vanvleet|freddie|durant|kevin durant|jabari smith|tari eason|cam whitmore|whitmore|steven adams|adams|rafael stone|stone)\b|火箭|休斯敦火箭|休斯顿火箭|乌度卡|申京|格林|阿门|谢泼德|范弗里特|杜兰特|小贾巴里|史密斯|伊森|惠特莫尔|亚当斯|斯通|丰田中心/i;
    if (!rocketsKeywords.test(hayAnalysis)) {
      return true; // 丢弃：非火箭内容
    }
  }

  // 1. 休斯敦火箭队官方 YouTube 频道：第一方官方资产，无论发布什么视频，100% 全量抓取，不做任何拦截
  if (source.id === "yt-houston-rockets") {
    return false;
  }

  // 2. 其他 YouTube 视频：严格限定为赛前/赛后采访原声、10分钟浓缩比赛集锦与核心球员高光，过滤无关闲聊
  if (source.id.startsWith("yt-")) {
    const hayYt = `${c.title}\n${c.excerpt ?? ""}`;
    // 排除非火箭同城体育与城市民生新闻
    if (/(astros|texans|dynamo|white sox|mlb|nfl|baseball|weatherization|stand down|pet of the week|dog|sheriff|hpd|governor|abbott|marijuana|school finder|drinking club)/i.test(hayYt)) {
      return true;
    }

    const mentionsRocketsStrict = /\b(rockets|houston rockets|clutch city|toyota center|udoka|ime udoka|sengun|alperen sengun|alpi|amen thompson|reed sheppard|vanvleet|freddie|kevin durant|jabari smith|tari eason|cam whitmore|steven adams|dillon brooks|rafael stone|rgv vipers)\b|火箭|休斯敦火箭|休斯顿火箭|乌度卡|申京|阿门|谢泼德|范弗里特|杜兰特|小贾巴里|史密斯|伊森|惠特莫尔|亚当斯|狄龙|斯通|丰田中心|毒蛇队/i.test(hayYt);
    if (!mentionsRocketsStrict) {
      return true; // 丢弃：完全不包含火箭主体
    }

    // 核心类型精准过滤：
    // 1. 赛后/赛前采访原声（主力来自 Rocket Fuel Podcast / Locked On Rockets，或官方发布会）
    const isInterview = /(postgame|pregame|interview|press conference|availability|shootaround|talks|scrum|soundbite|赛后|赛前|采访|发布会|原声|更衣室|发言)/i.test(hayYt) ||
      source.id === "yt-rocket-fuel-podcast" || source.id === "yt-locked-on-rockets";
    const isHighlightClip = /(highlight|condensed|full game|10-minute|10 minute|recap|dunk|block|plays|mixtape|集锦|高光|绝杀|暴扣)/i.test(hayYt);

    if (!isInterview || isHighlightClip) {
      return true; // 仅保留球队采访，不再抓取比赛集锦
    }
  }

  // 休斯敦同城其他球队（德州人、太空人、油人、NFL、MLB等）强力拦截：直接丢弃
  const nonRocketsPattern = /(德州人|太空人|油人队|迪纳摩|texans|astros|oilers|dynamo|\bnfl\b|\bmlb\b|\bmls\b|stroud|斯特劳德|c\.j|四分卫|外接手|防守端锋|跑卫|角卫|内线卫|特勤组|达阵|棒球|橄榄球|全垒打|安打|三振|投手|击球手|保送|红雀|马文·哈里森|marvin harrison)/i;
  const hayAll = `${c.title}\n${c.excerpt ?? ""}`;
  if (nonRocketsPattern.test(hayAll)) {
    return true;
  }

  // 双关键词严格匹配：必须同时命中 1) 火箭队主体 + 2) 球员/主帅/管理层核心实体
  if (source.config.requireRocketsDoubleMatch || source.id.includes("rockets-global") || source.id.includes("x-search-rockets")) {
    const hayMatch = `${c.title}\n${c.excerpt ?? ""}`;
    const hasRocketTeam = /(rockets|houston rockets|休斯敦火箭|休斯顿火箭|clutch city)/i.test(hayMatch);
    const hasRocketEntity = /(udoka|乌度卡|ime|sengun|申京|alperen|alpi|jalen|green|格林|amen|thompson|阿门|sheppard|reed|谢泼德|vanvleet|freddie|范弗里特|范乔丹|jabari|smith|小贾巴里|史密斯|bari|eason|tari|伊森|whitmore|cam|惠特莫尔|adams|亚当斯|dillon|brooks|狄龙|stone|rafael|斯通|toyota center|丰田中心|clutchfans)/i.test(hayMatch);
    if (!hasRocketTeam || !hasRocketEntity) {
      return true; // 丢弃：未同时满足双关键词
    }
  }

  const f = source.config.ingestNoiseFilter;
  const cats: string[] = c.categories ?? [];
  if (source.config.denyCategories?.some((d: string) => cats.includes(d))) return true;
  if (source.config.allowCategories?.length && !source.config.allowCategories.some((a: string) => cats.includes(a))) return true;
  if (!f) return false;
  // Case-insensitive: the exemption "agent" keeps "Agent" (words in the lists are lower case).
  const has = (text: string, words: string[] | undefined) => (words ?? []).some((k) => text.includes(k.toLowerCase()));
  const title = c.title.toLowerCase();
  const hay = `${title}\n${(c.excerpt ?? "").toLowerCase()}`;
  if (has(hay, f.keepIfMatches)) return false;
  return has(title, f.dropMarkersTitleOnly) || has(hay, f.dropMarkers);
}


function rewriteUrl(c: Candidate, source: SourceRow): Candidate {
  const rw = source.config.itemUrlPrefixRewrite;
  if (rw?.from && rw?.to && c.url.startsWith(rw.from)) return { ...c, url: rw.to + c.url.slice(rw.from.length) };
  return c;
}

async function loadSource(id: string): Promise<SourceRow | null> {
  const [s] = await sql<SourceRow[]>`
    SELECT id, name, kind, config, tier, participation_mode, first_party, interval_minutes, enabled, cursor, fail_count
    FROM sources WHERE id = ${id}`;
  return s ?? null;
}

/** Titles of the articles already stored under these URLs. */
async function storedTitles(urls: string[]): Promise<Map<string, string>> {
  if (urls.length === 0) return new Map();
  const rows = await sql<{ url: string; title: string }[]>`SELECT url, title FROM articles WHERE url IN ${sql(urls)}`;
  return new Map(rows.map((r) => [r.url, r.title]));
}

const DAY_MS = 86_400_000;
/** A listing title that is no headline: a label that swallowed its summary, or a call to action. */
const needsTitle = (title: string) => title.length > 100 || /^(read more|learn more|continue reading|more|comments|阅读全文|阅读更多|查看详情|了解更多)$/i.test(title.trim());

async function store(sourceId: string, candidates: Candidate[], backfill: string | null): Promise<{ created: number; revised: number }> {
  let created = 0;
  let revised = 0;
  const seen = new Set<string>();
  for (const c of candidates) {
    const material = { ...c, sourceId, via: "fetch" as const, backfill };
    // A listing that names one article twice (a featured card and its list entry, a feed repeating an
    // item) stores its first entry only; the later ones would otherwise revise it on every fetch.
    const key = identityKeyFor(material);
    if (seen.has(key)) continue;
    seen.add(key);
    const res = await upsertMaterial(material);
    if (res.created) created += 1;
    if (res.revised) revised += 1;
    // Extraction first when the source wants full text and none came with the listing, else analysis.
    if (res.created || res.revised) await queueProcessing(res.articleId);
  }
  return { created, revised };
}

export async function collectSource(sourceId: string, opts: { force?: boolean } = {}): Promise<CollectResult> {
  const source = await loadSource(sourceId);
  if (!source) return { sourceId, status: "skipped", found: 0, created: 0, revised: 0, error: "missing" };
  if (!source.enabled && !opts.force) return { sourceId, status: "skipped", found: 0, created: 0, revised: 0, error: "paused" };
  if (source.kind === "mp_account" || source.kind === "external") {
    // WeChat accounts are reconciled by the mp job; external sources only receive reports.
    return { sourceId, status: "skipped", found: 0, created: 0, revised: 0 };
  }

  const [run] = await sql<{ id: number }[]>`INSERT INTO fetch_runs (source_id) VALUES (${sourceId}) RETURNING id`;
  const firstImport = !source.cursor?.initializedAt;
  let created = 0;
  let revised = 0;
  let found = 0;
  try {
    // A config entry this kind does not implement fails the run, visibly, instead of being ignored.
    const unsupported = unsupportedConfig(source.kind, source.config);
    if (unsupported.length) throw new FetchError(`unsupported config: ${unsupported.join(", ")}`);
    let candidates: Candidate[];
    let nextCursor: Record<string, unknown> = { ...(source.cursor ?? {}) };
    let detail: Record<string, unknown> | null = null;
    if (source.kind === "rss") {
      const rss = await fetchRss(source, opts);
      candidates = rss.candidates;
      // The first import has a smaller backfill cap than later runs: allow the next run to read
      // the ordinary window before accepting 304s. Persist validators only after store succeeds.
      if (!firstImport) nextCursor.rss = rss.validator;
      else delete nextCursor.rss;
      if (rss.notModified) detail = { notModified: true, httpStatus: 304 };
    }
    else if (source.kind === "web_list") candidates = await fetchWebList(source);
    else if (source.kind === "json_list") candidates = await fetchJsonList(source);
    else {
      const x = await fetchXSearch(source);
      candidates = x.candidates;
      if (x.lastId) nextCursor.lastTweetId = x.lastId;
      // A search longer than one run keeps its position for the next runs (shown in the admin).
      if (x.backlog.length) nextCursor.xBacklog = x.backlog;
      else delete nextCursor.xBacklog;
      detail = { pages: x.pages, truncated: x.truncated, backlog: x.backlog.length, backlogPages: x.backlogPages, dropped: x.dropped };
    }
    found = candidates.length;
    candidates = candidates.filter((c) => allowed(c.url, source)).map((c) => rewriteUrl(c, source)).filter((c) => !noiseFiltered(c, source));
    if (source.config.sortByPublishedAt) candidates.sort((a, b) => (b.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0));

    // First import of a new source: bounded, and archived by source time (never "today", never pushed).
    const backfillLimit = Number(source.config._aihot?.initialBackfillLimit ?? 30);
    const backfillMonths = Number(source.config._aihot?.initialBackfillMonths ?? 12);
    if (firstImport) {
      const cutoff = Date.now() - backfillMonths * 30 * 86400000;
      candidates = candidates.filter((c) => !c.publishedAt || c.publishedAt.getTime() >= cutoff).slice(0, backfillLimit);
    } else if (source.kind !== "x_search") {
      // X keeps every post it read: its watermark already covers them, so a cut here would lose them.
      candidates = candidates.slice(0, MAX_ITEMS_PER_RUN);
    }

    // Detail pages only for material we have not seen (bounded per run), and only for what the listing lacks.
    const d = source.config.detail;
    const known = await storedTitles(candidates.map((c) => c.url));
    const detailBudget = Number(d?.maxFetches ?? 0);
    let detailUsed = 0;
    for (const c of candidates) {
      // Listing dates the source marks unreliable are dropped; the detail page's rule decides.
      if (d?.publishedAtAuthoritative === true) c.publishedAt = null;
      const stored = known.get(c.url);
      if (stored !== undefined) {
        // The title came from the detail page: the listing's own rendering must not revise it back.
        if (d?.titleSelector || d?.titleRegex) c.title = stored;
        continue;
      }
      if (!d || detailUsed >= detailBudget) continue;
      const need: DetailNeed = {
        date: !c.publishedAt || d.upgradeDatePrecision === true,
        title: !!(d.titleSelector || d.titleRegex) && (d.titleAuthoritative === true || needsTitle(c.title)),
        summary: !!d.summarySelector && !c.excerpt,
        body: source.participation_mode === "editorial" && !c.bodyText && (!c.bodyStatus || c.bodyStatus === "pending"),
      };
      if (!need.date && !need.title && !need.summary) continue;
      detailUsed += 1;
      try {
        const got = await fetchDetail(c.url, source, need);
        if (got.title) c.title = got.title;
        if (got.summary) c.excerpt = got.summary;
        // The same Readability path as extraction, using bytes already fetched for the detail rules.
        // A confirmed body enters through normal material revisions and skips the redundant fetch job.
        if (got.body) {
          c.bodyHtml = got.body.html;
          c.bodyText = got.body.text;
          c.bodyStatus = "ok";
          if (!c.media?.length) c.media = got.body.images;
        }
        // A date-only listing value gives way to the detail page's time on the same day.
        if (got.publishedAt && (!c.publishedAt || Math.abs(got.publishedAt.getTime() - c.publishedAt.getTime()) < DAY_MS)) c.publishedAt = got.publishedAt;
      } catch {
        // detail is best effort
      }
    }

    ({ created, revised } = await store(sourceId, candidates, firstImport ? "first-import" : null));

    if (firstImport) nextCursor.initializedAt = new Date().toISOString();
    nextCursor.lastOkAt = new Date().toISOString();
    await sql`
      UPDATE sources SET last_fetch_at = now(), last_ok_at = now(), fail_count = 0, last_error = NULL,
        health = 'ok', cursor = ${sql.json(nextCursor as never)}, updated_at = now(),
        next_fetch_at = now() + make_interval(mins => interval_minutes)
      WHERE id = ${sourceId}`;
    await sql`UPDATE fetch_runs SET status = 'ok', finished_at = now(), found_count = ${found}, new_count = ${created},
                detail = ${detail ? sql.json(detail as never) : null} WHERE id = ${run!.id}`;
    return { sourceId, status: "ok", found, created, revised };
  } catch (error) {
    const message = String(error instanceof Error ? error.message : error).slice(0, 1000);
    const budget = error instanceof BudgetExceededError;
    await sql`
      UPDATE sources SET last_fetch_at = now(),
        fail_count = CASE WHEN ${budget} THEN fail_count ELSE fail_count + 1 END,
        last_error = ${message},
        health = CASE WHEN ${budget} THEN health WHEN fail_count + 1 >= 5 THEN 'failing' ELSE 'degraded' END,
        next_fetch_at = now() + make_interval(mins => CASE WHEN ${budget} THEN 15 ELSE LEAST(interval_minutes * (fail_count + 2), 360) END),
        updated_at = now()
      WHERE id = ${sourceId}`;
    await sql`UPDATE fetch_runs SET status = 'failed', finished_at = now(), found_count = ${found}, new_count = ${created}, error = ${message} WHERE id = ${run!.id}`;
    return { sourceId, status: "failed", found, created, revised, error: message };
  }
}

/** X ids begin with their millisecond timestamp (since 2010-11-04): the smallest id of a post made at `ms`. */
const xIdAt = (ms: number) => (BigInt(Math.max(0, ms - 1288834974657)) << 22n);

/**
 * Where an account's posts are known to be read up to. A quiet account's newest post can be months
 * old, but its last successful check read everything up to then; bounding a shard's search by the
 * post alone would re-read months of the other accounts' posts. Ten minutes before the check allows
 * for posts that reach the search late.
 */
function coveredTo(m: SourceRow): bigint {
  const own = BigInt(m.cursor!.lastTweetId);
  const checked = Date.parse(String(m.cursor?.lastOkAt ?? ""));
  if (!Number.isFinite(checked)) return own;
  const byTime = xIdAt(checked - 10 * 60_000);
  return byTime > own ? byTime : own;
}

/** Minutes between reads of a shard: editorial accounts every 15 minutes (configurable), hot-signal accounts 30 min. */
const X_SHARD_MINUTES: Record<string, number> = {
  editorial: Number(process.env.X_FETCH_INTERVAL_MINUTES || 15),
  hot_signal: 30,
};
const shardMinutes = (mode: string) => X_SHARD_MINUTES[mode] ?? 15;

/**
 * One search for a shard of X accounts (planXShards). Each post goes to the source whose handle wrote
 * it, and every account keeps its own fetch run, health and cursor. The oldest watermark bounds the
 * search, so no account misses a post (the others only see posts they already have again); afterwards
 * every account is covered up to the newest post the search saw, and the stretches still unread are
 * kept in each account's cursor, so they survive a change of shards.
 */
export async function collectXShard(key: string, sourceIds: string[]): Promise<{ key: string; status: "ok" | "failed" | "skipped"; accounts: number; found: number; created: number; error?: string }> {
  const members = (
    await sql<SourceRow[]>`
      SELECT id, name, kind, config, tier, participation_mode, first_party, interval_minutes, enabled, cursor, fail_count
      FROM sources WHERE id IN ${sql(sourceIds)}`
  ).filter((m) => m.enabled && shardHandle(m));
  if (members.length === 0) return { key, status: "skipped", accounts: 0, found: 0, created: 0 };
  const minutes = shardMinutes(members[0]!.participation_mode);
  const runs = new Map<string, number>();
  for (const m of members) runs.set(m.id, (await sql<{ id: number }[]>`INSERT INTO fetch_runs (source_id) VALUES (${m.id}) RETURNING id`)[0]!.id);

  const since = members.map(coveredTo).reduce((a, b) => (b < a ? b : a));
  const backlog: XBacklog[] = [];
  const stretches = new Set<string>();
  for (const m of members) {
    for (const b of (Array.isArray(m.cursor?.xBacklog) ? m.cursor.xBacklog : []) as XBacklog[]) {
      if (!stretches.has(`${b.query} ${b.next}`)) backlog.push(b);
      stretches.add(`${b.query} ${b.next}`);
    }
  }
  let read: XRead;
  try {
    read = await readXSearch(shardQuery(members.map((m) => shardHandle(m)!)), { lastId: String(since), backlog, subject: `x-shard:${key}` });
  } catch (error) {
    const message = String(error instanceof Error ? error.message : error).slice(0, 1000);
    const budget = error instanceof BudgetExceededError;
    for (const m of members) {
      await sql`
        UPDATE sources SET last_fetch_at = now(),
          fail_count = CASE WHEN ${budget} THEN fail_count ELSE fail_count + 1 END,
          last_error = ${message},
          health = CASE WHEN ${budget} THEN health WHEN fail_count + 1 >= 5 THEN 'failing' ELSE 'degraded' END,
          next_fetch_at = now() + make_interval(mins => CASE WHEN ${budget} THEN 15 ELSE LEAST(${minutes} * (fail_count + 2), 360) END),
          updated_at = now()
        WHERE id = ${m.id}`;
      await sql`UPDATE fetch_runs SET status = 'failed', finished_at = now(), error = ${message}, detail = ${sql.json({ shard: key, accounts: members.length })} WHERE id = ${runs.get(m.id)!}`;
    }
    return { key, status: "failed", accounts: members.length, found: 0, created: 0, error: message };
  }

  const detail = { shard: key, accounts: members.length, pages: read.pages, truncated: read.truncated, backlog: read.backlog.length, backlogPages: read.backlogPages, dropped: read.dropped };
  let found = 0;
  let created = 0;
  for (const m of members) {
    const handle = shardHandle(m)!.toLowerCase();
    const mine = read.tweets.filter((t) => t.user.screen_name.toLowerCase() === handle);
    const stored = await store(m.id, mine.map(tweetToCandidate).map((c) => rewriteUrl(c, m)).filter((c) => !noiseFiltered(c, m)), null);
    found += mine.length;
    created += stored.created;
    const own = String(m.cursor!.lastTweetId);
    const cursor: Record<string, unknown> = { ...m.cursor, lastTweetId: read.lastId && BigInt(read.lastId) > BigInt(own) ? read.lastId : own, lastOkAt: new Date().toISOString() };
    if (read.backlog.length) cursor.xBacklog = read.backlog;
    else delete cursor.xBacklog;
    await sql`
      UPDATE sources SET last_fetch_at = now(), last_ok_at = now(), fail_count = 0, last_error = NULL,
        health = 'ok', cursor = ${sql.json(cursor as never)}, interval_minutes = ${minutes}, updated_at = now(),
        next_fetch_at = now() + make_interval(mins => ${minutes})
      WHERE id = ${m.id}`;
    await sql`UPDATE fetch_runs SET status = 'ok', finished_at = now(), found_count = ${mine.length}, new_count = ${stored.created},
                detail = ${sql.json(detail as never)} WHERE id = ${runs.get(m.id)!}`;
  }
  return { key, status: "ok", accounts: members.length, found, created };
}

/** X accounts read by shard: a plain query and a watermark (the first fetch of an account is its own). */
const sharded = () => sql`kind = 'x_search' AND config->>'query' ~* ${SHARDABLE_SQL} AND coalesce(config->>'searchType', 'Latest') = 'Latest' AND cursor->>'lastTweetId' IS NOT NULL`;

/** Every minute: a shard is read when any of its accounts is due, all of them at once. */
async function scheduleXShards(): Promise<number> {
  const rows = await sql<Array<Pick<SourceRow, "id" | "kind" | "config" | "cursor" | "participation_mode"> & { due: boolean }>>`
    SELECT id, kind, config, cursor, participation_mode, (next_fetch_at IS NULL OR next_fetch_at <= now()) AS due
    FROM sources WHERE enabled AND ${sharded()}`;
  const due = new Set(rows.filter((r) => r.due).map((r) => r.id));
  let enqueued = 0;
  for (const shard of planXShards(rows)) {
    if (!shard.sourceIds.some((id) => due.has(id))) continue;
    await enqueue(QUEUES.fetchXShard, { key: shard.key, sourceIds: shard.sourceIds }, { singletonKey: shard.key });
    await sql`UPDATE sources SET next_fetch_at = now() + interval '3 minutes' WHERE id IN ${sql(shard.sourceIds)}`;
    enqueued += 1;
  }
  return enqueued;
}

/** Every minute: enqueue due sources (enabled, not WeChat/external), oldest due first; X accounts by shard. */
export async function scheduleDueSources(limit = Number(process.env.FETCH_SCHEDULE_BATCH || 40)): Promise<{ enqueued: number; shards: number }> {
  const kinds: string[] = (process.env.COLLECT_KINDS || "rss,web_list,json_list,x_search").split(",");
  // Listings fetched through Jina Reader are paid; development can leave them out.
  const skipJina = process.env.COLLECT_SKIP_JINA === "true";
  const rows = await sql<{ id: string }[]>`
    SELECT id FROM sources
    WHERE enabled AND kind IN ${sql(kinds)} AND (next_fetch_at IS NULL OR next_fetch_at <= now()) AND NOT (${sharded()})
      ${skipJina ? sql`AND config::text NOT LIKE '%r.jina.ai%'` : sql``}
    ORDER BY next_fetch_at NULLS FIRST LIMIT ${limit}`;
  for (const r of rows) {
    await enqueue(QUEUES.fetchSource, { sourceId: r.id }, { singletonKey: r.id });
    await sql`UPDATE sources SET next_fetch_at = now() + interval '10 minutes' WHERE id = ${r.id}`;
  }
  const shards = kinds.includes("x_search") ? await scheduleXShards() : 0;
  return { enqueued: rows.length, shards };
}

/**
 * Daily: adapt each source's interval to its recent output (active 15 min … quiet 120 min).
 * hot_signal sources are allowed to be slower.
 */
export async function adaptIntervals(): Promise<{ updated: number }> {
  const rows = await sql<Array<Pick<SourceRow, "id" | "participation_mode" | "kind" | "config" | "cursor"> & { paid_listing: boolean; per_day: number }>>`
    SELECT s.id, s.participation_mode, s.kind, s.config, s.cursor, coalesce(s.config->>'url', '') LIKE 'https://r.jina.ai/%' AS paid_listing,
      (SELECT count(*) FROM articles a WHERE a.source_id = s.id AND a.discovered_at > now() - interval '7 days' AND NOT a.backfill) / 7.0 AS per_day
    FROM sources s WHERE s.enabled AND s.kind IN ('rss', 'web_list', 'json_list', 'x_search')`;
  let updated = 0;
  for (const r of rows) {
    const perDay = Number(r.per_day);
    // Editorial sites and feeds are looked at hourly at least (they cost nothing);
    // editorial X and listings read through Jina stop at two hours (paid per call, within their budgets);
    // hot signals may wait longer.
    const max = r.participation_mode === "hot_signal" ? 180 : r.kind === "x_search" || r.paid_listing ? 120 : 60;
    // Listings read through Jina are not looked at more than hourly: busy ones would outrun its daily budget.
    const min = r.paid_listing ? 60 : 15;
    // X accounts read by shard follow the shard's pace, whatever their own volume.
    const target = shardHandle(r) ? shardMinutes(r.participation_mode) : perDay <= 0.15 ? max : Math.round(Math.min(max, Math.max(min, (24 * 60) / (perDay * 3))));
    const res = await sql`UPDATE sources SET interval_minutes = ${target} WHERE id = ${r.id} AND interval_minutes <> ${target}`;
    updated += res.count;
  }
  return { updated };
}
