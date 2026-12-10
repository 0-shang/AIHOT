import type { DraftOrderPick, DraftSimData, MockProspectItem, ProspectDetailData } from "./types.ts";

const TEAM_CN: Record<string, string> = {
  ATL: "老鹰", BOS: "凯尔特人", BKN: "篮网", CHA: "黄蜂", CHI: "公牛",
  CLE: "骑士", DAL: "独行侠", DEN: "掘金", DET: "活塞", GS: "勇士", GSW: "勇士",
  HOU: "火箭", IND: "步行者", LAC: "快船", LAL: "湖人", MEM: "灰熊",
  MIA: "热火", MIL: "雄鹿", MIN: "森林狼", NO: "鹈鹕", NOP: "鹈鹕",
  NY: "尼克斯", NYK: "尼克斯", OKC: "雷霆", ORL: "魔术", PHI: "76人",
  PHX: "太阳", POR: "开拓者", SAC: "国王", SA: "马刺", SAS: "马刺",
  TOR: "猛龙", UTA: "爵士", UTAH: "爵士", WAS: "奇才", WSH: "奇才",
};

// 2027 NBA 3-2-1 乐透新规：
// - 规则 6a：2026 年状元签原始球队 (WAS) 2027 不可再获状元签
// - 规则 6b：2025 (#5) 与 2026 (#2) 连续两年进前 5 的原始球队 (UTA) 2027 不可再进前 5
const NO1_BLOCKED_ORIG = new Set(["WAS", "WSH"]);
const TOP5_BLOCKED_ORIG = new Set(["UTA", "UTAH"]);

function parseWinPctNum(winPct: string, record: string): number {
  const n = Number.parseFloat(winPct);
  if (Number.isFinite(n)) return n;
  const m = record.match(/(\d+)\s*-\s*(\d+)/);
  if (m) {
    const w = Number.parseInt(m[1] ?? "0", 10);
    const l = Number.parseInt(m[2] ?? "0", 10);
    if (w + l > 0) return w / (w + l);
  }
  return 0.5;
}

function assign2027LotteryOdds(round1Picks: DraftOrderPick[]) {
  const lottery = round1Picks.slice(0, 16);
  // 找出战绩倒数前 3 的原始球队（选秀降级区，扣 1 球变为 2 球）
  const sortedByRecord = [...lottery].sort(
    (a, b) => parseWinPctNum(a.winPct, a.record) - parseWinPctNum(b.winPct, b.record),
  );
  const relegatedPicks = new Set(sortedByRecord.slice(0, 3).map((p) => p.pick));

  const ballsByPick = new Map<number, number>();
  for (const p of lottery) {
    let balls = 3;
    if (p.pick >= 15) balls = 1;
    else if (p.pick >= 11) balls = 2;
    else if (relegatedPicks.has(p.pick)) balls = 2;
    ballsByPick.set(p.pick, balls);
  }

  let eligibleNo1Balls = 0;
  for (const p of lottery) {
    const orig = p.origAbbr.toUpperCase();
    if (!NO1_BLOCKED_ORIG.has(orig) && !TOP5_BLOCKED_ORIG.has(orig)) {
      eligibleNo1Balls += ballsByPick.get(p.pick) ?? 0;
    }
  }

  for (const p of lottery) {
    const orig = p.origAbbr.toUpperCase();
    if (NO1_BLOCKED_ORIG.has(orig) || TOP5_BLOCKED_ORIG.has(orig) || eligibleNo1Balls === 0) {
      p.odds1 = "0.0%";
    } else {
      const balls = ballsByPick.get(p.pick) ?? 0;
      p.odds1 = `${((balls / eligibleNo1Balls) * 100).toFixed(1)}%`;
    }
  }
}

function decodeHtml(s: string): string {
  return s
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .trim();
}

function stripTags(s: string): string {
  return decodeHtml(s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
}

function normAbbr(raw: string): string {
  const u = raw.toUpperCase();
  if (u === "GS") return "GS";
  if (u === "NO") return "NO";
  if (u === "NY") return "NY";
  if (u === "SA") return "SA";
  if (u === "UTA") return "UTAH";
  if (u === "WAS") return "WSH";
  return u;
}

function teamCn(abbr: string): string {
  return TEAM_CN[abbr.toUpperCase()] ?? abbr.toUpperCase();
}

let cachedSim: { data: DraftSimData; at: number } | null = null;
const prospectCache = new Map<string, { data: ProspectDetailData; at: number }>();

const SIM_TTL_MS = 30 * 60 * 1000;
const PROSPECT_TTL_MS = 60 * 60 * 1000;

async function fetchHtml(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`Tankathon HTTP ${res.status} for ${url}`);
  return await res.text();
}

export async function fetchTankathonDraftSim(): Promise<DraftSimData> {
  const now = Date.now();
  if (cachedSim && now - cachedSim.at < SIM_TTL_MS && cachedSim.data.picks.length >= 30) {
    return cachedSim.data;
  }

  const [homeHtml, mockHtml] = await Promise.all([
    fetchHtml("https://www.tankathon.com/"),
    fetchHtml("https://www.tankathon.com/mock_draft"),
  ]);

  // 1. Parse Round 1 (1-30) from home table
  const homeRows = homeHtml.match(/<tr class="pick-row[^"]*"[\s\S]*?<\/tr>/g) ?? [];
  const round1Picks: DraftOrderPick[] = [];

  for (let i = 0; i < homeRows.length && i < 30; i++) {
    const row = homeRows[i]!;
    const tds = Array.from(row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)).map((m) => stripTags(m[1] ?? ""));
    const logos = Array.from(row.matchAll(/\/nba\/([a-z]+)\.svg/gi)).map((m) => (m[1] ?? "").toUpperCase());
    const origRaw = logos[0] ?? "TBD";
    const destRaw = logos[1] && logos[1] !== origRaw ? logos[1] : origRaw;
    const origAbbr = normAbbr(origRaw);
    const destAbbr = normAbbr(destRaw);

    const pickNum = i + 1;
    const record = tds[2] ?? "-";
    const winPct = tds[3] ?? "-";
    const gb = tds[4] ?? "-";
    const streak = tds[5] ?? "-";
    const l10 = tds[6] ?? "-";

    round1Picks.push({
      pick: pickNum,
      seed: pickNum,
      origAbbr,
      destAbbr,
      origNameCn: teamCn(origRaw),
      destNameCn: teamCn(destRaw),
      record,
      winPct,
      gb,
      streak,
      l10,
      odds1: "-",
      isRocketsRelated: origRaw === "HOU" || destRaw === "HOU",
    });
  }

  assign2027LotteryOdds(round1Picks);

  // 2. Parse all 60 mock rows (team logo + prospect) from /mock_draft
  const mockBlocks = mockHtml.split('<div class="mock-row">').slice(1, 61);
  const prospects: MockProspectItem[] = [];
  const round2Picks: DraftOrderPick[] = [];

  mockBlocks.forEach((block, idx) => {
    const pickNum = idx + 1;
    const logos = Array.from(block.matchAll(/\/nba\/([a-z]+)\.svg/gi)).map((m) => (m[1] ?? "").toUpperCase());
    const slugMatch = block.match(/href="\/players\/([^"]+)"/);
    const nameMatch = block.match(/<div class="mock-row-name">([^<]+)<\/div>/);
    const spMatch = block.match(/<div class="mock-row-school-position">([^<]+)<\/div>/);
    const hwMatch = block.match(/<div class="section height-weight"><div>([^<]+)<\/div><div>([^<]+)<\/div><\/div>/);
    const yaMatch = block.match(/<div class="section year-age[^"]*"><div>([^<]+)<\/div><div>([^<]+)<\/div><\/div>/);

    const ptsMatch = block.match(/class="stat pts"><div class="value">([^<]+)<\/div>/);
    const rebMatch = block.match(/class="stat reb"><div class="value">([^<]+)<\/div>/);
    const astMatch = block.match(/class="stat ast"><div class="value">([^<]+)<\/div>/);
    const blkMatch = block.match(/class="stat blk[^"]*"><div class="value">([^<]+)<\/div>/);
    const stlMatch = block.match(/class="stat stl[^"]*"><div class="value">([^<]+)<\/div>/);

    const spRaw = decodeHtml(spMatch?.[1] ?? "");
    const [pos = "", school = ""] = spRaw.split("|").map((x) => x.trim());

    prospects.push({
      rank: pickNum,
      slug: slugMatch?.[1] ?? `prospect-${pickNum}`,
      name: decodeHtml(nameMatch?.[1] ?? `Prospect #${pickNum}`),
      position: pos,
      school,
      height: decodeHtml(hwMatch?.[1] ?? "-"),
      weight: decodeHtml(hwMatch?.[2] ?? "-"),
      year: decodeHtml(yaMatch?.[1] ?? ""),
      age: decodeHtml(yaMatch?.[2] ?? ""),
      pts: ptsMatch?.[1]?.trim() ?? "-",
      reb: rebMatch?.[1]?.trim() ?? "-",
      ast: astMatch?.[1]?.trim() ?? "-",
      blk: blkMatch?.[1]?.trim() ?? "-",
      stl: stlMatch?.[1]?.trim() ?? "-",
    });

    if (pickNum > 30) {
      const destRaw = logos[0] ?? "TBD";
      const origRaw = logos[1] ?? destRaw;
      round2Picks.push({
        pick: pickNum,
        seed: pickNum,
        origAbbr: normAbbr(origRaw),
        destAbbr: normAbbr(destRaw),
        origNameCn: teamCn(origRaw),
        destNameCn: teamCn(destRaw),
        record: "-",
        winPct: "-",
        gb: "-",
        streak: "-",
        l10: "-",
        odds1: "次轮",
        isRocketsRelated: origRaw === "HOU" || destRaw === "HOU",
      });
    }
  });

  const data: DraftSimData = {
    season: "2027",
    updatedAt: new Date().toISOString(),
    lotteryCount: 16,
    picks: [...round1Picks, ...round2Picks],
    prospects,
  };

  cachedSim = { data, at: now };
  return data;
}

export async function fetchTankathonProspectDetail(slug: string): Promise<ProspectDetailData | null> {
  if (!/^[a-z0-9-]+$/i.test(slug)) return null;
  const now = Date.now();
  const hit = prospectCache.get(slug);
  if (hit && now - hit.at < PROSPECT_TTL_MS) return hit.data;

  const html = await fetchHtml(`https://www.tankathon.com/players/${slug}`);
  const sim = cachedSim?.data;
  const base = sim?.prospects.find((p) => p.slug === slug);

  const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
  const name = h1Match ? stripTags(h1Match[1] ?? "") : (base?.name ?? slug);

  // Extract stat-container label/value pairs
  const statPairs = Array.from(
    html.matchAll(/<div class="stat-label">([^<]+)<\/div><div class="stat-data">([^<]+)<\/div>/g),
  );
  const perGame: Record<string, string> = {};
  const advanced: Record<string, string> = {};

  const advKeys = new Set(["TS%", "EFG%", "3PAR", "FTAR", "PER", "OWS/40", "DWS/40", "WS/40", "ORTG", "DRTG", "OBPM", "DBPM", "BPM"]);
  for (const m of statPairs) {
    const k = decodeHtml(m[1] ?? "");
    const v = decodeHtml(m[2] ?? "");
    if (!k || !v) continue;
    if (advKeys.has(k)) {
      if (!advanced[k]) advanced[k] = v;
    } else if (!perGame[k]) {
      perGame[k] = v;
    }
  }

  const pickIdx = base ? base.rank - 1 : -1;
  const pickInfo = pickIdx >= 0 && sim?.picks[pickIdx] ? sim.picks[pickIdx] : null;

  const detail: ProspectDetailData = {
    slug,
    name,
    position: base?.position ?? "-",
    school: base?.school ?? "-",
    year: base?.year ?? "",
    height: base?.height ?? "-",
    weight: base?.weight ?? "-",
    age: base?.age ?? "",
    bigBoardRank: base?.rank ?? null,
    mockPick: pickInfo?.pick ?? base?.rank ?? null,
    mockTeamAbbr: pickInfo?.destAbbr ?? null,
    perGame,
    advanced,
  };

  prospectCache.set(slug, { data: detail, at: now });
  return detail;
}
