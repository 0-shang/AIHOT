import type { GrowthMetrics } from "@aihot/backend/users/community";
import type { Route } from "./+types/growth";
import { adminGet } from "../../lib/admin.server";

export async function loader({ request }: Route.LoaderArgs) {
  const data = await adminGet<GrowthMetrics>(request, "/api/admin/growth");
  return { data };
}

function MetricCard({ label, value, sub }: { label: string; value: string | number; sub: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface p-4">
      <div className="text-[12px] font-medium text-ink-3">{label}</div>
      <div className="mt-1.5 text-2xl font-black text-ink num tracking-tight">{value}</div>
      <div className="mt-1 text-[11.5px] text-ink-4">{sub}</div>
    </div>
  );
}

export default function AdminGrowthPage({ loaderData }: Route.ComponentProps) {
  const { data } = loaderData;
  const s = data.summary;

  return (
    <div className="space-y-6 pb-10">
      <div>
        <h1 className="text-xl font-bold text-ink">运营与广告主核心数据看板</h1>
        <p className="mt-1 text-[13px] text-ink-3">
          真实注册用户规模、日活/周活/月活（DAU/WAU/MAU）、留存率与球迷互动沉淀，用于商务合作与广告招商展示
        </p>
      </div>

      {/* 核心 KPI */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricCard
          label="累计注册用户"
          value={s.totalUsers}
          sub={`今日新增 ${s.todayNewUsers} · 近7日新增 ${s.weekNewUsers}`}
        />
        <MetricCard
          label="日活 / 月活 (DAU / MAU)"
          value={`${s.dau} / ${s.mau}`}
          sub={`周活 WAU ${s.wau}`}
        />
        <MetricCard
          label="次日及后续回访率"
          value={`${s.retentionNextDayPct}%`}
          sub="近30天注册用户次日后回访占比"
        />
        <MetricCard
          label="全站球迷互动"
          value={s.totalComments + s.totalLikes + s.totalDraftSaves}
          sub={`评论 ${s.totalComments} · 点赞 ${s.totalLikes} · 选秀存档 ${s.totalDraftSaves}`}
        />
      </div>

      {/* 近 14 天每日增长趋势 */}
      <div className="rounded-xl border border-line bg-surface overflow-hidden">
        <div className="px-4 py-3 border-b border-line-soft flex items-center justify-between">
          <h2 className="text-[14px] font-bold text-ink">近 14 天增长与活跃趋势</h2>
          <span className="text-[11.5px] text-ink-4">北京时间按日统计</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-right text-[12.5px] font-mono">
            <thead>
              <tr className="border-b border-line-soft text-ink-3 font-sans text-[11.5px]">
                <th className="py-2.5 px-4 text-left">日期</th>
                <th className="py-2.5 px-4">新增注册</th>
                <th className="py-2.5 px-4">日活 (DAU)</th>
                <th className="py-2.5 px-4">新增评论</th>
                <th className="py-2.5 px-4">选秀存档</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {data.dailySeries.map((d) => (
                <tr key={d.date} className="hover:bg-bg-sunk/40">
                  <td className="py-2 px-4 text-left text-ink font-semibold">{d.date}</td>
                  <td className="py-2 px-4 text-ink-2">{d.newUsers}</td>
                  <td className="py-2 px-4 text-ink font-bold">{d.dau}</td>
                  <td className="py-2 px-4 text-ink-2">{d.comments}</td>
                  <td className="py-2 px-4 text-ink-2">{d.draftSaves}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* 热门讨论内容 */}
        <div className="rounded-xl border border-line bg-surface overflow-hidden">
          <div className="px-4 py-3 border-b border-line-soft">
            <h2 className="text-[14px] font-bold text-ink">热门互动内容 Top 10</h2>
          </div>
          {data.topDiscussed.length === 0 ? (
            <div className="p-6 text-center text-[12.5px] text-ink-4">暂无互动数据</div>
          ) : (
            <div className="divide-y divide-line-soft">
              {data.topDiscussed.map((t, i) => (
                <div key={`${t.targetType}-${t.targetId}`} className="px-4 py-2.5 flex items-center justify-between gap-3 text-[13px]">
                  <div className="min-w-0 flex items-center gap-2">
                    <span className="font-mono text-[11.5px] font-bold text-ink-4 w-5">{i + 1}</span>
                    <span className="text-ink font-medium truncate">{t.title}</span>
                  </div>
                  <span className="text-[11.5px] text-ink-3 font-mono shrink-0">
                    {t.commentsCount} 评 · {t.likesSum} 赞
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 最新注册用户 */}
        <div className="rounded-xl border border-line bg-surface overflow-hidden">
          <div className="px-4 py-3 border-b border-line-soft">
            <h2 className="text-[14px] font-bold text-ink">最新注册用户</h2>
          </div>
          {data.recentUsers.length === 0 ? (
            <div className="p-6 text-center text-[12.5px] text-ink-4">暂无注册用户</div>
          ) : (
            <div className="divide-y divide-line-soft">
              {data.recentUsers.map((u) => (
                <div key={u.id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-[12.5px]">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="size-6 rounded-full flex items-center justify-center text-[10px] font-black text-white shrink-0"
                      style={{ backgroundColor: u.avatarColor }}
                    >
                      {u.displayName.slice(0, 1).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <div className="font-semibold text-ink truncate">{u.displayName}</div>
                      <div className="text-[11px] text-ink-4 truncate">@{u.username}</div>
                    </div>
                  </div>
                  <div className="text-right text-[11px] text-ink-3 font-mono shrink-0">
                    <div>{u.commentsCount} 评 · {u.savesCount} 档</div>
                    <div className="text-ink-4">{u.createdAt.slice(0, 10)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
