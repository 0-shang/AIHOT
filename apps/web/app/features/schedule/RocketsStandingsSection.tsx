import { useState } from "react";
import type { StandingsData, TeamStandingItem } from "./rocketsApi";

interface Props {
  standings: StandingsData | null;
  onRefresh?: () => void;
  isSyncing?: boolean;
  alwaysExpanded?: boolean;
}

function teamLogoSrc(team: TeamStandingItem) {
  const abbr = (team.abbr || "").toUpperCase();
  if (abbr === "UTA" || abbr === "UTAH" || team.name?.includes("爵士")) {
    return "/logos/nba/utah.png";
  }
  if (abbr === "NOP" || abbr === "NO" || team.name?.includes("鹈鹕")) {
    return "/logos/nba/no.png";
  }
  if (abbr === "SAS" || abbr === "SA" || team.name?.includes("马刺")) {
    return "/logos/nba/sa.png";
  }
  if (abbr === "GSW" || abbr === "GS") {
    return "/logos/nba/gs.png";
  }
  if (abbr === "NYK" || abbr === "NY") {
    return "/logos/nba/ny.png";
  }
  return `/logos/nba/${abbr.toLowerCase()}.png`;
}

export function RocketsStandingsSection({ standings, alwaysExpanded = false }: Props) {
  const [showHistoryStandings, setShowHistoryStandings] = useState(false);
  const [conf, setConf] = useState<"west" | "east">("west");
  const expanded = alwaysExpanded || showHistoryStandings;

  const list = conf === "west" ? (standings?.entries || []) : (standings?.eastEntries || []);

  return (
    <section className="bg-transparent lg:bg-surface border-b lg:border border-line-soft lg:border-line -mx-4 lg:mx-0 lg:rounded-2xl text-xs transition-colors">
      {/* 顶部控制栏：西部 / 东部切换 + 图例 */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 lg:px-5 lg:py-4 border-b border-line-soft">
        <div className="flex items-center gap-3">
          <div className="inline-grid grid-cols-2 rounded-lg bg-bg-sunk p-0.5">
            <button
              type="button"
              onClick={() => setConf("west")}
              className={`px-3 py-1 rounded-md text-[12px] font-semibold transition-all ${
                conf === "west" ? "bg-surface text-ink font-bold shadow-xs" : "text-ink-3 hover:text-ink"
              }`}
            >
              西部战绩
            </button>
            <button
              type="button"
              onClick={() => setConf("east")}
              className={`px-3 py-1 rounded-md text-[12px] font-semibold transition-all ${
                conf === "east" ? "bg-surface text-ink font-bold shadow-xs" : "text-ink-3 hover:text-ink"
              }`}
            >
              东部战绩
            </button>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2.5 text-[10.5px] text-ink-4">
            <span className="inline-flex items-center gap-1">
              <span className="size-1.5 rounded-full bg-ink-2" />
              1-6 季后赛
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="size-1.5 rounded-full bg-ink-4" />
              7-10 附加赛
            </span>
          </div>

          {!alwaysExpanded && (
            <button
              type="button"
              onClick={() => setShowHistoryStandings(!showHistoryStandings)}
              className="text-xs font-semibold text-ink-3 hover:text-ink flex items-center gap-1"
            >
              <span>{expanded ? "收起" : "展开"}</span>
              <span className="text-[10px]">{expanded ? "▴" : "▾"}</span>
            </button>
          )}
        </div>
      </div>

      {/* 战绩表 */}
      {expanded && (
        <div className="overflow-x-auto">
          {list.length === 0 ? (
            <div className="py-10 text-center text-ink-4 text-xs">暂无战绩数据</div>
          ) : (
            <table className="w-full text-left text-xs table-fixed">
              <thead>
                <tr className="text-ink-4 border-b border-line-soft text-[11px] font-semibold select-none">
                  <th className="py-2.5 px-1 text-center w-9">#</th>
                  <th className="py-2.5 px-2 w-[48%] sm:w-[28%] md:w-[22%]">球队</th>
                  <th className="py-2.5 px-1.5 text-center w-[13%] sm:w-[8%]">胜</th>
                  <th className="py-2.5 px-1.5 text-center w-[13%] sm:w-[8%]">负</th>
                  <th className="py-2.5 px-1.5 text-center w-[14%] sm:w-[8%]">胜差</th>
                  <th className="py-2.5 px-1.5 text-center hidden sm:table-cell w-[10%]">胜率</th>
                  <th className="py-2.5 px-1.5 text-center hidden md:table-cell w-[9%]">连胜/负</th>
                  <th className="py-2.5 px-1.5 text-center hidden md:table-cell w-[9%]">近10场</th>
                  <th className="py-2.5 px-1.5 text-center hidden lg:table-cell w-[9%]">主场</th>
                  <th className="py-2.5 px-1.5 text-center hidden lg:table-cell w-[9%]">客场</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft font-mono">
                {list.map((team) => {
                  const isRockets = team.isRockets || team.abbr === "HOU";
                  const barColor =
                    team.rank <= 6
                      ? "bg-ink-3/60"
                      : team.rank <= 10
                        ? "bg-ink-4/40"
                        : "bg-transparent";
                  const isCut = team.rank === 6 || team.rank === 10;

                  return (
                    <tr
                      key={`${conf}-${team.id}-${team.abbr}`}
                      className={`transition-colors ${
                        isRockets ? "bg-bg-sunk/70" : "hover:bg-bg-sunk/50"
                      } ${isCut ? "border-b-2 border-dashed border-line-strong" : ""}`}
                    >
                      <td className="relative py-2.5 px-1 text-center font-bold text-ink-3">
                        <span className={`absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r ${barColor}`} />
                        {team.rank}
                      </td>
                      <td className="py-2.5 px-2 font-sans">
                        <div className="flex items-center gap-2 min-w-0">
                          <img
                            src={teamLogoSrc(team)}
                            alt={team.name}
                            className="size-5 object-contain shrink-0"
                            loading="lazy"
                          />
                          <span className={`truncate text-[12.5px] ${isRockets ? "font-black text-ink" : "font-bold text-ink"}`}>
                            {team.name}
                          </span>
                        </div>
                      </td>
                      <td className={`py-2.5 px-1.5 text-center font-bold ${isRockets ? "text-ink font-black" : "text-ink"}`}>
                        {team.wins}
                      </td>
                      <td className="py-2.5 px-1.5 text-center text-ink-2">{team.losses}</td>
                      <td className="py-2.5 px-1.5 text-center text-ink-3">{team.gamesBehind}</td>
                      <td className="py-2.5 px-1.5 text-center hidden sm:table-cell text-ink-3">{team.winPct}</td>
                      <td className="py-2.5 px-1.5 text-center hidden md:table-cell text-ink-3">{team.streak}</td>
                      <td className="py-2.5 px-1.5 text-center hidden md:table-cell text-ink-3">{team.lastTen}</td>
                      <td className="py-2.5 px-1.5 text-center hidden lg:table-cell text-ink-3">{team.homeRecord}</td>
                      <td className="py-2.5 px-1.5 text-center hidden lg:table-cell text-ink-3">{team.awayRecord}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}
    </section>
  );
}
