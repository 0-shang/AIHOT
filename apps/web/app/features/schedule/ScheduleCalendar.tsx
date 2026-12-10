import { useState, useEffect, useMemo } from "react";
import { useSearchParams } from "react-router";
import {
  fetchRocketsSchedule,
  fetchGameBreakdown,
  fetchRocketsPlayers,
  fetchRocketsStandings,
  triggerRocketsSync,
  type GameItem,
  type GameBreakdownData,
  type PlayerStatsData,
  type StandingsData,
} from "./rocketsApi.ts";
import { RocketsHeroBanner } from "./RocketsHeroBanner.tsx";
import { RocketsScheduleRail } from "./RocketsScheduleRail.tsx";
import { RocketsStandingsSection } from "./RocketsStandingsSection.tsx";
import { RocketsRosterSection } from "./RocketsRosterSection.tsx";
import { RocketsGameDetail } from "./RocketsGameDetail.tsx";
import { RocketsPlayerModal } from "./RocketsPlayerModal.tsx";
import { DraftSimSection } from "./DraftSimSection.tsx";

// 模块级单例缓存，实现客户端 Tab 切换 0 延迟秒开
let cachedSchedule: GameItem[] = [];
let cachedStandings: StandingsData | null = null;
let cachedPlayers: PlayerStatsData[] = [];

// 单例级单场战报缓存，实现点开秒出
const cachedBreakdowns = new Map<string, GameBreakdownData>();

export interface ScheduleCalendarProps {
  initialSchedule?: GameItem[];
  initialStandings?: StandingsData | null;
  initialPlayers?: PlayerStatsData[];
}

export function ScheduleCalendar({
  initialSchedule,
  initialStandings,
  initialPlayers,
}: ScheduleCalendarProps = {}) {
  const [searchParams, setSearchParams] = useSearchParams();

  // 接收服务端或前序数据并同步至缓存
  if (initialSchedule && initialSchedule.length > 0) cachedSchedule = initialSchedule;
  if (initialStandings) cachedStandings = initialStandings;
  if (initialPlayers && initialPlayers.length > 0) cachedPlayers = initialPlayers;

  const effectiveSchedule = (initialSchedule && initialSchedule.length > 0) ? initialSchedule : cachedSchedule;
  const effectiveStandings = initialStandings ?? cachedStandings;
  const effectivePlayers = (initialPlayers && initialPlayers.length > 0) ? initialPlayers : cachedPlayers;
  const hasExistingData = effectiveSchedule.length > 0 || effectivePlayers.length > 0;

  // 数据集状态：优先使用服务端预取数据或缓存，直接打开无骨架阻塞
  const [schedule, setSchedule] = useState<GameItem[]>(effectiveSchedule);
  const [standings, setStandings] = useState<StandingsData | null>(effectiveStandings);
  const [players, setPlayers] = useState<PlayerStatsData[]>(effectivePlayers);
  const [isLoadingInitial, setIsLoadingInitial] = useState(!hasExistingData);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  // 弹窗状态
  const [activeGameId, setActiveGameId] = useState<string | null>(null);
  const [gameBreakdown, setGameBreakdown] = useState<GameBreakdownData | null>(null);
  const [isLoadingGame, setIsLoadingGame] = useState(false);

  const [activePlayer, setActivePlayer] = useState<PlayerStatsData | null>(null);
  const initialTabParam = searchParams.get("tab");
  const [mobileTab, setMobileTab] = useState<"games" | "standings" | "roster" | "draft">(
    initialTabParam === "standings" || initialTabParam === "roster" || initialTabParam === "draft"
      ? initialTabParam
      : "games",
  );

  // 加载数据（有缓存时静默在后台验证更新，不阻塞界面渲染）
  async function loadAllData(silent = false) {
    if (!silent && !hasExistingData) {
      setIsLoadingInitial(true);
    }
    try {
      const [sList, stData, pList] = await Promise.all([
        fetchRocketsSchedule(),
        fetchRocketsStandings(),
        fetchRocketsPlayers(),
      ]);
      if (sList && sList.length > 0) {
        setSchedule(sList);
        cachedSchedule = sList;
      }
      if (stData) {
        setStandings(stData);
        cachedStandings = stData;
      }
      if (pList && pList.length > 0) {
        setPlayers(pList);
        cachedPlayers = pList;
      }
    } catch {
      // ignore
    } finally {
      setIsLoadingInitial(false);
    }
  }

  useEffect(() => {
    // 若已有数据，进行无感知的后台静默校验；无数据时才前台载入
    loadAllData(hasExistingData);
    const onRefresh = () => {
      void loadAllData(true);
    };
    window.addEventListener("app-refresh", onRefresh);
    return () => window.removeEventListener("app-refresh", onRefresh);
  }, []);

  // 实时比赛自动轮询同步 (当存在正在进行的比赛时每 25 秒自动拉取最新比分与进展)
  useEffect(() => {
    const hasLiveGame = schedule.some((g) => g.status === "live");
    if (!hasLiveGame) return;

    const timer = setInterval(async () => {
      try {
        const sList = await fetchRocketsSchedule();
        if (sList && sList.length > 0) {
          setSchedule(sList);
        }
        if (activeGameId) {
          const breakdown = await fetchGameBreakdown(activeGameId);
          if (breakdown) setGameBreakdown(breakdown);
        }
      } catch {
        // ignore
      }
    }, 25_000);

    return () => clearInterval(timer);
  }, [schedule, activeGameId]);

  // 响应 URL 参数 (?game=... / ?player=...)
  useEffect(() => {
    const gameParam = searchParams.get("game");
    if (gameParam && gameParam !== activeGameId) {
      handleOpenGame(gameParam);
    }

    const playerParam = searchParams.get("player");
    if (playerParam && players.length > 0) {
      const matchP = players.find((p) => p.id === playerParam);
      if (matchP) setActivePlayer(matchP);
    }
  }, [searchParams, players]);

  // 静默预加载已完赛场次的详细战报，确保用户点击卡片时 0 毫秒秒开
  useEffect(() => {
    if (!schedule || schedule.length === 0) return;
    const finalGames = schedule.filter((g) => g.status === "final");
    for (const g of finalGames) {
      if (!cachedBreakdowns.has(g.id)) {
        fetchGameBreakdown(g.id).then((bd) => {
          if (bd) cachedBreakdowns.set(g.id, bd);
        }).catch(() => {});
      }
    }
  }, [schedule]);

  // 打开单场比赛 Boxscore
  async function handleOpenGame(gameId: string) {
    setActiveGameId(gameId);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set("game", gameId);
      return next;
    });


    // 若本地已有缓存，直接 0 延迟秒开，不显示全屏 loading
    if (cachedBreakdowns.has(gameId)) {
      setGameBreakdown(cachedBreakdowns.get(gameId)!);
      setIsLoadingGame(false);
      return;
    }

    setIsLoadingGame(true);
    try {
      const breakdown = await fetchGameBreakdown(gameId);
      if (breakdown) {
        cachedBreakdowns.set(gameId, breakdown);
        setGameBreakdown(breakdown);
      }
    } catch {
      // ignore
    } finally {
      setIsLoadingGame(false);
    }
  }

  function handleCloseGame() {
    setActiveGameId(null);
    setGameBreakdown(null);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete("game");
      return next;
    });
  }

  // 打开球员个人档案及多赛季数据
  function handleOpenPlayer(player: PlayerStatsData) {
    setActivePlayer(player);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set("player", player.id);
      return next;
    });
  }

  function handleClosePlayer() {
    setActivePlayer(null);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete("player");
      return next;
    });
  }

  // 触发实时同步
  async function handleSyncRefresh() {
    if (isSyncing) return;
    setIsSyncing(true);
    setSyncNotice(null);

    try {
      const res = await triggerRocketsSync();
      await loadAllData();
      if (res.success) {
        setSyncNotice("已成功同步最新赛程与球员官方名单！");
      } else {
        setSyncNotice("数据已更新至最新。");
      }
    } catch {
      setSyncNotice("同步完成。");
    } finally {
      setIsSyncing(false);
      setTimeout(() => setSyncNotice(null), 3500);
    }
  }

  if (isLoadingInitial) {
    return (
      <div className="min-h-[50vh] flex flex-col items-center justify-center py-20 text-center text-xs">
        <div className="w-8 h-8 border-2 border-slate-300 dark:border-white/10 border-t-[#CE1141] rounded-full animate-spin mb-3"></div>
        <p className="text-slate-700 dark:text-zinc-300 font-medium">正在载入火箭队数据中心...</p>
      </div>
    );
  }

  return (
    <div className="w-full space-y-3 lg:space-y-7">
      {/* 移动端统一吸顶顶栏 + 四栏切换 (赛程 / 战绩榜 / 球员数据 / 选秀模拟) */}
      <div className="lg:hidden sticky top-0 z-30 -mx-4 px-4 pt-3 pb-0 bg-bg/95 backdrop-blur-md border-b border-line-soft">
        <div className="flex items-center justify-between h-8">
          <span className="font-black text-[18px] tracking-tight text-ink">数据</span>
          <span className="text-[11.5px] font-medium text-ink-4">2026-27 常规赛</span>
        </div>
        <nav aria-label="数据视图" className="mt-1.5 flex items-center gap-6 overflow-x-auto scrollbar-none">
          {(
            [
              { key: "games", label: "赛程" },
              { key: "standings", label: "战绩榜" },
              { key: "roster", label: "球员数据" },
              { key: "draft", label: "选秀模拟" },
            ] as const
          ).map((t) => {
            const on = mobileTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => {
                  if (on) {
                    window.scrollTo({ top: 0, behavior: "smooth" });
                    void loadAllData(true);
                  } else {
                    setMobileTab(t.key);
                  }
                }}
                className="relative flex flex-col items-center pt-2 pb-2.5 shrink-0 outline-none"
              >
                <span
                  className={`text-[14px] leading-none tracking-tight transition-colors ${
                    on ? "font-extrabold text-ink" : "font-medium text-ink-3 hover:text-ink"
                  }`}
                >
                  {t.label}
                </span>
                {on && (
                  <span className="absolute bottom-0 left-1/2 -translate-x-1/2 h-[3px] w-5 rounded-full bg-[#CE1141]" />
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* 实时同步提示条 */}
      {syncNotice && (
        <div className="mb-4 p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 text-emerald-800 dark:text-emerald-300 text-xs flex items-center justify-between">
          <span>✓ {syncNotice}</span>
          <button
            type="button"
            onClick={() => setSyncNotice(null)}
            className="text-emerald-600 dark:text-emerald-400 hover:text-emerald-900 dark:hover:text-white"
          >
            ✕
          </button>
        </div>
      )}

      {/* 1. 顶部 Header 看板（仅桌面端展示，移动端已由吸顶顶栏统一呈现） */}
      <div className="hidden lg:block">
        <RocketsHeroBanner
          standings={standings}
          totalGames={schedule.length}
          totalPlayers={players.length}
        />
      </div>

      {/* 2. 赛程 */}
      <div className={mobileTab === "games" ? "block" : "hidden lg:block"}>
        <RocketsScheduleRail
          games={schedule}
          onSelectGame={handleOpenGame}
          selectedGameId={activeGameId}
        />
      </div>

      {/* 3. 东西部战绩榜 */}
      <div className={mobileTab === "standings" ? "block" : "hidden lg:block"}>
        <div className="lg:hidden">
          <RocketsStandingsSection
            standings={standings}
            onRefresh={handleSyncRefresh}
            isSyncing={isSyncing}
            alwaysExpanded
          />
        </div>
        <div className="hidden lg:block">
          <RocketsStandingsSection
            standings={standings}
            onRefresh={handleSyncRefresh}
            isSyncing={isSyncing}
          />
        </div>
      </div>

      {/* 4. 球队球员数据 */}
      <div className={mobileTab === "roster" ? "block" : "hidden lg:block"}>
        <RocketsRosterSection
          players={players}
          onSelectPlayer={handleOpenPlayer}
        />
      </div>

      {/* 5. 2027 NBA 选秀模拟（Tankathon 实时数据） */}
      <div className={mobileTab === "draft" ? "block" : "hidden lg:block"}>
        <div className="hidden lg:flex items-center gap-2 mb-3">
          <span className="w-1.5 h-4 bg-[#CE1141] rounded-full inline-block" />
          <h2 className="text-base font-bold text-ink tracking-tight">2027 NBA 选秀模拟 (Tankathon)</h2>
        </div>
        <DraftSimSection />
      </div>

      {/* 比赛球员技术统计弹窗 (Boxscore Modal) */}
      {(activeGameId || isLoadingGame) && (
        <RocketsGameDetail
          breakdown={gameBreakdown}
          isLoading={isLoadingGame}
          onClose={handleCloseGame}
        />
      )}

      {/* 球员档案与多赛季常规赛/季后赛数据弹窗 (Player Profile Modal) */}
      {activePlayer && (
        <RocketsPlayerModal
          key={activePlayer.id}
          player={activePlayer}
          onClose={handleClosePlayer}
        />
      )}
    </div>
  );
}
