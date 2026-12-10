import { useMemo, useState } from "react";
import { SITE } from "@aihot/industry/site";
import { Link, useLoaderData, useNavigation, useSearchParams } from "react-router";
import type { Route } from "./+types/videos";
import type { PoolResponse } from "@aihot/contracts/site";
import { loadOr404, queryString } from "../lib/api.server";
import { withClientCache } from "../lib/client-cache";
import { pageMeta } from "../lib/seo";
import { DayList, Pagination } from "../features/feed/DayList";
import { EmptyState } from "../components/ui/Page";

export async function loader({ request }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const rawQ = url.searchParams.get("q")?.trim().slice(0, 200) || null;
  const tab = url.searchParams.get("tab") === "draft" ? "draft" : "interviews";
  const page = Math.min(Math.max(Number.parseInt(url.searchParams.get("page") ?? "1", 10) || 1, 1), 50);

  const q = rawQ;

  const [rawPoolData, page2Data, page3Data] = await Promise.all([
    loadOr404<PoolResponse>(
      `/api/site/pool${queryString({ category: "videos", q, page: q && page > 1 ? page : null })}`,
      { signal: request.signal, busyRedirect: q ? "/all/search-busy" : undefined }
    ),
    !q
      ? loadOr404<PoolResponse>(
          `/api/site/pool${queryString({ category: "videos", page: 2 })}`,
          { signal: request.signal }
        ).catch(() => null)
      : Promise.resolve(null),
    !q
      ? loadOr404<PoolResponse>(
          `/api/site/pool${queryString({ category: "videos", page: 3 })}`,
          { signal: request.signal }
        ).catch(() => null)
      : Promise.resolve(null),
  ]);

  let poolData = rawPoolData;
  if (poolData && Array.isArray(poolData.items)) {
    const combined = [
      ...poolData.items,
      ...(page2Data && Array.isArray(page2Data.items) ? page2Data.items : []),
      ...(page3Data && Array.isArray(page3Data.items) ? page3Data.items : []),
    ];

    const isHighlight = (title: string, tags: string[]) => {
      return (
        /full game highlights|extended.*highlights|10-minute|game highlights|condensed|全场集锦|全场高清集锦|全场长集锦|全场高光|比赛集锦|进球集锦|单场集锦|个人集锦|扣篮集锦|封盖集锦|投篮训练|(\b\d+\s*(?:分|points|pts)\b|career-high|season-high)/i.test(title) ||
        tags.some((t) =>
          ["全场集锦", "比赛集锦", "集锦", "球员集锦", "个人集锦", "进球集锦"].includes(t)
        )
      );
    };

    const isTeamInterview = (title: string, tags: string[]) => {
      return (
        /press conference|postgame|pregame|udoka|availability|rocket fuel|locked on|speaks|talks|reveals|breaks down|high praise|赛后发布会|新闻发布会|赛后采访|赛前采访|现场原声|球队采访|采访|更衣室|解析/i.test(title) ||
        tags.some((t) =>
          ["球队采访", "赛后采访", "采访", "发布会原声", "将帅原声"].includes(t)
        )
      );
    };

    const isDraftWatch = (item: any, tags: string[]) => {
      return tags.includes("选秀观察") || String(item.sourceId || "").startsWith("yt-draft-");
    };

    const seenIds = new Set<string>();
    const filteredItems: any[] = [];
    const distinctDays = new Set<string>();

    for (const item of combined as any[]) {
      if (!item?.id || seenIds.has(item.id)) continue;
      seenIds.add(item.id);
      if (!item.video?.directUrl) continue;

      const tags = Array.isArray(item.tags) ? item.tags : [];
      const title = item.title || "";
      const draftWatch = isDraftWatch(item, tags);

      if (tab === "draft") {
        if (!draftWatch) continue;
      } else {
        if (draftWatch) continue;
        if (isHighlight(title, tags)) continue;
        if (!isTeamInterview(title, tags)) continue;

        // 滚动保留最近 10 个比赛日的球队采访视频
        const dayKey = (item.publishedAt || item.timelineAt || "").slice(0, 10);
        if (!q && dayKey) {
          if (!distinctDays.has(dayKey) && distinctDays.size >= 10) continue;
          distinctDays.add(dayKey);
        }
      }

      filteredItems.push(item);
    }

    poolData = {
      ...poolData,
      items: filteredItems,
      total: filteredItems.length,
      page: q ? poolData.page : 1,
      pageCount: q ? poolData.pageCount : 1,
    };
  }

  return {
    data: poolData,
    tab,
  };
}

export async function clientLoader({ request, serverLoader }: Route.ClientLoaderArgs) {
  return withClientCache(request.url, serverLoader);
}

export function meta() {
  return pageMeta({
    title: "火箭球队采访 · 近10场赛前赛后原声",
    description: `${SITE.name} 火箭球队采访专栏：收录最近 10 场比赛的赛后新闻发布会、更衣室发言与随队采访原声。`,
    path: "/videos",
  });
}

export function headers() {
  return { "Cache-Control": "public, max-age=60, s-maxage=300, stale-while-revalidate=600" };
}

function pageHref(params: URLSearchParams, page: number) {
  const sp = new URLSearchParams(params);
  if (page <= 1) sp.delete("page");
  else sp.set("page", String(page));
  const s = sp.toString();
  return s ? `/videos?${s}` : "/videos";
}

function extractDraftRank(title: string): number {
  const m = title.match(/#(\d{1,2})\b/) || title.match(/第\s*(\d{1,2})\s*期/);
  return m ? Number.parseInt(m[1], 10) : 99;
}

function extractDraftPos(title: string, summary?: string): string | null {
  const text = `${title} ${summary || ""}`;
  if (/\bPG\b|控卫|组织后卫/.test(text)) return "PG";
  if (/\bSG\b|分卫|得分后卫/.test(text)) return "SG";
  if (/\bSF\b|小前锋/.test(text)) return "SF";
  if (/\bPF\b|大前锋/.test(text)) return "PF";
  if (/\bC\b|中锋/.test(text)) return "C";
  return null;
}

export default function VideosPage() {
  const { data, tab } = useLoaderData<typeof loader>();
  const [params] = useSearchParams();
  const navigation = useNavigation();
  const busy = navigation.state === "loading" && navigation.location?.pathname === "/videos";

  const [pos, setPos] = useState<"all" | "PG" | "SG" | "SF" | "PF" | "C">("all");

  const displayItems = useMemo(() => {
    if (tab !== "draft") return data.items;
    const filtered = data.items.filter((item: any) => {
      const itemPos = extractDraftPos(item.title || "", item.summary || item.excerpt || "");
      if (pos !== "all" && itemPos !== pos) return false;
      return true;
    });
    return [...filtered].sort((a: any, b: any) => extractDraftRank(a.title || "") - extractDraftRank(b.title || ""));
  }, [data.items, tab, pos]);

  return (
    <div className="pb-10">
      {/* Desktop Header */}
      <div className="hidden lg:block pt-6 pb-0 border-b border-line-soft">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-3xl font-black text-ink tracking-tight">
              {tab === "draft" ? "2027 选秀观察" : "休斯敦火箭球队采访"}
            </h1>
            <p className="mt-1 text-[13.5px] text-ink-3">
              {tab === "draft"
                ? "2027 NBA 选秀前 20 热门新秀 YouTube 球探与实战集锦观察"
                : "滚动收录最近 10 场比赛的赛后发布会、更衣室原声与随队采访"}
            </p>
          </div>
          <div className="text-[13px] text-ink-4">
            <span>共收录 <span className="font-bold text-accent num">{data.total}</span> 条视频</span>
          </div>
        </div>
        <div className="mt-4 flex items-center gap-6">
          <Link
            to="/videos"
            prefetch="intent"
            className={`relative pb-2.5 text-[14px] transition-colors ${tab === "interviews" ? "font-bold text-ink" : "font-medium text-ink-3 hover:text-ink"}`}
          >
            球队采访
            {tab === "interviews" && (
              <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-5 h-[2.5px] rounded-full bg-accent" />
            )}
          </Link>
          <Link
            to="/videos?tab=draft"
            prefetch="intent"
            className={`relative pb-2.5 text-[14px] transition-colors ${tab === "draft" ? "font-bold text-ink" : "font-medium text-ink-3 hover:text-ink"}`}
          >
            选秀观察
            {tab === "draft" && (
              <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-5 h-[2.5px] rounded-full bg-accent" />
            )}
          </Link>
        </div>
      </div>

      {/* Mobile Sticky App Header */}
      <div className="lg:hidden sticky top-0 z-30 -mx-4 px-4 pt-3 pb-0 bg-bg/95 backdrop-blur-md border-b border-line-soft">
        <div className="flex items-center justify-between h-8">
          <span className="font-black text-[18px] tracking-tight text-ink">视频</span>
          <span className="text-[12px] text-ink-4">{tab === "draft" ? "2027 选秀前 20" : "近 10 场球队采访"}</span>
        </div>
        <div className="mt-2 flex items-center gap-5">
          <Link
            to="/videos"
            prefetch="intent"
            className={`relative pb-2 text-[14px] transition-colors ${tab === "interviews" ? "font-bold text-ink" : "font-medium text-ink-3"}`}
          >
            球队采访
            {tab === "interviews" && (
              <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-5 h-[2.5px] rounded-full bg-accent" />
            )}
          </Link>
          <Link
            to="/videos?tab=draft"
            prefetch="intent"
            className={`relative pb-2 text-[14px] transition-colors ${tab === "draft" ? "font-bold text-ink" : "font-medium text-ink-3"}`}
          >
            选秀观察
            {tab === "draft" && (
              <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-5 h-[2.5px] rounded-full bg-accent" />
            )}
          </Link>
        </div>
      </div>

      {tab === "draft" && (
        <div className="mt-3 lg:mt-4 pb-3 border-b border-line-soft">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ["all", "全部"],
                ["PG", "控卫"],
                ["SG", "分卫"],
                ["SF", "小前锋"],
                ["PF", "大前锋"],
                ["C", "中锋"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setPos(key)}
                className={`px-2.5 py-1 rounded-full text-[12px] whitespace-nowrap border transition-colors ${
                  pos === key
                    ? "bg-ink text-bg border-ink font-medium"
                    : "bg-bg text-ink-3 border-line-soft hover:text-ink"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className={`mt-1 lg:mt-6 transition-opacity duration-200 ${busy ? "opacity-50" : ""}`}>
        {displayItems.length === 0 ? (
          <div className="card mt-4 p-8 text-center">
            <EmptyState title={tab === "draft" ? "暂时没有符合条件的选秀观察视频" : "暂时没有球队采访视频"}>
              {tab === "draft"
                ? "试试切换其他顺位或位置筛选条件。"
                : "正在同步最近 10 场比赛的球队采访原声，请稍后再试。"}
            </EmptyState>
          </div>
        ) : (
          <DayList items={displayItems} showTags={true} />
        )}
      </div>

      <Pagination page={data.page} pageCount={data.pageCount} href={(p) => pageHref(params, p)} />
    </div>
  );
}
