import { SITE } from "@aihot/industry/site";
import { useLoaderData } from "react-router";
import type { Route } from "./+types/schedule";
import { ScheduleCalendar } from "../features/schedule/ScheduleCalendar";
import { pageMeta } from "../lib/seo";
import { apiGet } from "../lib/api.server";
import { withClientCache } from "../lib/client-cache";
import type { GameItem, PlayerStatsData, StandingsData } from "../features/schedule/rocketsApi";

export async function loader({ request }: Route.LoaderArgs) {
  const [schedule, standings, players] = await Promise.all([
    apiGet<GameItem[]>("/api/site/rockets/schedule", { signal: request.signal }).catch(() => []),
    apiGet<StandingsData>("/api/site/rockets/standings", { signal: request.signal }).catch(() => null),
    apiGet<PlayerStatsData[]>("/api/site/rockets/players", { signal: request.signal }).catch(() => []),
  ]);
  return { schedule, standings, players };
}

export async function clientLoader({ request, serverLoader }: Route.ClientLoaderArgs) {
  return withClientCache(request.url, serverLoader, 180_000);
}

export function headers() {
  return { "Cache-Control": "public, max-age=60, s-maxage=300, stale-while-revalidate=600" };
}

export function meta() {
  return pageMeta({
    title: "数据中心 · 赛程、战绩榜、球员数据与选秀模拟",
    description: `${SITE.name} 火箭数据中心：2026-27 赛季赛程战报、东西部战绩榜、球员技术统计与 2027 NBA 选秀乐透模拟。`,
    path: "/schedule",
  });
}

export default function SchedulePage() {
  const { schedule, standings, players } = useLoaderData<typeof loader>();

  return (
    <div className="pb-10 lg:pt-5">
      {/* 桌面端顶部标题与说明 */}
      <div className="hidden lg:block mb-6">
        <h1 className="text-3xl font-black tracking-tight text-ink">
          数据中心
        </h1>
        <p className="mt-1 text-sm text-ink-3">
          休斯敦火箭 2026-27 赛季赛程战报、东西部战绩榜、球员数据与选秀模拟
        </p>
      </div>

      {/* 赛程日历主体：注入服务端数据，秒级直开 */}
      <ScheduleCalendar
        initialSchedule={schedule}
        initialStandings={standings}
        initialPlayers={players}
      />
    </div>
  );
}
