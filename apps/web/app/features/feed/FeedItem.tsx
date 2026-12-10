import { memo, useMemo, useState } from "react";
import { Link } from "react-router";
import { IntentLink } from "../../components/ui/IntentLink";
import type { GroupInfo, FeedItemSummary, TimelineFilters } from "@aihot/contracts/site";
import { CATEGORY_LABELS } from "@aihot/contracts/taxonomy";
import { MediaThumbs, SourceLine, StarButton } from "./parts";
import { GroupDevelopments, GroupSources, LatestDevelopment } from "./ReadingGroup";
import { QuotedLine } from "../item/QuotedPost";
import { beijingTime } from "../../lib/format";
import { PodcastCardPlayer } from "../podcast/PodcastPlayer";
import { getRealVideoId } from "./YouTubeVideoGrid";
import { VideoModal } from "../../components/ui/VideoModal";

export interface FeedItemProps {
  item: FeedItemSummary;
  group?: GroupInfo | null;
  filters?: TimelineFilters;
  read?: boolean;
  onOpen?: (id: string) => void;
  /** Show category and tags under the text (全部动态, topics, search). */
  showTags?: boolean;
}



function cleanSportsText(text?: string | null): string {
  if (!text) return "";
  return text
    .replace(/\[?&#8230;\]?/g, "...")
    .replace(/&#8217;/g, "'")
    .replace(/&#8216;/g, "'")
    .replace(/&#8220;/g, '"')
    .replace(/&#8221;/g, '"')
    .replace(/&#038;/g, "&")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .trim();
}

export const FeedItem = memo(function FeedItem({ item, group, filters, read = false, onOpen, showTags = false }: FeedItemProps) {
  const ytVideoId = getRealVideoId(item);
  const isVideo = item.category === "videos" || !!ytVideoId;
  const isX = item.channel === "x" && !!item.x;
  const isPodcast = !isVideo && (item.category === "podcasts" || !!item.podcast?.audioUrl || (!!item.url && item.url.includes("/episodes/")));
  const [modalVideo, setModalVideo] = useState<{ url: string; poster?: string } | null>(null);
  const open = () => onOpen?.(item.id);
  const showSources = !!group && (group.additionalSourceCount > 0 || (group.developmentCount <= 1 && group.reportCount > 1));
  const showDevelopments = !!group?.story && group.developmentCount > 1;

  // 清洗标题与正文
  const cleanTitle = useMemo(() => cleanSportsText(item.title), [item.title]);
  const cleanSummary = useMemo(() => cleanSportsText(item.summary), [item.summary]);

  // 清理并去重标签：彻底过滤掉后台机器分类标签
  const cleanTags = useMemo(() => {
    const rawTags = item.tags || [];
    const IGNORED = new Set([
      "非火箭/联盟其他", "视频专栏", "其他", "队记推文", "球队动态",
      "深度专栏", "交易流言", "赛程战报", "休斯敦火箭", "NBA", "NBA官方", "官方动态"
    ]);
    return Array.from(new Set(rawTags.map((t) => t.trim())))
      .filter((t) => t && !IGNORED.has(t) && t !== item.source.name)
      .slice(0, 4);
  }, [item.tags, item.source.name]);

  return (
    <article
      className="group/card relative min-w-0 -mx-4 px-4 py-4 bg-surface border-0 border-b border-line-soft lg:mx-0 lg:rounded-2xl lg:p-4.5 lg:border lg:border-line lg:shadow-xs lg:hover:border-[#CE1141]/40 lg:hover:shadow-md transition-all duration-200"
      data-item-id={item.id}
    >
      <header className="flex min-h-[22px] items-center gap-2 text-[12px] leading-none text-ink-4">
        <SourceLine item={item} className="font-bold text-ink-2" />

        {isPodcast && item.podcast?.author && (
          <span className="hidden sm:inline text-ink-4 text-[11.5px]">
            · {item.podcast.author}
          </span>
        )}

        {/* 移动端内联显示发布时间 */}
        <time dateTime={item.timelineAt} className="text-[11.5px] text-ink-4 font-mono lg:hidden">
          · {beijingTime(item.timelineAt)}
        </time>

        <span className="ml-auto flex shrink-0 items-center gap-2 pl-2">
          {item.score && item.score >= 85 ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-red-50 dark:bg-red-950/50 px-2 py-0.5 text-[10.5px] font-bold text-[#CE1141] ring-1 ring-[#CE1141]/25">
              <span className="size-1 rounded-full bg-[#CE1141]" />
              焦点
            </span>
          ) : null}
          <span className="-my-1 inline-flex">
            <StarButton item={item} />
          </span>
        </span>
      </header>

      {isPodcast ? (
        <div className="mt-2.5">
          <PodcastCardPlayer item={item} onOpen={open} />
        </div>
      ) : isX ? (
        <p className={`mt-2.5 whitespace-pre-line text-[14.5px] leading-[1.68] line-clamp-4 lg:text-[15.5px] lg:leading-[1.72] ${read ? "text-ink-4" : "font-normal text-ink"}`}>
          <IntentLink to={`/items/${item.id}`} onClick={open} className="after:absolute after:inset-0 after:content-[''] transition-colors hover:text-[#CE1141]">
            {cleanSummary || cleanTitle}
          </IntentLink>
        </p>
      ) : (
        <>
          <h3 className={`mt-2.5 text-[16px] font-extrabold leading-[1.45] tracking-tight transition-colors group-hover/card:text-[#CE1141] lg:text-[17.5px] lg:leading-[1.48] ${read ? "text-ink-4" : "text-ink"}`}>
            <IntentLink to={`/items/${item.id}`} onClick={open} className="after:absolute after:inset-0 after:content-['']">
              {cleanTitle}
            </IntentLink>
          </h3>
          {cleanSummary && (
            <p className="mt-2 line-clamp-2 text-[13.5px] leading-[1.65] text-ink-3 lg:mt-2.5 lg:line-clamp-3 lg:text-[14px] lg:leading-[1.7]">
              {cleanSummary}
            </p>
          )}
        </>
      )}

      {!isX && (ytVideoId || item.video?.directUrl || item.url?.includes("basketball-video.com") || item.tags?.includes("全场录像")) && (
        <div
          className="relative z-10 mt-3 aspect-video max-w-lg cursor-pointer overflow-hidden rounded-xl border border-line-soft bg-black shadow-xs transition-all duration-200 hover:border-[#CE1141]/50 hover:shadow-md group/yt"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const isExternalReplay = item.links?.original?.includes("basketball-video.com") || item.url?.includes("basketball-video.com") || item.tags?.includes("全场录像") || item.title?.includes("全场录像");
            if (isExternalReplay) {
              const extUrl = item.links?.original || item.url;
              if (extUrl) {
                window.open(extUrl, "_blank", "noopener,noreferrer");
                return;
              }
            }
            const playUrl = item.video?.directUrl || item.video?.videoUrl || item.links?.original || item.url || (ytVideoId ? `https://www.youtube.com/watch?v=${ytVideoId}` : "");
            const poster = item.video?.poster || (ytVideoId ? `https://i.ytimg.com/vi/${ytVideoId}/hqdefault.jpg` : null);
            setModalVideo({ url: playUrl, poster: poster ?? undefined });
          }}
        >
          <img
            src={item.video?.poster || (ytVideoId ? `https://i.ytimg.com/vi/${ytVideoId}/hqdefault.jpg` : "/splash.png")}
            onError={(e) => { (e.currentTarget as HTMLImageElement).src = "/splash.png"; }}
            alt={cleanTitle}
            loading="lazy"
            className="size-full object-cover transition-transform duration-300 group-hover/yt:scale-105"
          />
          <span className="absolute inset-0 grid place-items-center bg-black/25 transition-colors group-hover/yt:bg-black/35">
            <span className="grid size-12 place-items-center rounded-2xl bg-red-600/95 text-white shadow-lg transition-transform duration-200 group-hover/yt:scale-110">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" className="ml-0.5">
                <path d="M8 5v14l11-7z" />
              </svg>
            </span>
          </span>
          {(item.links?.original?.includes("basketball-video.com") || item.url?.includes("basketball-video.com") || item.tags?.includes("全场录像") || item.title?.includes("全场录像")) ? (
            <span className="absolute bottom-2 right-2 flex items-center gap-1.5 rounded-md bg-blue-600/95 px-2 py-0.5 font-sans text-[11px] font-bold text-white shadow-sm backdrop-blur-xs">
              <span>🎬 全场录像直达 ↗</span>
            </span>
          ) : !item.video?.directUrl ? (
            <span className="absolute bottom-2 right-2 rounded-md bg-black/80 px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-white backdrop-blur-xs">
              YouTube 视频
            </span>
          ) : null}
        </div>
      )}

      {isX && item.x!.media.length > 0 && <MediaThumbs media={item.x!.media} className="mt-3" />}
      {isX && item.x!.quoted?.text && <QuotedLine quoted={item.x!.quoted} />}

      {!isPodcast && cleanTags.length > 0 && (
        <div className="relative z-10 mt-3 flex flex-wrap items-center gap-1.5">
          {cleanTags.map((t) => (
            <Link
              key={t}
              to={`/all?tag=${encodeURIComponent(t)}`}
              className="inline-flex items-center rounded-full bg-slate-100 dark:bg-slate-800/80 px-2.5 py-0.5 text-[11px] font-medium text-ink-3 transition-colors hover:bg-slate-200 dark:hover:bg-slate-700 hover:text-ink"
            >
              {t}
            </Link>
          ))}
        </div>
      )}

      {group && <LatestDevelopment group={group} />}
      {(showSources || showDevelopments) && (
        <div className="mt-2.5 flex flex-wrap items-start gap-x-4 gap-y-1">
          {showSources && <GroupSources group={group!} filters={filters} parentId={item.id} />}
          {showDevelopments && <GroupDevelopments group={{ ...group!, story: group!.story! }} filters={filters} parentId={item.id} />}
        </div>
      )}

      <VideoModal
        open={!!modalVideo}
        videoUrl={modalVideo?.url ?? null}
        poster={modalVideo?.poster}
        onClose={() => setModalVideo(null)}
      />
    </article>
  );
});
