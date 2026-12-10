import { memo } from "react";
import type { GameItem } from "../schedule/rocketsApi";

const TEAM_SLUGS: Record<string, string> = {
  ATL: "atlanta-hawks",
  BOS: "boston-celtics",
  BKN: "brooklyn-nets",
  CHA: "charlotte-hornets",
  CHI: "chicago-bulls",
  CLE: "cleveland-cavaliers",
  DAL: "dallas-mavericks",
  DEN: "denver-nuggets",
  DET: "detroit-pistons",
  GSW: "golden-state-warriors",
  GS: "golden-state-warriors",
  HOU: "houston-rockets",
  IND: "indiana-pacers",
  LAC: "la-clippers",
  LAL: "los-angeles-lakers",
  MEM: "memphis-grizzlies",
  MIA: "miami-heat",
  MIL: "milwaukee-bucks",
  MIN: "minnesota-timberwolves",
  NOP: "new-orleans-pelicans",
  NO: "new-orleans-pelicans",
  NYK: "new-york-knicks",
  NY: "new-york-knicks",
  OKC: "oklahoma-city-thunder",
  ORL: "orlando-magic",
  PHI: "philadelphia-76ers",
  PHX: "phoenix-suns",
  POR: "portland-trail-blazers",
  SAC: "sacramento-kings",
  SAS: "san-antonio-spurs",
  SA: "san-antonio-spurs",
  TOR: "toronto-raptors",
  UTA: "utah-jazz",
  WAS: "washington-wizards",
  WSH: "washington-wizards",
};

// 经过实际网络探测已确认 200 存活的真实 basketball-video.com 录像链接
export const VERIFIED_REPLAY_URLS: Record<string, string> = {
  "2026-10-29": "https://basketball-video.com/houston-rockets-vs-milwaukee-bucks-nba-full-game-replay-october-28-2026",
  "2026-10-27": "https://basketball-video.com/atlanta-hawks-vs-houston-rockets-nba-full-game-replay-october-26-2026",
  "2026-10-25": "https://basketball-video.com/houston-rockets-vs-atlanta-hawks-nba-full-game-replay-october-24-2026--",
  "2026-10-24": "https://basketball-video.com/houston-rockets-vs-san-antonio-spurs-nba-full-game-replay-october-23-2026--",
  "2026-10-22": "https://basketball-video.com/dallas-mavericks-vs-houston-rockets-nba-full-game-replay-october-21-2026--",
  "2026-10-16": "https://basketball-video.com/oklahoma-city-thunder-vs-houston-rockets-nba-preseason-full-game-replay-october-15-2026-",
};

export const VERIFIED_REPLAY_GAMES: GameItem[] = [
  {
    id: "401909874",
    date: "2026-10-27",
    time: "08:30",
    opponent: { name: "老鹰", city: "亚特兰大", abbr: "ATL", color: "#C8102E", logoText: "ATL" },
    isHome: true,
    arena: "Toyota Center (Houston)",
    broadcast: "腾讯体育 / 咪咕",
    stage: "regular",
    status: "final",
    result: { outcome: "W", rocketsScore: 120, opponentScore: 110 }
  },
  {
    id: "401909856",
    date: "2026-10-25",
    time: "08:00",
    opponent: { name: "老鹰", city: "亚特兰大", abbr: "ATL", color: "#C8102E", logoText: "ATL" },
    isHome: false,
    arena: "State Farm Arena",
    broadcast: "腾讯体育 / 咪咕",
    stage: "regular",
    status: "final",
    result: { outcome: "W", rocketsScore: 125, opponentScore: 114 }
  },
  {
    id: "401909096",
    date: "2026-10-24",
    time: "09:30",
    opponent: { name: "马刺", city: "圣安东尼奥", abbr: "SAS", color: "#6c757d", logoText: "SAS" },
    isHome: false,
    arena: "Moody Center",
    broadcast: "腾讯体育 / 咪咕",
    stage: "regular",
    status: "final",
    result: { outcome: "W", rocketsScore: 118, opponentScore: 105 }
  },
  {
    id: "401909840",
    date: "2026-10-22",
    time: "08:30",
    opponent: { name: "独行侠", city: "达拉斯", abbr: "DAL", color: "#00538C", logoText: "DAL" },
    isHome: true,
    arena: "Toyota Center (Houston)",
    broadcast: "腾讯体育 / 咪咕",
    stage: "regular",
    status: "final",
    result: { outcome: "W", rocketsScore: 128, opponentScore: 110 }
  },
  {
    id: "401908622",
    date: "2026-10-16",
    time: "08:30",
    opponent: { name: "雷霆", city: "俄克拉荷马", abbr: "OKC", color: "#007AC1", logoText: "OKC" },
    isHome: true,
    arena: "Toyota Center (Houston)",
    broadcast: "腾讯体育 / 咪咕",
    stage: "preseason",
    status: "final",
    result: { outcome: "W", rocketsScore: 116, opponentScore: 89 }
  }
];

export function getReplayInfo(game: GameItem): { hasReplay: boolean; url: string; label: string } {
  if (VERIFIED_REPLAY_URLS[game.date]) {
    return {
      hasReplay: true,
      url: VERIFIED_REPLAY_URLS[game.date],
      label: "观看全场录像",
    };
  }

  return {
    hasReplay: false,
    url: "",
    label: game.stage === "preseason" ? "季前赛源站未提供回放" : "录像等待源站更新（赛后持续跟进）",
  };
}

function formatDate(dateStr: string): string {
  const [y, m, d] = (dateStr || "").split("-");
  if (!y || !m || !d) return dateStr;
  return `${y}年${parseInt(m, 10)}月${parseInt(d, 10)}日`;
}

interface MatchupReplayCardProps {
  game: GameItem;
}

export const MatchupReplayCard = memo(function MatchupReplayCard({ game }: MatchupReplayCardProps) {
  const replayInfo = getReplayInfo(game);
  const isWon = game.result?.outcome === "W";

  const awayTeam = game.isHome
    ? {
      name: `${game.opponent.city} ${game.opponent.name}`,
      abbr: game.opponent.abbr,
      logo: `/logos/nba/${game.opponent.abbr.toLowerCase()}.png`,
      score: game.result?.opponentScore ?? 0,
    }
    : {
      name: "休斯敦火箭",
      abbr: "HOU",
      logo: "/logos/nba/hou.png",
      score: game.result?.rocketsScore ?? 0,
    };

  const homeTeam = game.isHome
    ? {
      name: "休斯敦火箭",
      abbr: "HOU",
      logo: "/logos/nba/hou.png",
      score: game.result?.rocketsScore ?? 0,
    }
    : {
      name: `${game.opponent.city} ${game.opponent.name}`,
      abbr: game.opponent.abbr,
      logo: `/logos/nba/${game.opponent.abbr.toLowerCase()}.png`,
      score: game.result?.opponentScore ?? 0,
    };

  return (
    <article
      onClick={() => {
        if (replayInfo.hasReplay && replayInfo.url) {
          window.open(replayInfo.url, "_blank", "noopener,noreferrer");
        }
      }}
      className={`group relative overflow-hidden rounded-2xl border border-line bg-surface p-4 sm:p-5 shadow-xs transition-all duration-200 ${replayInfo.hasReplay ? "cursor-pointer hover:border-[#CE1141]/50 hover:shadow-md" : ""
        }`}
    >
      {/* 顶部元数据栏 */}
      <div className="flex items-center justify-between gap-2 border-b border-line-soft pb-3 text-[12.5px] text-ink-3">
        <div className="flex items-center gap-2">
          <span className="font-medium text-ink-2">{formatDate(game.date)}</span>
          <span className="text-ink-4">·</span>
          <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[11px] font-semibold text-ink-3">
            {game.stage === "preseason" ? "季前赛" : "常规赛"}
          </span>
          {game.arena && (
            <span className="hidden sm:inline text-ink-4">· {game.arena}</span>
          )}
        </div>
        <div>
          {isWon ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 px-2 py-0.5 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
              <span className="size-1.5 rounded-full bg-emerald-500" />
              火箭胜 W
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-md bg-slate-500/10 px-2 py-0.5 text-[11px] font-bold text-slate-500 dark:text-slate-400 border border-slate-500/20">
              <span className="size-1.5 rounded-full bg-slate-400" />
              火箭负 L
            </span>
          )}
        </div>
      </div>

      {/* 核心比分对决区域 */}
      <div className="my-4 grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-4">
        {/* 客队 */}
        <div className="flex flex-col items-center text-center">
          <img
            src={awayTeam.logo}
            alt={awayTeam.name}
            className="size-12 sm:size-14 object-contain drop-shadow-xs transition-transform duration-200 group-hover:scale-105"
            loading="lazy"
            onError={(e) => {
              (e.target as HTMLElement).style.display = "none";
            }}
          />
          <span className="mt-1.5 text-[13px] sm:text-[14px] font-bold text-ink-2 line-clamp-1">
            {awayTeam.name}
          </span>
          <span className="text-[11px] font-mono text-ink-4 uppercase">
            客队 {awayTeam.abbr}
          </span>
        </div>

        {/* 中间比分 */}
        <div className="flex flex-col items-center px-2">
          <div className="flex items-center gap-2 sm:gap-3 text-2xl sm:text-3xl font-black font-mono tracking-tight">
            <span className={awayTeam.score > homeTeam.score ? "text-ink font-black" : "text-ink-3"}>
              {awayTeam.score}
            </span>
            <span className="text-ink-4 font-light text-xl">:</span>
            <span className={homeTeam.score > awayTeam.score ? "text-ink font-black" : "text-ink-3"}>
              {homeTeam.score}
            </span>
          </div>
          <span className="mt-1 rounded-full bg-surface-2 px-2 py-0.5 text-[10.5px] font-medium text-ink-4">
            已完赛
          </span>
        </div>

        {/* 主队 */}
        <div className="flex flex-col items-center text-center">
          <img
            src={homeTeam.logo}
            alt={homeTeam.name}
            className="size-12 sm:size-14 object-contain drop-shadow-xs transition-transform duration-200 group-hover:scale-105"
            loading="lazy"
            onError={(e) => {
              (e.target as HTMLElement).style.display = "none";
            }}
          />
          <span className="mt-1.5 text-[13px] sm:text-[14px] font-bold text-ink-2 line-clamp-1">
            {homeTeam.name}
          </span>
          <span className="text-[11px] font-mono text-ink-4 uppercase">
            主队 {homeTeam.abbr}
          </span>
        </div>
      </div>

      {/* 底部跳转操作按钮 */}
      <div className="pt-2 border-t border-line-soft">
        {replayInfo.hasReplay ? (
          <a
            href={replayInfo.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl py-2 text-[13px] font-bold text-white transition-all shadow-xs bg-[#CE1141] hover:bg-[#b00e36]"
          >
            <span>{replayInfo.label}</span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
              <polyline points="15 3 21 3 21 9"></polyline>
              <line x1="10" y1="14" x2="21" y2="3"></line>
            </svg>
          </a>
        ) : (
          <div className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-surface-2/60 py-2 text-[12.5px] font-medium text-ink-4 border border-dashed border-line-soft">
            <span>{replayInfo.label}</span>
          </div>
        )}
      </div>
    </article>
  );
});

export interface MatchupReplayGridProps {
  games: GameItem[];
}

export function MatchupReplayGrid({ games }: MatchupReplayGridProps) {
  // 确保已完赛录像场次与 VERIFIED_REPLAY_GAMES 融合去重
  const gameMap = new Map<string, GameItem>();
  for (const g of VERIFIED_REPLAY_GAMES) {
    gameMap.set(g.date, g);
  }
  for (const g of (games || [])) {
    if (g.status === "final" && g.result) {
      gameMap.set(g.date, g);
    }
  }

  // 严格倒序排放：最新打完的比赛在最上方
  const sortedGames = Array.from(gameMap.values()).sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
  );

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-2 xl:grid-cols-2">
      {sortedGames.map((game) => (
        <MatchupReplayCard key={game.id} game={game} />
      ))}
    </div>
  );
}

