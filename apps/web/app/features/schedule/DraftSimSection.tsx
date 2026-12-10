import { useEffect, useRef, useState } from "react";
import { LotteryBallMachine } from "./LotteryBallMachine";
import { AuthModal, useCurrentUser } from "../community/AuthModal";
import { CommentSection } from "../community/CommentSection";
import {
  createDraftSave,
  deleteDraftSave,
  fetchDraftSaves,
  type DraftSaveItem,
} from "../community/userApi";
import {
  fetchDraftSim,
  fetchProspectDetail,
  type DraftOrderPick,
  type DraftSimData,
  type MockProspectItem,
  type ProspectDetailData,
} from "./rocketsApi";

const LOTTERY_RULES_CN = [
  "16支球队的抽签阵容包括：10支未能进入附加赛的球队、4支9/10号种子球队以及2支7/8号附加赛失利球队。",
  "根据球队排名分配抽签球：未进入附加赛的球队获得 3 个球，9/10 支附加赛种子球队获得 2 个球，7/8 支附加赛失利球队获得 1 个球。",
  "战绩最差的三支球队将被“降级”，并受到失去一个选秀球的处罚（总抽签球数从 3 个减少到 2 个）。",
  "前16名全部通过抽奖方式产生。",
  "被降级的球队保证获得前12顺位选秀权。",
  "选秀限制规定，一支球队的首轮选秀权不能连续两年都是状元，也不能连续三年都是前五顺位。",
  "7/8 附加赛获胜球队和非附加赛季后赛球队，按战绩排序，分配第 17-30 顺位（季后赛种子排名和结果无关紧要）。",
  "季后赛战绩相同的球队将通过随机抽签决定先选秀权。",
  "第二轮的前16个选号与彩票开奖顺序相反。",
  "第二轮剩余的选秀顺位按照第17至30顺位进行，如果出现平局，则按各队首轮选秀顺位的倒序进行。",
];

// 2027 NBA 3-2-1 乐透新规：
// - 规则 6a：奇才 (WAS) 为 2026 年状元签得主，2027 不可再获状元（禁 #1）
// - 规则 6b：爵士 (UTA) 在 2025 (#5) 与 2026 (#2) 连续两年进前 5，2027 不可进前 5（禁 #1-#5）
const NO1_BLOCKED_ORIG = new Set(["WAS", "WSH"]);
const TOP5_BLOCKED_ORIG = new Set(["UTA", "UTAH"]);

// 动态结算 2027 首轮所有关键多队互换池与保护条款：
// 1. 三队互换池 (UTA / CLE / MIN)：最高→灰熊 (MEM)，第二→爵士 (UTA)，最低→太阳 (PHX)
// 2. 两队互换池 (MIL / NO)：最高→鹈鹕 (NOP)，较低→老鹰 (ATL)
// 3. 两队互换池 (BKN / HOU)：最高→火箭 (HOU)，较低→篮网 (BKN)
// 4. 独行侠前 2 顺位保护 (DAL -> CHA)：若 DAL 抽中 #1 或 #2，保护触发由独行侠自留
function resolveDynamicSwaps(picks: DraftOrderPick[]): DraftOrderPick[] {
  const next = picks.map((p) => ({ ...p }));
  const r1 = next.slice(0, 30);

  const findIndices = (set: Set<string>) => {
    const out: number[] = [];
    for (let i = 0; i < r1.length; i++) {
      if (set.has(r1[i]!.origAbbr.toUpperCase())) out.push(i);
    }
    out.sort((a, b) => r1[a]!.pick - r1[b]!.pick);
    return out;
  };

  // 1. UTA / CLE / MIN -> MEM, UTAH, PHX
  const utaPool = findIndices(new Set(["UTA", "UTAH", "CLE", "MIN"]));
  if (utaPool.length === 3) {
    const targets = [
      { destAbbr: "MEM", destNameCn: "灰熊", isRocketsRelated: false },
      { destAbbr: "UTAH", destNameCn: "爵士", isRocketsRelated: false },
      { destAbbr: "PHX", destNameCn: "太阳", isRocketsRelated: false },
    ];
    for (let k = 0; k < 3; k++) {
      const idx = utaPool[k]!;
      next[idx] = { ...next[idx]!, ...targets[k]! };
    }
  }

  // 2. MIL / NO(NOP) -> NO(鹈鹕), ATL(老鹰)
  const milNoPool = findIndices(new Set(["MIL", "NO", "NOP"]));
  if (milNoPool.length === 2) {
    next[milNoPool[0]!] = { ...next[milNoPool[0]!], destAbbr: "NO", destNameCn: "鹈鹕" };
    next[milNoPool[1]!] = { ...next[milNoPool[1]!], destAbbr: "ATL", destNameCn: "老鹰" };
  }

  // 3. BKN / HOU -> HOU(火箭), BKN(篮网)
  const bknHouPool = findIndices(new Set(["BKN", "HOU"]));
  if (bknHouPool.length === 2) {
    next[bknHouPool[0]!] = { ...next[bknHouPool[0]!], destAbbr: "HOU", destNameCn: "火箭", isRocketsRelated: true };
    next[bknHouPool[1]!] = { ...next[bknHouPool[1]!], destAbbr: "BKN", destNameCn: "篮网", isRocketsRelated: true };
  }

  // 4. DAL 前 2 顺位保护（抽中 #1/#2 归独行侠自留，#3 及以后归黄蜂）
  const dalIdx = r1.findIndex((p) => p.origAbbr.toUpperCase() === "DAL");
  if (dalIdx >= 0) {
    const dalPick = next[dalIdx]!;
    if (dalPick.pick <= 2) {
      next[dalIdx] = { ...dalPick, destAbbr: "DAL", destNameCn: "独行侠" };
    } else {
      next[dalIdx] = { ...dalPick, destAbbr: "CHA", destNameCn: "黄蜂" };
    }
  }

  return next;
}

function parseWinPctVal(winPct: string, record: string): number {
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

type WeightedPick = DraftOrderPick & {
  balls: number;
  relegated: boolean;
  no1Blocked: boolean;
  top5Blocked: boolean;
};

function weightedSelect<T extends { balls: number }>(pool: T[]): T {
  const total = pool.reduce((sum, item) => sum + item.balls, 0);
  let r = Math.random() * total;
  for (let i = 0; i < pool.length; i++) {
    r -= pool[i]!.balls;
    if (r <= 0) return pool[i]!;
  }
  return pool[pool.length - 1]!;
}

function normalize2027Odds(picks: DraftOrderPick[], lotCount: number): DraftOrderPick[] {
  const lottery = picks.slice(0, lotCount);
  const byRecord = [...lottery].sort(
    (a, b) => parseWinPctVal(a.winPct, a.record) - parseWinPctVal(b.winPct, b.record),
  );
  const relegatedSeeds = new Set(byRecord.slice(0, 3).map((p) => p.seed));

  const ballsByPick = new Map<number, number>();
  for (let i = 0; i < lottery.length; i++) {
    const p = lottery[i]!;
    const pos = i + 1;
    let balls = 3;
    if (pos >= 15) balls = 1;
    else if (pos >= 11) balls = 2;
    else if (relegatedSeeds.has(p.seed)) balls = 2;
    ballsByPick.set(p.pick, balls);
  }

  let eligibleBalls = 0;
  for (const p of lottery) {
    const orig = p.origAbbr.toUpperCase();
    if (!NO1_BLOCKED_ORIG.has(orig) && !TOP5_BLOCKED_ORIG.has(orig)) {
      eligibleBalls += ballsByPick.get(p.pick) ?? 0;
    }
  }

  return picks.map((p, idx) => {
    if (idx >= lotCount) return p;
    const orig = p.origAbbr.toUpperCase();
    if (NO1_BLOCKED_ORIG.has(orig) || TOP5_BLOCKED_ORIG.has(orig) || eligibleBalls === 0) {
      return { ...p, odds1: "0.0%" };
    }
    const balls = ballsByPick.get(p.pick) ?? 0;
    return { ...p, odds1: `${((balls / eligibleBalls) * 100).toFixed(1)}%` };
  });
}

function applyDynamicSwapPools(picks: DraftOrderPick[]): DraftOrderPick[] {
  const out = picks.map((p) => ({ ...p }));
  const assignPool = (origSet: Set<string>, targets: Array<{ abbr: string; nameCn: string }>) => {
    const matched = out
      .filter((p) => p.pick <= 30 && origSet.has(p.origAbbr.toUpperCase()))
      .sort((a, b) => a.pick - b.pick);
    if (matched.length < targets.length) return;
    for (let i = 0; i < targets.length; i++) {
      const p = matched[i]!;
      const t = targets[i]!;
      p.destAbbr = t.abbr;
      p.destNameCn = t.nameCn;
      p.isRocketsRelated = p.origAbbr.toUpperCase() === "HOU" || t.abbr === "HOU";
    }
  };

  // 2027 多队互换池：
  // 1) {CLE, UTA, MIN} -> MEM(最靠前), UTA(第二靠前), PHX(最靠后)
  assignPool(new Set(["CLE", "UTA", "UTAH", "MIN"]), [
    { abbr: "MEM", nameCn: "灰熊" },
    { abbr: "UTAH", nameCn: "爵士" },
    { abbr: "PHX", nameCn: "太阳" },
  ]);
  // 2) {MIL, NO} -> NO(更靠前), ATL(更靠后)
  assignPool(new Set(["MIL", "NO", "NOP"]), [
    { abbr: "NO", nameCn: "鹈鹕" },
    { abbr: "ATL", nameCn: "老鹰" },
  ]);
  // 3) {BKN, HOU} -> HOU(更靠前), BKN(更靠后)
  assignPool(new Set(["BKN", "HOU"]), [
    { abbr: "HOU", nameCn: "火箭" },
    { abbr: "BKN", nameCn: "篮网" },
  ]);

  return out;
}

function rebuildWithRound2(newLottery: DraftOrderPick[], allPicks: DraftOrderPick[], lotCount: number): DraftOrderPick[] {
  const round2First16 = allPicks.slice(30, 30 + lotCount);
  const inverseLotOrder = [...newLottery].reverse();
  const reorderedRound2First16: DraftOrderPick[] = [];
  const unusedR2 = [...round2First16];
  for (let i = 0; i < inverseLotOrder.length; i++) {
    const orig = inverseLotOrder[i]!.origAbbr;
    const matchIdx = unusedR2.findIndex((r) => r.origAbbr === orig);
    if (matchIdx >= 0) {
      const matched = unusedR2.splice(matchIdx, 1)[0]!;
      reorderedRound2First16.push({ ...matched, pick: 31 + i });
    }
  }
  while (unusedR2.length > 0) {
    const rest = unusedR2.shift()!;
    reorderedRound2First16.push({ ...rest, pick: 31 + reorderedRound2First16.length });
  }

  return applyDynamicSwapPools([
    ...newLottery,
    ...allPicks.slice(lotCount, 30),
    ...reorderedRound2First16,
    ...allPicks.slice(30 + lotCount),
  ]);
}

function applySimSeeds(allPicks: DraftOrderPick[], seeds: number[], lotCount: number): DraftOrderPick[] | null {
  if (seeds.length !== lotCount) return null;
  const bySeed = new Map(allPicks.slice(0, lotCount).map((p) => [p.seed, p]));
  const newLottery: DraftOrderPick[] = [];
  for (let i = 0; i < seeds.length; i++) {
    const item = bySeed.get(seeds[i]!);
    if (!item) return null;
    newLottery.push({ ...item, pick: i + 1 });
  }
  return rebuildWithRound2(newLottery, allPicks, lotCount);
}

function loadSameOriginLogo(abbr: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = `/api/site/rockets/team-logo/${abbr.toLowerCase()}`;
  });
}

function drawLogoContain(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  boxW: number,
  boxH: number,
) {
  const nw = img.naturalWidth || img.width || boxW;
  const nh = img.naturalHeight || img.height || boxH;
  const scale = Math.min(boxW / nw, boxH / nh);
  const dw = nw * scale;
  const dh = nh * scale;
  ctx.drawImage(img, x + (boxW - dw) / 2, y + (boxH - dh) / 2, dw, dh);
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(`${s}…`).width > maxWidth) {
    s = s.slice(0, -1);
  }
  return `${s}…`;
}

async function generateSharePosterDataUrl(
  picks: DraftOrderPick[],
  prospects: MockProspectItem[],
  shareUrl: string,
  _isDark: boolean,
): Promise<string> {
  const W = 750;
  const H = 1120;
  const SCALE = 4; // 4x 4K 超清无损海报（3000×4480）
  const canvas = document.createElement("canvas");
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  ctx.scale(SCALE, SCALE);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const crimson = "#CE1141";

  // 1. 深邃球馆午夜背景 + 舞台聚光灯渐变
  ctx.fillStyle = "#080A0F";
  ctx.fillRect(0, 0, W, H);

  const redSpot = ctx.createRadialGradient(540, 90, 0, 540, 90, 480);
  redSpot.addColorStop(0, "rgba(206, 17, 65, 0.26)");
  redSpot.addColorStop(0.52, "rgba(206, 17, 65, 0.05)");
  redSpot.addColorStop(1, "rgba(206, 17, 65, 0)");
  ctx.fillStyle = redSpot;
  ctx.fillRect(0, 0, W, H);

  const whiteSpot = ctx.createRadialGradient(160, 0, 0, 160, 0, 360);
  whiteSpot.addColorStop(0, "rgba(255, 255, 255, 0.08)");
  whiteSpot.addColorStop(1, "rgba(255, 255, 255, 0)");
  ctx.fillStyle = whiteSpot;
  ctx.fillRect(0, 0, W, H);

  // 2. 顶部导航条 (y = 0..76)
  // 原版 RingMark 图标
  ctx.save();
  ctx.strokeStyle = "#F8FAFC";
  ctx.lineWidth = 2.8;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.arc(52, 40, 11.5, -Math.PI * 0.35, Math.PI * 1.4, false);
  ctx.stroke();
  ctx.fillStyle = crimson;
  ctx.beginPath();
  ctx.arc(52, 40, 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.textAlign = "left";
  ctx.font = "900 24px -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.fillStyle = "#F8FAFC";
  ctx.fillText("CLUTCH", 74, 48);
  const cw = ctx.measureText("CLUTCH").width;
  ctx.fillStyle = crimson;
  ctx.fillText("WIRE", 74 + cw + 3, 48);

  ctx.fillStyle = "rgba(248, 250, 252, 0.54)";
  ctx.font = "700 13px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textAlign = "right";
  ctx.fillText("2027 NBA DRAFT LOTTERY", 710, 46);
  ctx.textAlign = "left";

  ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, 76);
  ctx.lineTo(W, 76);
  ctx.stroke();

  // Preload all 16 team logos via same-origin proxy
  const top16 = picks.slice(0, 16);
  const logos = await Promise.all(top16.map((p) => loadSameOriginLogo(p.destAbbr)));

  // 3. 第一层 · 状元主舞台 (y = 76..296)
  const p1 = top16[0];
  const m1 = prospects[0];

  if (logos[0]) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 76, W, 220);
    ctx.clip();
    ctx.globalAlpha = 0.075;
    drawLogoContain(ctx, logos[0], 460, 52, 270, 270);
    ctx.restore();
  }

  // 超大斜体金属感 01
  const numGrad = ctx.createLinearGradient(42, 104, 42, 174);
  numGrad.addColorStop(0, "#FFFFFF");
  numGrad.addColorStop(0.65, "#CBD5E1");
  numGrad.addColorStop(1, "#94A3B8");
  ctx.fillStyle = numGrad;
  ctx.font = "italic 900 78px -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.fillText("01", 42, 170);

  ctx.fillStyle = "rgba(255, 255, 255, 0.52)";
  ctx.font = "800 12px -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.fillText("NO.1 OVERALL PICK", 148, 134);

  ctx.fillStyle = "rgba(255, 255, 255, 0.72)";
  ctx.font = "700 13px -apple-system, 'PingFang SC', sans-serif";
  ctx.fillText("状元签归属", 148, 156);

  if (p1) {
    const teamTitle = p1.origAbbr !== p1.destAbbr ? `${p1.destNameCn}（来自${p1.origNameCn}）` : p1.destNameCn;
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "900 34px -apple-system, 'PingFang SC', sans-serif";
    if (ctx.measureText(teamTitle).width > 440) {
      ctx.font = "900 26px -apple-system, 'PingFang SC', sans-serif";
    }
    ctx.fillText(truncateText(ctx, teamTitle, 470), 42, 224);
  }

  if (m1) {
    ctx.font = "700 19px -apple-system, 'PingFang SC', sans-serif";
    const nameStr = m1.name;
    const nw = ctx.measureText(nameStr).width;
    ctx.fillStyle = "#E2E8F0";
    ctx.fillText(nameStr, 42, 260);
    ctx.fillStyle = "rgba(226, 232, 240, 0.58)";
    ctx.font = "500 16px -apple-system, 'PingFang SC', sans-serif";
    const metaStr = ` · ${m1.position} · ${m1.school}`;
    ctx.fillText(truncateText(ctx, metaStr, Math.max(80, 470 - nw)), 42 + nw, 260);
  }

  // 右侧主队徽 + 径向背光
  const crestGlow = ctx.createRadialGradient(612, 186, 0, 612, 186, 96);
  crestGlow.addColorStop(0, "rgba(206, 17, 65, 0.34)");
  crestGlow.addColorStop(0.5, "rgba(255, 255, 255, 0.10)");
  crestGlow.addColorStop(1, "rgba(255, 255, 255, 0)");
  ctx.fillStyle = crestGlow;
  ctx.beginPath();
  ctx.arc(612, 186, 96, 0, Math.PI * 2);
  ctx.fill();

  if (logos[0]) {
    drawLogoContain(ctx, logos[0], 546, 120, 132, 132);
  }

  ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, 296);
  ctx.lineTo(W, 296);
  ctx.stroke();

  // 4. 第二层 · #02 / #03 / #04 三连竖卡 (y = 318..504，统一暗黑玻璃样式)
  const cardW = 218;
  const cardH = 186;
  const cardGap = 16;
  const cardsX0 = 32;
  const cardsY = 318;

  for (let i = 1; i <= 3; i++) {
    const pk = top16[i];
    if (!pk) continue;
    const pr = prospects[i];
    const cx = cardsX0 + (i - 1) * (cardW + cardGap);
    const cy = cardsY;

    ctx.fillStyle = "rgba(255, 255, 255, 0.038)";
    ctx.strokeStyle = "rgba(255, 255, 255, 0.09)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(cx, cy, cardW, cardH, 16);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "rgba(255, 255, 255, 0.52)";
    ctx.font = "800 15px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "left";
    ctx.fillText(`#${String(pk.pick).padStart(2, "0")}`, cx + 14, cy + 28);

    if (logos[i]) {
      drawLogoContain(ctx, logos[i]!, cx + (cardW - 66) / 2, cy + 44, 66, 66);
    }

    const tName = pk.origAbbr !== pk.destAbbr ? `${pk.destNameCn}(${pk.origNameCn})` : pk.destNameCn;
    ctx.textAlign = "center";
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "800 18px -apple-system, 'PingFang SC', sans-serif";
    ctx.fillText(truncateText(ctx, tName, 194), cx + cardW / 2, cy + 136);

    if (pr) {
      ctx.fillStyle = "rgba(226, 232, 240, 0.62)";
      ctx.font = "500 14.5px -apple-system, 'PingFang SC', sans-serif";
      ctx.fillText(truncateText(ctx, pr.name, 194), cx + cardW / 2, cy + 162);
    }
  }
  ctx.textAlign = "left";

  // 5. 第三层 · #05 — #16 去框极简双列字幕条 (y = 524..974)
  ctx.strokeStyle = "rgba(255, 255, 255, 0.07)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, 524);
  ctx.lineTo(W, 524);
  ctx.stroke();

  ctx.fillStyle = "rgba(255, 255, 255, 0.40)";
  ctx.font = "700 12px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textAlign = "left";
  ctx.fillText("LOTTERY ORDER · #05 — #16", 34, 548);

  ctx.textAlign = "right";
  ctx.font = "600 12px -apple-system, 'PingFang SC', sans-serif";
  ctx.fillText("2027 乐透模拟顺位", 716, 548);
  ctx.textAlign = "left";

  const colW = 326;
  const rowH = 66;
  const startY = 568;

  for (let i = 4; i < Math.min(top16.length, 16); i++) {
    const pk = top16[i]!;
    const pr = prospects[i];
    const idx = i - 4;
    const col = idx < 6 ? 0 : 1;
    const row = idx % 6;
    const x = col === 0 ? 34 : 390;
    const rowY = startY + row * rowH;

    // 底部细分割线
    ctx.strokeStyle = "rgba(255, 255, 255, 0.075)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, rowY + rowH - 1);
    ctx.lineTo(x + colW, rowY + rowH - 1);
    ctx.stroke();

    // 顺位号
    ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
    ctx.font = "800 15px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText(String(pk.pick).padStart(2, "0"), x + 4, rowY + 38);

    // 队徽
    if (logos[i]) {
      drawLogoContain(ctx, logos[i]!, x + 36, rowY + 16, 34, 34);
    }

    // 队名与新秀名（无任何红条或升降数字）
    const tName = pk.origAbbr !== pk.destAbbr ? `${pk.destNameCn}(${pk.origNameCn})` : pk.destNameCn;
    ctx.fillStyle = "#F1F5F9";
    ctx.font = "800 17px -apple-system, 'PingFang SC', sans-serif";
    ctx.fillText(truncateText(ctx, tName, 236), x + 84, rowY + 28);

    if (pr) {
      ctx.fillStyle = "rgba(226, 232, 240, 0.56)";
      ctx.font = "500 14.5px -apple-system, 'PingFang SC', sans-serif";
      ctx.fillText(truncateText(ctx, pr.name, 236), x + 84, rowY + 50);
    }
  }

  // 6. 底部极简栏 (y = 990..1120)
  ctx.fillStyle = "rgba(255, 255, 255, 0.025)";
  ctx.fillRect(0, 990, W, H - 990);

  ctx.strokeStyle = "rgba(255, 255, 255, 0.09)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, 990);
  ctx.lineTo(W, 990);
  ctx.stroke();

  ctx.fillStyle = "#FFFFFF";
  ctx.font = "800 20px -apple-system, 'PingFang SC', sans-serif";
  ctx.fillText("扫码参与 2027 选秀乐透模拟", 42, 1046);

  ctx.fillStyle = "rgba(226, 232, 240, 0.55)";
  ctx.font = "500 14.5px -apple-system, 'PingFang SC', sans-serif";
  ctx.fillText("clutchwire.org/schedule · 长按保存高清海报", 42, 1078);

  const { default: qrcode } = await import("qrcode-generator");
  const qr = qrcode(0, "M");
  qr.addData(shareUrl);
  qr.make();
  const count = qr.getModuleCount();
  const size = 88;
  const cell = size / count;
  const qx = W - 42 - size;
  const qy = 1011;

  ctx.fillStyle = "#FFFFFF";
  ctx.beginPath();
  ctx.roundRect(qx - 7, qy - 7, size + 14, size + 14, 12);
  ctx.fill();

  ctx.fillStyle = "#111827";
  for (let r = 0; r < count; r++) {
    for (let col = 0; col < count; col++) {
      if (qr.isDark(r, col)) {
        ctx.fillRect(qx + col * cell, qy + r * cell, cell + 0.15, cell + 0.15);
      }
    }
  }

  return canvas.toDataURL("image/png");
}

function build2027LotteryResult(allPicks: DraftOrderPick[], lotCount: number): DraftOrderPick[] {
  const lotterySlice = allPicks.slice(0, lotCount);
  const byRecord = [...lotterySlice].sort(
    (a, b) => parseWinPctVal(a.winPct, a.record) - parseWinPctVal(b.winPct, b.record),
  );
  const relegatedSeeds = new Set(byRecord.slice(0, 3).map((p) => p.seed));

  const remaining: WeightedPick[] = lotterySlice.map((p, i) => {
    const pos = i + 1;
    let balls = 3;
    if (pos >= 15) balls = 1;
    else if (pos >= 11) balls = 2;
    else if (relegatedSeeds.has(p.seed)) balls = 2;

    const orig = p.origAbbr.toUpperCase();
    const top5Blocked = TOP5_BLOCKED_ORIG.has(orig);
    const no1Blocked = top5Blocked || NO1_BLOCKED_ORIG.has(orig);

    return {
      ...p,
      balls,
      relegated: relegatedSeeds.has(p.seed),
      no1Blocked,
      top5Blocked,
    };
  });

  const slots: WeightedPick[] = new Array(lotCount);

  // #1 状元签：排除禁#1（奇才）和禁前5（爵士）
  const p1 = weightedSelect(remaining.filter((t) => !t.no1Blocked));
  slots[0] = p1;
  remaining.splice(remaining.indexOf(p1), 1);

  // #2 ~ #5：排除禁前5（爵士）
  for (let pos = 1; pos < Math.min(5, lotCount); pos++) {
    const eligible = remaining.filter((t) => !t.top5Blocked);
    const pick = weightedSelect(eligible.length > 0 ? eligible : remaining);
    slots[pos] = pick;
    remaining.splice(remaining.indexOf(pick), 1);
  }

  // #6 ~ #12：确保倒数前 3 降级球队（规则 5）全部落入前 12
  for (let pos = 5; pos < Math.min(12, lotCount); pos++) {
    const relegatedLeft = remaining.filter((t) => t.relegated);
    const slotsLeftInTop12 = 12 - pos;
    const pool = relegatedLeft.length >= slotsLeftInTop12 ? relegatedLeft : remaining;
    const pick = weightedSelect(pool);
    slots[pos] = pick;
    remaining.splice(remaining.indexOf(pick), 1);
  }

  // #13 ~ #16
  for (let pos = 12; pos < lotCount; pos++) {
    const pick = weightedSelect(remaining);
    slots[pos] = pick;
    remaining.splice(remaining.indexOf(pick), 1);
  }

  const newLottery = slots.map((p, idx) => ({ ...p, pick: idx + 1 }));
  return rebuildWithRound2(newLottery, allPicks, lotCount);
}

const TEAM_NEEDS: Record<string, string[]> = {
  SAC: ["SF", "PG"], NO: ["C", "PG"], OKC: ["PF", "SF"], CHA: ["C", "SG"],
  HOU: ["SG", "PG"], MEM: ["SF", "C"], ATL: ["C", "SF"], WSH: ["PG", "SF"],
  IND: ["C", "SF"], LAC: ["PG", "PF"], CHI: ["C", "PF"], GS: ["C", "SF"],
  UTAH: ["PG", "SF"], TOR: ["C", "SG"], ORL: ["PG", "SG"], BKN: ["SF", "C"],
  SA: ["PF", "SF"], BOS: ["C", "PF"], DET: ["PF", "SF"], POR: ["PG", "PF"],
  PHX: ["C", "PG"], PHI: ["PF", "SG"],
};

function logoForAbbr(abbr: string): string {
  const u = abbr.toUpperCase();
  const slug =
    u === "UTAH" || u === "UTA" ? "utah" :
    u === "NOP" || u === "NO" ? "no" :
    u === "SAS" || u === "SA" ? "sa" :
    u === "GSW" || u === "GS" ? "gs" :
    u === "NYK" || u === "NY" ? "ny" :
    u.toLowerCase();
  return `/logos/nba/${slug}.png`;
}

function assignProspectsByNeed(
  picks: DraftOrderPick[],
  baseProspects: MockProspectItem[],
  isSimulated: boolean,
): MockProspectItem[] {
  if (!isSimulated) return baseProspects;
  const pool = [...baseProspects];
  return picks.map((pick, idx) => {
    // 严格对齐 Tankathon：前 4 顺位按核心天赋大榜顺序（如 Tyran Stokes 稳居状元），第 5-30 顺位仅在 2 人窗口内按球队位置需求做 ±1 微调
    if (idx < 4 || idx >= 30 || pool.length < 2) {
      return pool.shift()!;
    }
    const needs = TEAM_NEEDS[pick.destAbbr] ?? [];
    const first = pool[0]!;
    const second = pool[1]!;
    const firstMatch = needs.some((n) => first.position.includes(n));
    const secondMatch = needs.some((n) => second.position.includes(n));
    if (!firstMatch && secondMatch) {
      return pool.splice(1, 1)[0]!;
    }
    return pool.shift()!;
  });
}

export function DraftSimSection() {
  const [data, setData] = useState<DraftSimData | null>(null);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<"order" | "mock">("order");
  const [simPicks, setSimPicks] = useState<DraftOrderPick[] | null>(null);
  const [assignedProspects, setAssignedProspects] = useState<MockProspectItem[]>([]);
  const [isSimulated, setIsSimulated] = useState(false);

  // Reverse lottery draw state (16 -> 2, then #1 auto-revealed)
  const [drawActive, setDrawActive] = useState(false);
  const [isDrawing, setIsDrawing] = useState(false);
  const [currentDrawPick, setCurrentDrawPick] = useState<number | null>(null);
  const [revealedFromPick, setRevealedFromPick] = useState<number>(16);
  const [machineResetKey, setMachineResetKey] = useState<number>(0);

  const { user } = useCurrentUser();
  const [authOpen, setAuthOpen] = useState(false);
  const [saves, setSaves] = useState<DraftSaveItem[]>([]);
  const [savesOpen, setSavesOpen] = useState(false);
  const [savingSim, setSavingSim] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!user) {
      setSaves([]);
      return;
    }
    fetchDraftSaves().then(setSaves).catch(() => {});
  }, [user?.id]);

  const handleSaveCurrentSim = async () => {
    if (!user) {
      setAuthOpen(true);
      return;
    }
    if (!simPicks || !simPicks.length || !data) return;
    setSavingSim(true);
    setSaveNotice(null);
    try {
      const lotCount = Math.min(data.lotteryCount || 16, 16);
      const lot = simPicks.slice(0, lotCount);
      const simSeeds = lot.map((p) => p.seed).join(",");
      const rocketsPicks = lot.filter((p) => p.destAbbr === "HOU").map((p) => `#${p.pick}`);
      const top1 = lot[0];
      const title =
        rocketsPicks.length > 0
          ? `火箭 ${rocketsPicks.join("/")} 顺位 · 状元${top1?.destNameCn ?? ""}`
          : `状元${top1?.destNameCn ?? ""} · 2027 模拟`;
      const summary = lot.slice(0, 4).map((p) => `#${p.pick}${p.destNameCn}`).join(" · ");
      const saved = await createDraftSave({ title, simSeeds, summary });
      setSaves((prev) => [saved, ...prev.filter((x) => x.id !== saved.id)].slice(0, 30));
      setSaveNotice("已保存");
      setTimeout(() => setSaveNotice(null), 2000);
    } catch {
      setSaveNotice("保存失败");
    } finally {
      setSavingSim(false);
    }
  };

  const handleLoadSave = (s: DraftSaveItem) => {
    if (!data) return;
    const lotCount = Math.min(data.lotteryCount || 16, 16);
    const seeds = s.simSeeds.split(",").map((x) => Number.parseInt(x, 10)).filter((n) => Number.isFinite(n));
    const restored = applySimSeeds(data.picks, seeds, lotCount);
    if (!restored) return;
    const resolved = resolveDynamicSwaps(restored);
    setSimPicks(resolved);
    setAssignedProspects(assignProspectsByNeed(resolved, data.prospects, true));
    setIsSimulated(true);
    setDrawActive(false);
    setIsDrawing(false);
    setWinnerPick(resolved[0] ?? null);
    setRevealedFromPick(lotCount);
    setSavesOpen(false);
  };
  const [winnerPick, setWinnerPick] = useState<DraftOrderPick | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [activeProspect, setActiveProspect] = useState<MockProspectItem | null>(null);
  const [activePickInfo, setActivePickInfo] = useState<{ pick: number; teamAbbr: string } | null>(null);
  const [prospectDetail, setProspectDetail] = useState<ProspectDetailData | null>(null);
  const [prospectNews, setProspectNews] = useState<Array<{ id: string; title: string; publishedAt?: string | null; source?: { name?: string } }>>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [sharePosterUrl, setSharePosterUrl] = useState<string>("");
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    let mounted = true;
    fetchDraftSim()
      .then((res) => {
        if (!mounted || !res) return;
        const lotCount = Math.min(res.lotteryCount || 16, 16);
        const normalizedPicks = normalize2027Odds(res.picks, lotCount);
        setData({ ...res, picks: normalizedPicks });

        // 若 URL 带有分享的 ?sim=... 顺位参数，直接还原该次模拟结果
        const sp = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
        const simParam = sp?.get("sim");
        if (simParam) {
          const seeds = simParam.split(",").map((s) => Number.parseInt(s, 10)).filter((n) => Number.isFinite(n));
          const restored = applySimSeeds(normalizedPicks, seeds, lotCount);
          if (restored) {
            setSimPicks(restored);
            setAssignedProspects(assignProspectsByNeed(restored, res.prospects, true));
            setIsSimulated(true);
            setDrawActive(true);
            setCurrentDrawPick(1);
            setRevealedFromPick(1);
            setWinnerPick(restored[0]!);
            return;
          }
        }

        setSimPicks(normalizedPicks);
        setAssignedProspects(res.prospects);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleSimLottery = () => {
    if (!data || data.picks.length < 16) return;
    if (timerRef.current) clearTimeout(timerRef.current);
    setDrawActive(true);
    setIsDrawing(true);
    setIsSimulated(true);
    setWinnerPick(null);
    setCurrentDrawPick(1);
    setRevealedFromPick(0);
    setMachineResetKey((k) => k + 1);
  };

  const handleDrawnChange = (drawnPicks: DraftOrderPick[], isComplete: boolean) => {
    if (!data) return;
    const lotCount = Math.min(data.lotteryCount || 16, 16);
    const drawnOrigs = new Set(drawnPicks.map((p) => p.origAbbr));
    const remainingBase = data.picks.slice(0, lotCount).filter((p) => !drawnOrigs.has(p.origAbbr));
    const round1Lot = [...drawnPicks, ...remainingBase].map((p, idx) => ({ ...p, pick: idx + 1 }));
    const round1Playoff = data.picks.slice(lotCount, 30);
    // 次轮 31-46 按乐透 1-16 倒序排列，但保留 data.picks 次轮原本的真实交易归属（绝不把首轮火箭签复制到次轮）
    const baseRound2ByOrig = new Map<string, DraftOrderPick>();
    for (const p of data.picks.slice(30, 60)) {
      baseRound2ByOrig.set(p.origAbbr.toUpperCase(), p);
    }
    const round2Lot = isComplete
      ? [...drawnPicks].reverse().map((p, idx) => {
          const r2Base = baseRound2ByOrig.get(p.origAbbr.toUpperCase());
          return r2Base
            ? { ...r2Base, pick: 31 + idx }
            : { ...p, pick: 31 + idx, destAbbr: p.origAbbr, destNameCn: p.origNameCn, isRocketsRelated: false, odds1: "次轮", record: "-", winPct: "-" };
        })
      : data.picks.slice(30, 30 + lotCount);
    const round2Playoff = data.picks.slice(30 + lotCount, 60);
    const nextPicks = resolveDynamicSwaps([
      ...round1Lot,
      ...round1Playoff,
      ...round2Lot,
      ...round2Playoff,
    ]);

    setSimPicks(nextPicks);
    setAssignedProspects(assignProspectsByNeed(nextPicks, data.prospects, true));
    setCurrentDrawPick(drawnPicks.length);
    setRevealedFromPick(drawnPicks.length);
    if (isComplete) {
      setWinnerPick(nextPicks[0] ?? null);
      setIsDrawing(false);
    }
  };

  const handleReset = () => {
    if (!data) return;
    if (timerRef.current) clearTimeout(timerRef.current);
    setDrawActive(false);
    setIsDrawing(false);
    setCurrentDrawPick(null);
    setRevealedFromPick(1);
    setWinnerPick(null);
    setSimPicks(data.picks);
    setAssignedProspects(data.prospects);
    setIsSimulated(false);
  };

  const handleOpenProspect = async (p: MockProspectItem, pick: number, teamAbbr: string) => {
    setActiveProspect(p);
    setActivePickInfo({ pick, teamAbbr });
    setProspectDetail(null);
    setProspectNews([]);
    setLoadingDetail(true);
    const [detail, newsRes, videoRes] = await Promise.all([
      fetchProspectDetail(p.slug),
      fetch(`/api/site/pool?category=draft&q=${encodeURIComponent(p.name)}`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch(`/api/site/pool?category=videos&q=${encodeURIComponent(p.name)}`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]);
    setProspectDetail(detail);
    const mergedNews: Array<{ id: string; title: string; publishedAt?: string | null; source?: { name?: string } }> = [];
    const seen = new Set<string>();
    for (const item of [
      ...(videoRes && Array.isArray(videoRes.items) ? videoRes.items : []),
      ...(newsRes && Array.isArray(newsRes.items) ? newsRes.items : []),
    ]) {
      if (!item?.id || seen.has(item.id)) continue;
      seen.add(item.id);
      mergedNews.push(item);
      if (mergedNews.length >= 10) break;
    }
    setProspectNews(mergedNews);
    setLoadingDetail(false);
  };

  const handleOpenShare = async () => {
    if (!simPicks) return;
    setCopiedLink(false);
    setShareOpen(true);
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    const url = await generateSharePosterDataUrl(simPicks, assignedProspects, getShareUrl(), isDark);
    setSharePosterUrl(url);
  };

  const getShareUrl = () => {
    const origin = typeof window !== "undefined" ? window.location.origin : "https://clutchwire.org";
    return `${origin}/schedule?tab=draft`;
  };

  const handleCopyShareLink = async () => {
    const url = getShareUrl();
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      // ignore
    }
  };

  const handleSaveOrShareImage = async () => {
    if (!sharePosterUrl) return;
    try {
      const res = await fetch(sharePosterUrl);
      const blob = await res.blob();
      const file = new File([blob], "clutchwire-2027-draft.png", { type: "image/png" });
      if (typeof navigator !== "undefined" && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: "2027 NBA 选秀乐透模拟结果",
          text: `ClutchWire 2027 选秀模拟结果：${getShareUrl()}`,
        });
        return;
      }
    } catch {
      // fallback to direct download
    }
    const a = document.createElement("a");
    a.href = sharePosterUrl;
    a.download = "clutchwire-2027-draft.png";
    a.click();
  };

  if (loading) {
    return (
      <div className="py-16 text-center text-xs text-ink-3">
        正在加载 2027 选秀顺位与新秀榜单...
      </div>
    );
  }

  if (!data || !simPicks || simPicks.length === 0) {
    return (
      <div className="py-16 text-center text-xs text-ink-4">
        暂未获取到选秀模拟数据，请稍后下拉刷新重试。
      </div>
    );
  }

  const lotCount = data.lotteryCount || 16;

  const currentStageItem = currentDrawPick ? simPicks[currentDrawPick - 1] ?? null : null;

  return (
    <div className="-mx-4 lg:mx-0 bg-transparent lg:bg-surface border-b lg:border border-line-soft lg:border-line lg:rounded-2xl overflow-hidden">
      {/* 顶部控制栏：永远锁定单行，抽签前后位置不跳动 */}
      <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-line-soft">
        <div className="inline-grid grid-cols-2 rounded-lg bg-bg-sunk p-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setView("order")}
            className={`px-3 py-1.5 rounded-md text-[12px] font-semibold transition-all whitespace-nowrap ${
              view === "order" ? "bg-surface text-ink font-bold shadow-xs" : "text-ink-3 hover:text-ink"
            }`}
          >
            抽签顺位
          </button>
          <button
            type="button"
            onClick={() => setView("mock")}
            className={`px-3 py-1.5 rounded-md text-[12px] font-semibold transition-all whitespace-nowrap ${
              view === "mock" ? "bg-surface text-ink font-bold shadow-xs" : "text-ink-3 hover:text-ink"
            }`}
          >
            球员模拟
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleReset}
            className="px-3 py-1.5 rounded-lg border border-line text-xs font-semibold text-ink-2 hover:bg-bg-sunk transition-colors whitespace-nowrap"
          >
            重置
          </button>
          <button
            type="button"
            onClick={handleSimLottery}
            disabled={isDrawing}
            className="px-3.5 py-1.5 rounded-lg border border-black/15 dark:border-white/15 bg-white/75 dark:bg-white/10 backdrop-blur-md shadow-[0_2px_8px_rgba(15,23,42,0.06),inset_0_1px_0_rgba(255,255,255,0.8)] dark:shadow-[0_2px_10px_rgba(0,0,0,0.28),inset_0_1px_0_rgba(255,255,255,0.14)] text-ink text-xs font-bold active:scale-95 disabled:opacity-50 transition-all whitespace-nowrap"
          >
            {isDrawing ? "抽签中..." : "模拟抽签"}
          </button>
        </div>
      </div>

      {/* 1 → 16 全真手动摇奖机（HiDPI 官方队标乒乓球 + 实时 2027 规则校验） */}
      {drawActive && data && data.picks.length >= lotCount && (
        <LotteryBallMachine
          baseLotteryPicks={data.picks.slice(0, lotCount)}
          logoForAbbr={logoForAbbr}
          onDrawnChange={handleDrawnChange}
          resolvedLastDrawn={currentDrawPick && currentDrawPick > 0 && revealedFromPick > 0 ? simPicks[currentDrawPick - 1] ?? null : null}
          onShare={handleOpenShare}
          resetKey={machineResetKey}
        />
      )}

      {/* 状态说明条 + 查看抽签规则 */}
      <div className="flex items-center justify-between px-4 py-2 bg-bg-sunk/60 border-y border-line-soft text-[11.5px] text-ink-3">
        <span>{isSimulated ? "已模拟 1-16 乐透 · 完整 60 顺位" : "2027 实时顺位 · 完整 60 顺位"}</span>
        <button
          type="button"
          onClick={() => setRulesOpen(true)}
          className="font-semibold text-ink-2 hover:text-ink flex items-center gap-0.5"
        >
          查看抽签规则 ›
        </button>
      </div>

      {/* 模块一：抽签顺位（纯队标无中文名，绝不超框） */}
      {view === "order" ? (
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs font-mono">
            <thead>
              <tr className="text-ink-4 border-b border-line-soft text-[11px] font-sans">
                <th className="py-2 pl-2.5 pr-1 text-center w-12">顺位</th>
                <th className="py-2 px-1.5 text-left">球队</th>
                <th className="py-2 px-1.5">战绩</th>
                <th className="py-2 px-1.5">胜率</th>
                <th className="py-2 px-1.5 hidden sm:table-cell">胜差</th>
                <th className="py-2 px-1.5">状元%</th>
                <th className="py-2 pl-1 pr-3">球数</th>
              </tr>
            </thead>
            <tbody>
              {(() => {
                const baseLot = data.picks.slice(0, lotCount);
                const relSeeds = new Set(
                  [...baseLot]
                    .sort((a, b) => parseWinPctVal(a.winPct, a.record) - parseWinPctVal(b.winPct, b.record))
                    .slice(0, 3)
                    .map((p) => p.seed),
                );
                const ballsOf = (seed: number) => (seed <= 10 ? (relSeeds.has(seed) ? 2 : 3) : seed <= 14 ? 2 : 1);

                return simPicks.map((t, idx) => {
                const pick = idx + 1;
                const diff = pick <= lotCount ? t.seed - pick : 0;
                const showEndLottery = pick === lotCount + 1;
                const showRound2 = pick === 31;
                const isPendingLot = isDrawing && pick <= lotCount && pick > revealedFromPick;

                return (
                  <FragmentWithDividers
                    key={`ord-${pick}-${t.origAbbr}-${t.destAbbr}`}
                    dividerLabel={
                      showEndLottery ? "END OF LOTTERY（非乐透区 17-30）" : showRound2 ? "SECOND ROUND（次轮 31-60）" : null
                    }
                    colSpan={7}
                  >
                    {isPendingLot ? (
                      <tr className="border-b border-line-soft opacity-45">
                        <td className="py-2.5 pl-2.5 pr-1 text-center font-extrabold text-ink whitespace-nowrap">
                          {pick}
                        </td>
                        <td colSpan={6} className="py-2.5 px-1.5 text-left font-sans text-[12px] text-ink-3">
                          待摇奖揭晓
                        </td>
                      </tr>
                    ) : (
                    <tr
                      className={`border-b border-line-soft transition-all ${
                        currentDrawPick === pick && isDrawing
                          ? "bg-bg-sunk/80"
                          : t.isRocketsRelated
                          ? "border-l-2 border-l-ink hover:bg-bg-sunk/40"
                          : "hover:bg-bg-sunk/40"
                      }`}
                    >
                      <td className="py-2.5 pl-2.5 pr-1 text-center font-extrabold text-ink whitespace-nowrap">
                        {pick}
                        {isSimulated && diff !== 0 && (
                          <span className={`ml-1 text-[10px] ${diff > 0 ? "text-emerald-500" : "text-[#CE1141]"}`}>
                            {diff > 0 ? `▲${diff}` : `▼${Math.abs(diff)}`}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-1.5 text-left">
                        <div className="flex items-center gap-1.5">
                          <img src={logoForAbbr(t.origAbbr)} alt={t.origNameCn} title={t.origNameCn} className="size-6 object-contain shrink-0" loading="lazy" />
                          {t.origAbbr !== t.destAbbr && (
                            <>
                              <span className="text-ink-4 text-[11px]">→</span>
                              <img src={logoForAbbr(t.destAbbr)} alt={t.destNameCn} title={t.destNameCn} className="size-6 object-contain shrink-0" loading="lazy" />
                            </>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-1.5 text-ink-2 whitespace-nowrap">{t.record}</td>
                      <td className="py-2.5 px-1.5 text-ink-3 whitespace-nowrap">{t.winPct}</td>
                      <td className="py-2.5 px-1.5 hidden sm:table-cell text-ink-3 whitespace-nowrap">{t.gb}</td>
                      <td className="py-2.5 px-1.5 text-ink-3 whitespace-nowrap">{t.odds1}</td>
                      <td className="py-2.5 pl-1 pr-3 text-ink-2 font-bold whitespace-nowrap">
                        {pick <= lotCount ? `${ballsOf(t.seed)}球` : "-"}
                      </td>
                    </tr>
                    )}
                  </FragmentWithDividers>
                );
              });
              })()}
            </tbody>
          </table>
        </div>
      ) : (
        /* 模块二：球员模拟 (60 顺位 + 随球队需求动态调整 + 点击新秀弹窗) */
        <div>
          <div className="px-3.5 py-2 bg-bg-sunk/80 border-b border-line-soft text-[11px] font-bold text-ink-3 flex justify-between">
            <span>ROUND 1（首轮 1-30）</span>
            <span>身高 / 体重</span>
          </div>
          {simPicks.map((t, idx) => {
            const pick = idx + 1;
            const prospect = assignedProspects[idx] ?? data.prospects[idx];
            if (!prospect) return null;
            const diff = pick <= lotCount ? t.seed - pick : 0;
            const isPendingMock = isDrawing && pick > revealedFromPick;

            return (
              <div key={`mk-${pick}-${prospect.slug}`}>
                {pick === 31 && (
                  <div className="px-3.5 py-2 bg-bg-sunk/80 border-b border-line-soft text-[11px] font-bold text-ink-3 flex justify-between">
                    <span>ROUND 2（次轮 31-60）</span>
                    <span>身高 / 体重</span>
                  </div>
                )}
                {isPendingMock ? (
                  <div className="w-full grid grid-cols-[40px_1fr] items-center gap-2 px-3.5 py-3 border-b border-line-soft opacity-45">
                    <span className="text-[14px] font-black font-mono text-ink">{pick}</span>
                    <span className="text-[12px] text-ink-3">待摇奖揭晓</span>
                  </div>
                ) : (
                <button
                  type="button"
                  onClick={() => handleOpenProspect(prospect, pick, t.destAbbr)}
                  className={`w-full text-left grid grid-cols-[40px_42px_1fr_auto] items-center gap-2 px-3.5 py-2.5 border-b border-line-soft transition-colors active:bg-bg-sunk/60 ${
                    t.isRocketsRelated ? "border-l-2 border-l-ink hover:bg-bg-sunk/40" : "hover:bg-bg-sunk/40"
                  }`}
                >
                  <div className="flex items-center gap-1 font-mono">
                    <span className="text-[14px] font-black text-ink">{pick}</span>
                    {isSimulated && pick <= lotCount && (
                      <span className={`text-[10px] font-bold ${diff >= 0 ? "text-emerald-500" : "text-[#CE1141]"}`}>
                        {diff === 0 ? "✓" : diff > 0 ? `▲${diff}` : `▼${Math.abs(diff)}`}
                      </span>
                    )}
                  </div>
                  <div className="relative w-9 h-7 flex items-center">
                    <img src={logoForAbbr(t.destAbbr)} alt="" className="size-7 object-contain" loading="lazy" />
                    {t.origAbbr !== t.destAbbr && (
                      <img
                        src={logoForAbbr(t.origAbbr)}
                        alt=""
                        className="size-3.5 object-contain absolute right-0 bottom-0 bg-surface rounded-full p-[1px] shadow-xs"
                        loading="lazy"
                      />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-bold text-ink truncate">{prospect.name}</div>
                    <div className="text-[11px] text-ink-3 truncate">
                      {prospect.position} · {prospect.school}
                    </div>
                  </div>
                  <div className="text-right text-[11px] font-mono text-ink-3 leading-tight whitespace-nowrap">
                    <div>{prospect.height}</div>
                    <div>{prospect.weight}</div>
                  </div>
                </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* 模拟新秀详情弹窗 */}
      {activeProspect && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs sm:p-6"
          onClick={() => setActiveProspect(null)}
        >
          <div
            className="bg-surface border-t sm:border border-line rounded-t-[22px] sm:rounded-2xl max-w-lg w-full max-h-[86vh] flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sm:hidden w-9 h-1 rounded-full bg-line-strong mx-auto mt-2.5 mb-1 shrink-0" />
            <div className="px-5 py-3.5 border-b border-line-soft flex items-start justify-between gap-3 shrink-0 bg-surface">
              <div>
                <h3 className="text-xl font-black text-ink">{activeProspect.name}</h3>
                <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                  <span className="px-2 py-0.5 rounded bg-bg-sunk text-ink-2 text-[11.5px] font-bold">
                    {activeProspect.position}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-blue-700 text-white text-[11.5px] font-bold">
                    {activeProspect.school}
                  </span>
                </div>
                <p className="text-xs text-ink-3 mt-2">
                  身高 {activeProspect.height} · 体重 {activeProspect.weight}
                  {activeProspect.age ? ` · ${activeProspect.age}` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveProspect(null)}
                className="size-8 rounded-full bg-bg-sunk text-ink-2 flex items-center justify-center text-xs shrink-0"
              >
                ✕
              </button>
            </div>
            <div className="overflow-y-auto flex-1 pb-6">

              {activePickInfo && (
                <div className="grid grid-cols-2 gap-3 px-5 py-3 border-b border-line-soft">
                  <div className="border border-line rounded-xl overflow-hidden text-center">
                    <div className="bg-blue-900 text-white text-[10.5px] font-bold py-1">BIG BOARD 综合榜</div>
                    <div className="py-2 text-xs font-extrabold text-ink font-mono">
                      OVR #{activeProspect.rank} · {activeProspect.position}
                    </div>
                  </div>
                  <div className="border border-line rounded-xl overflow-hidden text-center">
                    <div className="bg-blue-900 text-white text-[10.5px] font-bold py-1">MOCK DRAFT 模拟</div>
                    <div className="py-2 text-xs font-extrabold text-ink font-mono flex items-center justify-center gap-1.5">
                      <img src={logoForAbbr(activePickInfo.teamAbbr)} alt="" className="size-4 object-contain" />
                      RD {activePickInfo.pick <= 30 ? 1 : 2} · PICK {activePickInfo.pick}
                    </div>
                  </div>
                </div>
              )}

              {loadingDetail ? (
                <div className="py-8 text-center text-xs text-ink-3">正在加载球员详细数据...</div>
              ) : (
                <>
                  <div className="bg-blue-900 text-white text-[11px] font-bold px-5 py-1.5">
                    场均数据 PER GAME AVERAGES
                  </div>
                  <div className="grid grid-cols-5 gap-y-3 px-3 py-3.5 text-center font-mono border-b border-line-soft">
                    {[
                      { k: "G", v: prospectDetail?.perGame["G"] ?? "-" },
                      { k: "MP", v: prospectDetail?.perGame["MP"] ?? "-" },
                      { k: "FG%", v: prospectDetail?.perGame["FG%"] ?? "-" },
                      { k: "3P%", v: prospectDetail?.perGame["3P%"] ?? "-" },
                      { k: "FT%", v: prospectDetail?.perGame["FT%"] ?? "-" },
                      { k: "REB", v: prospectDetail?.perGame["REB"] ?? activeProspect.reb },
                      { k: "AST", v: prospectDetail?.perGame["AST"] ?? activeProspect.ast },
                      { k: "BLK", v: prospectDetail?.perGame["BLK"] ?? activeProspect.blk },
                      { k: "STL", v: prospectDetail?.perGame["STL"] ?? activeProspect.stl },
                      { k: "PTS", v: prospectDetail?.perGame["PTS"] ?? activeProspect.pts, hi: true },
                    ].map((s) => (
                      <div key={s.k}>
                        <div className={`text-[14px] font-extrabold ${s.hi ? "text-[#CE1141]" : "text-ink"}`}>{s.v}</div>
                        <div className="text-[10px] text-ink-4 mt-0.5">{s.k}</div>
                      </div>
                    ))}
                  </div>

                  {prospectDetail && Object.keys(prospectDetail.advanced).length > 0 && (
                    <>
                      <div className="bg-blue-900 text-white text-[11px] font-bold px-5 py-1.5">
                        进阶效率 ADVANCED STATS
                      </div>
                      <div className="grid grid-cols-4 gap-y-3 px-3 py-3.5 text-center font-mono">
                        {["TS%", "EFG%", "3PAR", "FTAR", "PER", "ORTG", "DRTG", "BPM"]
                          .filter((k) => prospectDetail.advanced[k])
                          .map((k) => (
                            <div key={k}>
                              <div className="text-[13.5px] font-extrabold text-ink">{prospectDetail.advanced[k]}</div>
                              <div className="text-[10px] text-ink-4 mt-0.5">{k}</div>
                            </div>
                          ))}
                      </div>
                    </>
                  )}

                  {prospectNews.length > 0 && (
                    <div className="border-t border-line-soft px-5 py-3.5">
                      <div className="text-[11.5px] font-bold text-ink-3 mb-2">近期 NCAA / 选秀情报</div>
                      <div className="divide-y divide-line-soft">
                        {prospectNews.map((item) => (
                          <a
                            key={item.id}
                            href={`/items/${item.id}`}
                            className="block py-2 hover:opacity-80 transition-opacity"
                          >
                            <div className="text-[13px] font-bold text-ink leading-snug">{item.title}</div>
                            <div className="text-[11px] text-ink-4 mt-0.5">
                              {item.source?.name || "选秀情报"}
                              {item.publishedAt ? ` · ${item.publishedAt.slice(5, 10)}` : ""}
                            </div>
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 抽签规则弹窗 */}
      {rulesOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs sm:p-6"
          onClick={() => setRulesOpen(false)}
        >
          <div
            className="bg-surface border-t sm:border border-line rounded-t-[22px] sm:rounded-2xl max-w-lg w-full max-h-[84vh] flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sm:hidden w-9 h-1 rounded-full bg-line-strong mx-auto mt-2.5 mb-1 shrink-0" />
            <div className="px-5 py-3.5 border-b border-line-soft flex items-center justify-between">
              <h3 className="text-[16px] font-black text-ink">确定 NBA 选秀顺序</h3>
              <button
                type="button"
                onClick={() => setRulesOpen(false)}
                className="size-8 rounded-full bg-bg-sunk text-ink-2 flex items-center justify-center text-xs"
              >
                ✕
              </button>
            </div>
            <div className="overflow-y-auto px-5 py-3 divide-y divide-line-soft">
              {LOTTERY_RULES_CN.map((rule, idx) => (
                <div key={idx} className="flex items-start gap-3 py-2.5 text-[12.5px] leading-relaxed text-ink-2">
                  <span className="size-5 rounded-md bg-bg-sunk text-ink font-extrabold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                    {idx + 1}
                  </span>
                  <span>{rule}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 分享模拟结果弹窗（高清海报 + 专属分享链接） */}
      {shareOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs sm:p-6"
          onClick={() => setShareOpen(false)}
        >
          <div
            className="bg-surface border-t sm:border border-line rounded-t-[22px] sm:rounded-2xl max-w-md w-full max-h-[88vh] flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sm:hidden w-9 h-1 rounded-full bg-line-strong mx-auto mt-2.5 mb-1 shrink-0" />
            <div className="px-5 py-3 border-b border-line-soft flex items-center justify-between">
              <h3 className="text-[15.5px] font-black text-ink">分享 2027 选秀模拟结果</h3>
              <button
                type="button"
                onClick={() => setShareOpen(false)}
                className="size-8 rounded-full bg-bg-sunk text-ink-2 flex items-center justify-center text-xs"
              >
                ✕
              </button>
            </div>
            <div className="overflow-y-auto p-4 space-y-3">
              {sharePosterUrl ? (
                <img
                  src={sharePosterUrl}
                  alt="2027 选秀模拟海报"
                  className="w-full rounded-xl border border-line object-contain"
                />
              ) : (
                <div className="py-12 text-center text-xs text-ink-3">正在生成分享海报...</div>
              )}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={handleSaveOrShareImage}
                  className="py-2.5 rounded-xl bg-ink text-bg text-xs font-bold hover:opacity-90 transition-opacity"
                >
                  保存 / 分享图片
                </button>
                <button
                  type="button"
                  onClick={handleCopyShareLink}
                  className="py-2.5 rounded-xl border border-line bg-bg-sunk text-ink text-xs font-bold hover:bg-bg-sunk/80 transition-colors"
                >
                  {copiedLink ? "✓ 已复制链接" : "复制结果链接"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* 2027 选秀评论区 */}
      <div className="px-4 pb-6">
        <CommentSection targetType="draft_sim" targetId="2027" title="评论区" />
      </div>

      <AuthModal open={authOpen} onClose={() => setAuthOpen(false)} />
    </div>
  );
}

function FragmentWithDividers({
  dividerLabel,
  colSpan,
  children,
}: {
  dividerLabel: string | null;
  colSpan: number;
  children: React.ReactNode;
}) {
  return (
    <>
      {dividerLabel && (
        <tr>
          <td colSpan={colSpan} className="bg-bg-sunk/80 py-1.5 text-center text-[10.5px] font-extrabold text-ink-3 tracking-wider border-b border-line-soft font-sans">
            {dividerLabel}
          </td>
        </tr>
      )}
      {children}
    </>
  );
}
