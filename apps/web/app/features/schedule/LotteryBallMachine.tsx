import { useEffect, useRef, useState } from "react";
import type { DraftOrderPick } from "./rocketsApi";

const NO1_BLOCKED_ORIG = new Set(["WAS", "WSH"]);
const TOP5_BLOCKED_ORIG = new Set(["UTA", "UTAH"]);

function parseWinPct(winPct: string, record: string): number {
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

interface PoolTeam {
  pick: DraftOrderPick;
  balls: number;
  relegated: boolean;
  no1Blocked: boolean;
  top5Blocked: boolean;
}

interface Ball {
  origAbbr: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
}

function weightedPick(pool: PoolTeam[]): PoolTeam {
  const total = pool.reduce((s, t) => s + t.balls, 0);
  let r = Math.random() * total;
  for (const t of pool) {
    r -= t.balls;
    if (r <= 0) return t;
  }
  return pool[pool.length - 1]!;
}

function checkRuleViolation(team: PoolTeam, rank: number, pool: PoolTeam[]): string | null {
  if (rank === 1 && team.no1Blocked) {
    return `${team.pick.origNameCn}（${team.pick.origAbbr}）为 2026 状元，2027 禁拿状元，已放回重抽`;
  }
  if (rank <= 5 && team.top5Blocked) {
    return `${team.pick.origNameCn}（${team.pick.origAbbr}）连续两年进前 5，第 ${rank} 顺位禁选，已放回重抽`;
  }
  if (rank <= 12) {
    const slotsLeft = 12 - rank + 1;
    const relLeft = pool.filter((x) => x.relegated).length;
    if (relLeft >= slotsLeft && !team.relegated) {
      return `触发降级球队保底前 12 保护，${team.pick.origNameCn}球已放回重抽`;
    }
  }
  return null;
}

export interface LotteryBallMachineProps {
  /** Base 16 lottery teams from real-time API */
  baseLotteryPicks: DraftOrderPick[];
  /** Team logo resolver */
  logoForAbbr: (abbr: string) => string;
  /** Called whenever a valid pick is drawn (drawnList grows 1..16) */
  onDrawnChange: (drawnPicks: DraftOrderPick[], isComplete: boolean) => void;
  /** Optional dynamically-resolved last drawn pick (after multi-team swaps) */
  resolvedLastDrawn?: DraftOrderPick | null;
  /** Open share poster modal */
  onShare: () => void;
  /** Reset key to reinitialize machine */
  resetKey: number;
}

export function LotteryBallMachine({
  baseLotteryPicks,
  logoForAbbr,
  onDrawnChange,
  resolvedLastDrawn,
  onShare,
  resetKey,
}: LotteryBallMachineProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgCacheRef = useRef<Record<string, HTMLImageElement>>({});
  const ballsRef = useRef<Ball[]>([]);
  const spinningRef = useRef(false);
  const autoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [pool, setPool] = useState<PoolTeam[]>([]);
  const [drawn, setDrawn] = useState<DraftOrderPick[]>([]);
  const [spinning, setSpinning] = useState(false);
  const [lastDrawn, setLastDrawn] = useState<DraftOrderPick | null>(null);
  const [forcedNote, setForcedNote] = useState<string | null>(null);
  const [rejectInfo, setRejectInfo] = useState<{ team: DraftOrderPick; msg: string } | null>(null);

  const lotCount = baseLotteryPicks.length;
  const currentRank = drawn.length + 1;
  const isDone = drawn.length >= lotCount && lotCount > 0;

  // Build initial 37-ball pool from real API data
  useEffect(() => {
    if (autoTimerRef.current) {
      clearTimeout(autoTimerRef.current);
      autoTimerRef.current = null;
    }
    spinningRef.current = false;
    setSpinning(false);
    setDrawn([]);
    setLastDrawn(null);
    setRejectInfo(null);

    if (!baseLotteryPicks.length) {
      setPool([]);
      ballsRef.current = [];
      return;
    }

    const byRecord = [...baseLotteryPicks].sort(
      (a, b) => parseWinPct(a.winPct, a.record) - parseWinPct(b.winPct, b.record),
    );
    const relegatedSeeds = new Set(byRecord.slice(0, 3).map((p) => p.seed));

    const initialPool: PoolTeam[] = baseLotteryPicks.map((p) => {
      const relegated = relegatedSeeds.has(p.seed);
      const balls = p.seed <= 10 ? (relegated ? 2 : 3) : p.seed <= 14 ? 2 : 1;
      const orig = p.origAbbr.toUpperCase();
      return {
        pick: p,
        balls,
        relegated,
        no1Blocked: NO1_BLOCKED_ORIG.has(orig),
        top5Blocked: TOP5_BLOCKED_ORIG.has(orig),
      };
    });
    setPool(initialPool);

    // Preload real NBA team logos for HiDPI Canvas
    for (const item of initialPool) {
      const abbr = item.pick.origAbbr;
      if (!imgCacheRef.current[abbr]) {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.src = logoForAbbr(abbr);
        imgCacheRef.current[abbr] = img;
      }
    }

    // Initialize 37 balls inside 162px chamber
    const R = 81;
    const BALL_R = 12.5;
    const initBalls: Ball[] = [];
    for (const item of initialPool) {
      for (let i = 0; i < item.balls; i++) {
        const a = Math.random() * Math.PI * 2;
        const d = Math.random() * (R - BALL_R - 10);
        initBalls.push({
          origAbbr: item.pick.origAbbr,
          x: R + Math.cos(a) * d,
          y: R + Math.sin(a) * d,
          vx: (Math.random() - 0.5) * 2.6,
          vy: (Math.random() - 0.5) * 2.6,
        });
      }
    }
    ballsRef.current = initBalls;

    return () => {
      if (autoTimerRef.current) clearTimeout(autoTimerRef.current);
    };
  }, [resetKey, lotCount]);

  // HiDPI 2x/3x Physics animation loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const CSS_SIZE = 162;
    const DPR = Math.max(window.devicePixelRatio || 1, 2);
    canvas.width = CSS_SIZE * DPR;
    canvas.height = CSS_SIZE * DPR;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    const R = CSS_SIZE / 2;
    const BALL_R = 12.5;
    let rafId = 0;

    const tick = () => {
      ctx.clearRect(0, 0, CSS_SIZE, CSS_SIZE);
      const isSpin = spinningRef.current;
      const spdMul = isSpin ? 1.9 : 0.28;

      for (const b of ballsRef.current) {
        b.vy += isSpin ? 0.14 : 0.06;
        if (isSpin && b.y > R + 22 && Math.abs(b.x - R) < 38) {
          b.vy -= 0.72 + Math.random() * 0.4;
          b.vx += (Math.random() - 0.5) * 0.85;
        }
        b.x += b.vx * spdMul;
        b.y += b.vy * spdMul;

        const dx = b.x - R;
        const dy = b.y - R;
        const dist = Math.hypot(dx, dy);
        const maxD = R - BALL_R - 3;
        if (dist > maxD) {
          const nx = dx / dist;
          const ny = dy / dist;
          b.x = R + nx * maxD;
          b.y = R + ny * maxD;
          const dot = b.vx * nx + b.vy * ny;
          b.vx = (b.vx - 2 * dot * nx) * 0.86;
          b.vy = (b.vy - 2 * dot * ny) * 0.86;
        }

        const s = Math.hypot(b.vx, b.vy);
        if (s > 6) {
          b.vx = (b.vx / s) * 6;
          b.vy = (b.vy / s) * 6;
        }

        const g = ctx.createRadialGradient(b.x - 3, b.y - 3, 1, b.x, b.y, BALL_R);
        g.addColorStop(0, "#ffffff");
        g.addColorStop(0.75, "#f8fafc");
        g.addColorStop(1, "#cbd5e1");
        ctx.beginPath();
        ctx.arc(b.x, b.y, BALL_R, 0, Math.PI * 2);
        ctx.fillStyle = g;
        ctx.fill();
        ctx.strokeStyle = "#cbd5e1";
        ctx.lineWidth = 0.8;
        ctx.stroke();

        const im = imgCacheRef.current[b.origAbbr];
        if (im && im.complete && im.naturalWidth > 0) {
          ctx.drawImage(im, b.x - 8.5, b.y - 8.5, 17, 17);
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const poolRef = useRef(pool);
  poolRef.current = pool;
  const drawnRef = useRef(drawn);
  drawnRef.current = drawn;

  const stopAndDrawOne = () => {
    const curPool = poolRef.current;
    const curDrawn = drawnRef.current;
    const rank = curDrawn.length + 1;
    if (rank > lotCount || curPool.length === 0) return true;

    spinningRef.current = false;
    setSpinning(false);

    // 仅当第 12 顺位且正好剩 1 支降级队未抽到时直接取出并说明原因；第 10/11 顺位仍走真实摇奖放回重抽
    const relegatedPool = curPool.filter((x) => x.relegated);
    const isDirectPick12 = rank === 12 && relegatedPool.length === 1;
    const chosen = isDirectPick12 ? relegatedPool[0]! : weightedPick(curPool);
    const violation = isDirectPick12 ? null : checkRuleViolation(chosen, rank, curPool);
    if (violation) {
      setRejectInfo({ team: chosen.pick, msg: violation });
      setForcedNote(null);
      setLastDrawn(null);
      return false;
    }

    setRejectInfo(null);
    setForcedNote(
      isDirectPick12
        ? `降级球队保底前 12 顺位：第 12 顺位为前 12 最后席位，直接锁定未中签的降级球队 ${chosen.pick.origNameCn}`
        : null,
    );
    const nextPool = curPool.filter((x) => x.pick.origAbbr !== chosen.pick.origAbbr);
    const nextDrawn = [...curDrawn, { ...chosen.pick, pick: rank }];
    ballsRef.current = ballsRef.current.filter((b) => b.origAbbr !== chosen.pick.origAbbr);

    poolRef.current = nextPool;
    drawnRef.current = nextDrawn;
    setPool(nextPool);
    setDrawn(nextDrawn);
    setLastDrawn(chosen.pick);

    const complete = nextDrawn.length >= lotCount;
    onDrawnChange(nextDrawn, complete);
    return true;
  };

  const handleMainClick = () => {
    if (autoTimerRef.current) {
      clearTimeout(autoTimerRef.current);
      autoTimerRef.current = null;
    }
    if (isDone) return;
    if (!spinning) {
      spinningRef.current = true;
      setSpinning(true);
      setRejectInfo(null);
    } else {
      stopAndDrawOne();
    }
  };

  const handleAutoFinish = () => {
    if (autoTimerRef.current) clearTimeout(autoTimerRef.current);
    const step = () => {
      if (drawnRef.current.length >= lotCount) return;
      spinningRef.current = true;
      setSpinning(true);
      autoTimerRef.current = setTimeout(() => {
        stopAndDrawOne();
        if (drawnRef.current.length < lotCount) {
          autoTimerRef.current = setTimeout(step, 240);
        }
      }, 220);
    };
    step();
  };

  const displayDrawn = resolvedLastDrawn ?? lastDrawn;
  const ballsLeft = pool.reduce((s, t) => s + t.balls, 0);
  const tubeTeam = rejectInfo?.team ?? displayDrawn;

  return (
    <div className="m-3.5 rounded-2xl bg-surface border border-line p-3.5">
      {/* 顶部状态栏 */}
      <div className="flex items-center justify-between pb-2.5 mb-3 border-b border-line-soft">
        <div className="flex items-center gap-2 text-[12.5px] font-bold text-ink">
          <span
            className={`size-2 rounded-full ${
              spinning ? "bg-accent animate-pulse" : isDone ? "bg-emerald-500" : "bg-ink-4"
            }`}
          />
          <span>
            {isDone
              ? "乐透抽签完成 · 完整 60 顺位已生成"
              : spinning
                ? `第 ${currentRank} 顺位摇奖中，点击停止出球`
                : `第 ${currentRank} 顺位${currentRank === 1 ? "（状元签）" : ""}待抽取`}
          </span>
        </div>
        <div className="text-[11.5px] text-ink-3 font-mono">
          舱内 <strong className="text-ink">{ballsLeft}</strong> 球 ·{" "}
          <strong className="text-ink">{pool.length}</strong> 队
        </div>
      </div>

      {/* 左右紧凑布局：左侧玻璃球舱 + 右侧结果与控制 */}
      <div className="flex items-center gap-3.5">
        <div className="flex flex-col items-center shrink-0">
          <div className="w-11 h-9 border-x border-slate-300 dark:border-slate-600 bg-bg-sunk/60 flex items-center justify-center z-10">
            {tubeTeam && !spinning && (
              <div
                className={`size-8 rounded-full bg-white border border-slate-300 shadow-xs flex items-center justify-center ${
                  rejectInfo ? "ring-2 ring-amber-500" : ""
                }`}
              >
                <img
                  src={logoForAbbr(tubeTeam.origAbbr)}
                  alt={tubeTeam.origAbbr}
                  className="size-5.5 object-contain"
                />
              </div>
            )}
          </div>
          <div className="size-[162px] rounded-full border-2 border-slate-300 dark:border-slate-600 bg-[radial-gradient(circle_at_35%_28%,#ffffff_0%,#f8fafc_68%,#e2e8f0_100%)] dark:bg-[radial-gradient(circle_at_35%_28%,#1e293b_0%,#0f172a_75%,#020617_100%)] shadow-[inset_0_2px_10px_rgba(15,23,42,0.06)] overflow-hidden">
            <canvas ref={canvasRef} className="block size-[162px]" />
          </div>
          <div className="w-24 h-2.5 -mt-1 rounded-b-lg bg-slate-200 dark:bg-slate-700 border border-slate-300 dark:border-slate-600" />
        </div>

        <div className="flex-1 min-w-0 flex flex-col gap-2.5">
          <div
            className={`rounded-xl p-2.5 border min-h-[78px] flex flex-col justify-center ${
              rejectInfo
                ? "bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-700"
                : lastDrawn?.isRocketsRelated
                  ? "bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800"
                  : "bg-bg-sunk/70 border-line"
            }`}
          >
            {rejectInfo ? (
              <>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[16px] font-black text-amber-600">重抽</span>
                  <img
                    src={logoForAbbr(rejectInfo.team.origAbbr)}
                    alt=""
                    className="size-6 object-contain"
                  />
                </div>
                <div className="text-[11.5px] text-ink-2 mt-1 leading-snug">{rejectInfo.msg}</div>
              </>
            ) : displayDrawn ? (
              <>
                <div className="flex items-center gap-2">
                  <span
                    className={`font-mono text-[19px] font-black ${
                      drawn.length <= 4 ? "text-accent" : "text-ink"
                    }`}
                  >
                    #{String(drawn.length).padStart(2, "0")}
                  </span>
                  <div className="inline-flex items-center gap-1.5">
                    <img
                      src={logoForAbbr(displayDrawn.origAbbr)}
                      alt=""
                      className="size-6 object-contain"
                    />
                    {displayDrawn.origAbbr !== displayDrawn.destAbbr && (
                      <>
                        <span className="text-ink-4 text-xs font-bold">→</span>
                        <img
                          src={logoForAbbr(displayDrawn.destAbbr)}
                          alt=""
                          className="size-6 object-contain"
                        />
                      </>
                    )}
                  </div>
                </div>
                <div className="text-[11.5px] text-ink-2 mt-1 leading-snug">
                  {forcedNote
                    ? forcedNote
                    : displayDrawn.origAbbr !== displayDrawn.destAbbr
                      ? `抽出 ${displayDrawn.origNameCn}球 → 归属 ${displayDrawn.destNameCn} · 战绩 ${displayDrawn.record}`
                      : `抽出 ${displayDrawn.origNameCn}球 · 战绩 ${displayDrawn.record} · 状元 ${displayDrawn.odds1}`}
                </div>
              </>
            ) : (
              <>
                <div className="font-mono text-[18px] font-black text-ink">#01</div>
                <div className="text-[11.5px] text-ink-3 mt-1 leading-snug">
                  点击「开始摇奖」启动第 1 顺位抽球，舱内为实时 16 支原乐透球队乒乓球。
                </div>
              </>
            )}
          </div>

          <div className="flex flex-col gap-1.5 w-full">
            {isDone ? (
              <button
                type="button"
                onClick={onShare}
                className="w-full h-9 rounded-lg border border-black/15 dark:border-white/15 bg-white/80 dark:bg-white/10 backdrop-blur-md shadow-[0_2px_8px_rgba(15,23,42,0.06),inset_0_1px_0_rgba(255,255,255,0.85)] dark:shadow-[0_2px_10px_rgba(0,0,0,0.28),inset_0_1px_0_rgba(255,255,255,0.14)] text-ink text-[12.5px] font-bold hover:bg-bg-sunk/60 active:scale-[0.98] transition-all"
              >
                分享
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleMainClick}
                  className={`w-full h-9 rounded-lg px-2.5 text-[12.5px] font-bold transition-all active:scale-95 whitespace-nowrap ${
                    spinning
                      ? "bg-accent text-white"
                      : "bg-ink text-surface"
                  }`}
                >
                  {spinning
                    ? `停止出球（#${currentRank}）`
                    : `开始摇奖（#${currentRank}）`}
                </button>
                <button
                  type="button"
                  onClick={handleAutoFinish}
                  className="w-full h-8 rounded-lg px-2.5 text-[12px] font-semibold border border-line bg-surface text-ink-2 hover:bg-bg-sunk transition-colors whitespace-nowrap"
                >
                  自动抽完
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
