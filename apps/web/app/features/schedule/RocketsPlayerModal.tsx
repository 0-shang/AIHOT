import { useState, useMemo, useEffect } from "react";
import type { PlayerStatsData, SeasonAverages } from "./rocketsApi";

interface Props {
  player: PlayerStatsData | null;
  onClose: () => void;
}

export function RocketsPlayerModal({ player, onClose }: Props) {
  const regSeasonsList = useMemo(() => {
    if (!player) return [];
    const keys = Object.keys(player.seasons || {});
    return Array.from(new Set([...keys, "2026-27"])).sort().reverse();
  }, [player]);

  const playoffSeasonsList = useMemo(() => {
    if (!player) return [];
    return Object.keys(player.playoffSeasons || {}).sort().reverse();
  }, [player]);

  const has2026RealStats = useMemo(() => {
    return !!player?.seasons?.["2026-27"] && player.seasons["2026-27"].gp > 0;
  }, [player]);

  const defaultSeason = useMemo(() => {
    if (has2026RealStats) return "2026-27";
    if (player?.seasons?.["2025-26"]) return "2025-26";
    return player?.currentSeason || "2025-26";
  }, [has2026RealStats, player]);

  const [selectedSeason, setSelectedSeason] = useState<string>(defaultSeason);
  const [competitionType, setCompetitionType] = useState<"regular" | "playoff">("regular");

  useEffect(() => {
    setSelectedSeason(defaultSeason);
    setCompetitionType("regular");
  }, [defaultSeason, player?.id]);

  if (!player) return null;

  const regSeasonData: SeasonAverages | undefined = player.seasons?.[selectedSeason];
  const playoffSeasonData: SeasonAverages | undefined = player.playoffSeasons?.[selectedSeason];
  const activeStat: SeasonAverages | undefined =
    competitionType === "regular" ? regSeasonData : playoffSeasonData;

  const hasPlayoffThisSeason = !!playoffSeasonData && playoffSeasonData.gp > 0;
  const isSelectedSeasonUpcoming = selectedSeason === "2026-27" && (!regSeasonData || regSeasonData.gp === 0);
  const historyList = competitionType === "regular" ? regSeasonsList : playoffSeasonsList;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs sm:p-6 overflow-y-auto animate-fadeIn"
      onClick={onClose}
    >
      <div
        className="relative bg-surface border-t sm:border border-line rounded-t-[22px] sm:rounded-2xl max-w-2xl w-full max-h-[88vh] sm:max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden w-9 h-1 rounded-full bg-line-strong mx-auto mt-2.5 mb-1 shrink-0" />

        <button
          type="button"
          onClick={onClose}
          className="absolute top-3.5 right-3.5 z-30 size-8 rounded-full bg-bg-sunk hover:bg-line text-ink-2 flex items-center justify-center transition-colors text-xs"
          title="关闭"
        >
          ✕
        </button>

        {/* 1. 扁平档案头（固定） */}
        <div className="border-b border-line-soft px-4 py-3.5 sm:px-6 sm:py-5 shrink-0 bg-surface">
          <div className="flex items-center gap-3.5 pr-9">
            <img
              src={player.headshotUrl}
              alt={player.nameCn}
              className="size-14 sm:size-16 rounded-2xl bg-bg-sunk object-cover object-top shrink-0"
              loading="lazy"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2">
                <h2 className="text-[18px] sm:text-xl font-black text-ink tracking-tight truncate">
                  {player.nameCn}
                </h2>
                <span className="text-sm font-bold text-[#CE1141] font-mono shrink-0">#{player.number}</span>
              </div>
              <p className="text-xs text-ink-3 truncate mt-0.5">
                {player.nameEn} · {player.position} · {player.age}岁 · {player.height} / {player.weight}
              </p>
            </div>
          </div>
        </div>

        <div className="overflow-y-auto flex-1 scrollbar-thin">

          {/* 2. 赛季下划线切换 + 常规赛/季后赛切换 */}
          <div className="px-4 sm:px-6 py-2.5 border-b border-line-soft flex items-center justify-between gap-3">
            <div className="flex items-center gap-4 overflow-x-auto scrollbar-none">
              {regSeasonsList.slice(0, 6).map((seasonKey) => {
                const on = selectedSeason === seasonKey;
                return (
                  <button
                    key={seasonKey}
                    type="button"
                    onClick={() => setSelectedSeason(seasonKey)}
                    className={`relative pb-1 text-[13px] whitespace-nowrap transition-colors ${
                      on ? "font-extrabold text-ink" : "font-medium text-ink-3 hover:text-ink"
                    }`}
                  >
                    {seasonKey}
                    {on && <span className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-[#CE1141]" />}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center bg-bg-sunk p-0.5 rounded-lg text-[11.5px] shrink-0">
              <button
                type="button"
                onClick={() => setCompetitionType("regular")}
                className={`px-2.5 py-1 rounded-md font-semibold transition-all ${
                  competitionType === "regular"
                    ? "bg-surface text-ink shadow-2xs font-bold"
                    : "text-ink-3"
                }`}
              >
                常规赛
              </button>
              <button
                type="button"
                onClick={() => setCompetitionType("playoff")}
                className={`px-2.5 py-1 rounded-md font-semibold transition-all ${
                  competitionType === "playoff"
                    ? "bg-surface text-ink shadow-2xs font-bold"
                    : "text-ink-3"
                }`}
              >
                季后赛
              </button>
            </div>
          </div>

          {/* 3. 无嵌套边框的通栏数据矩阵 */}
          {isSelectedSeasonUpcoming ? (
            <div className="px-4 py-8 text-center border-b border-line-soft">
              <p className="text-ink font-bold text-sm">2026-27 赛季暂未出战</p>
              <button
                type="button"
                onClick={() => setSelectedSeason("2025-26")}
                className="mt-3 px-3.5 py-1.5 rounded-lg bg-[#CE1141] text-white text-xs font-semibold"
              >
                查看 2025-26 赛季数据
              </button>
            </div>
          ) : competitionType === "playoff" && !hasPlayoffThisSeason ? (
            <div className="px-4 py-8 text-center border-b border-line-soft">
              <p className="text-ink-3 text-xs">{selectedSeason} 赛季暂无季后赛记录</p>
            </div>
          ) : activeStat ? (
            <>
              <div className="grid grid-cols-4 gap-y-4 px-2 py-4 border-b border-line-soft text-center font-mono">
                <div>
                  <div className="text-[19px] font-black text-[#CE1141]">{activeStat.pts.toFixed(1)}</div>
                  <div className="text-[11px] font-sans text-ink-4 mt-0.5">得分</div>
                </div>
                <div>
                  <div className="text-[19px] font-black text-ink">{activeStat.reb.toFixed(1)}</div>
                  <div className="text-[11px] font-sans text-ink-4 mt-0.5">篮板</div>
                </div>
                <div>
                  <div className="text-[19px] font-black text-ink">{activeStat.ast.toFixed(1)}</div>
                  <div className="text-[11px] font-sans text-ink-4 mt-0.5">助攻</div>
                </div>
                <div>
                  <div className="text-[19px] font-black text-ink">{activeStat.mpg.toFixed(1)}</div>
                  <div className="text-[11px] font-sans text-ink-4 mt-0.5">时间</div>
                </div>
                <div>
                  <div className="text-[16px] font-bold text-ink-2">{activeStat.stl.toFixed(1)}</div>
                  <div className="text-[11px] font-sans text-ink-4 mt-0.5">抢断</div>
                </div>
                <div>
                  <div className="text-[16px] font-bold text-ink-2">{activeStat.blk.toFixed(1)}</div>
                  <div className="text-[11px] font-sans text-ink-4 mt-0.5">盖帽</div>
                </div>
                <div>
                  <div className="text-[16px] font-bold text-ink-2">{activeStat.tov.toFixed(1)}</div>
                  <div className="text-[11px] font-sans text-ink-4 mt-0.5">失误</div>
                </div>
                <div>
                  <div className="text-[15px] font-bold text-ink-2">{activeStat.gs}/{activeStat.gp}</div>
                  <div className="text-[11px] font-sans text-ink-4 mt-0.5">先发/场</div>
                </div>
              </div>

              {/* 命中率进度条（单行简洁，不折行） */}
              <div className="grid grid-cols-3 gap-3 px-4 sm:px-6 py-3.5 border-b-[6px] border-bg-sunk font-mono">
                <div>
                  <div className="flex items-baseline justify-between text-xs mb-1.5">
                    <span className="font-sans text-ink-3 text-[11px]">投篮</span>
                    <strong className="text-ink font-extrabold">{activeStat.fgPct.toFixed(1)}%</strong>
                  </div>
                  <div className="h-1 bg-bg-sunk rounded-full overflow-hidden">
                    <div className="h-full bg-ink rounded-full" style={{ width: `${Math.min(100, activeStat.fgPct)}%` }} />
                  </div>
                  <div className="text-[10.5px] text-ink-4 mt-1">{activeStat.fg.replace("-", " / ")}</div>
                </div>
                <div>
                  <div className="flex items-baseline justify-between text-xs mb-1.5">
                    <span className="font-sans text-ink-3 text-[11px]">三分</span>
                    <strong className="text-[#CE1141] font-extrabold">{activeStat.threePtPct.toFixed(1)}%</strong>
                  </div>
                  <div className="h-1 bg-bg-sunk rounded-full overflow-hidden">
                    <div className="h-full bg-[#CE1141] rounded-full" style={{ width: `${Math.min(100, activeStat.threePtPct)}%` }} />
                  </div>
                  <div className="text-[10.5px] text-ink-4 mt-1">{activeStat.threePt.replace("-", " / ")}</div>
                </div>
                <div>
                  <div className="flex items-baseline justify-between text-xs mb-1.5">
                    <span className="font-sans text-ink-3 text-[11px]">罚球</span>
                    <strong className="text-ink font-extrabold">{activeStat.ftPct.toFixed(1)}%</strong>
                  </div>
                  <div className="h-1 bg-bg-sunk rounded-full overflow-hidden">
                    <div className="h-full bg-ink rounded-full" style={{ width: `${Math.min(100, activeStat.ftPct)}%` }} />
                  </div>
                  <div className="text-[10.5px] text-ink-4 mt-1">{activeStat.ft.replace("-", " / ")}</div>
                </div>
              </div>
            </>
          ) : null}

          {/* 4. 生涯历年表现表 */}
          <div className="pt-3 pb-4">
            <div className="px-4 sm:px-6 mb-2 text-[13px] font-extrabold text-ink">
              生涯历年表现（{competitionType === "regular" ? "常规赛" : "季后赛"}）
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs font-mono">
                <thead>
                  <tr className="text-ink-4 border-b border-line-soft text-[11px] font-sans">
                    <th className="py-2 pl-4 sm:pl-6 pr-2 text-left font-semibold">赛季</th>
                    <th className="py-2 px-2 font-semibold">场次</th>
                    <th className="py-2 px-2 font-semibold">时间</th>
                    <th className="py-2 px-2 font-semibold">得分</th>
                    <th className="py-2 px-2 font-semibold">篮板</th>
                    <th className="py-2 px-2 font-semibold">助攻</th>
                    <th className="py-2 pl-2 pr-4 sm:pr-6 font-semibold">命中%</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-soft text-[12px]">
                  {historyList.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-5 text-center text-ink-4 font-sans">暂无记录</td>
                    </tr>
                  ) : (
                    historyList.map((sKey) => {
                      const s = competitionType === "regular" ? player.seasons?.[sKey] : player.playoffSeasons?.[sKey];
                      const isCurrent = sKey === selectedSeason;
                      const noData = !s || s.gp === 0;
                      return (
                        <tr
                          key={sKey}
                          onClick={() => setSelectedSeason(sKey)}
                          className={`cursor-pointer ${isCurrent ? "bg-[#CE1141]/[0.06]" : "hover:bg-bg-sunk/50"}`}
                        >
                          <td className={`py-2.5 pl-4 sm:pl-6 pr-2 text-left font-sans whitespace-nowrap ${isCurrent ? "font-extrabold text-[#CE1141]" : "font-bold text-ink"}`}>
                            {sKey}
                          </td>
                          <td className="py-2.5 px-2 text-ink-3">{noData ? "--" : s.gp}</td>
                          <td className="py-2.5 px-2 text-ink-3">{noData ? "--" : s.mpg.toFixed(1)}</td>
                          <td className="py-2.5 px-2 font-bold text-[#CE1141]">{noData ? "--" : s.pts.toFixed(1)}</td>
                          <td className="py-2.5 px-2 text-ink-2">{noData ? "--" : s.reb.toFixed(1)}</td>
                          <td className="py-2.5 px-2 text-ink-2">{noData ? "--" : s.ast.toFixed(1)}</td>
                          <td className="py-2.5 pl-2 pr-4 sm:pr-6 text-ink-2">{noData ? "--" : `${s.fgPct.toFixed(1)}%`}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
