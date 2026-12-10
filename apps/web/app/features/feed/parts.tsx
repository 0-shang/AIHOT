// Small building blocks shared by feed items, detail pages and lists.
import { useState } from "react";
import type { FeedItemSummary, MediaView } from "@aihot/contracts/site";
import { IconBookmark } from "../../components/icons";
import { SourceAvatar } from "../../components/ui/SourceAvatar";
import { Lightbox } from "../../components/ui/Lightbox";
import { VideoModal } from "../../components/ui/VideoModal";
import { toggleStar, useIsStarred } from "../../lib/local-state";
import { shortSourceName } from "../../lib/format";

/** "IT之家（RSS）" or, for X, avatar + display name + @handle. Resolves aggregator name to specific source. */
export function SourceLine({ item, avatarSize = 16, className = "" }: { item: Pick<FeedItemSummary, "source" | "x" | "channel"> & { url?: string; links?: { original: string } }; avatarSize?: number; className?: string }) {
  if (item.channel === "x" && item.x) {
    return (
      <span className={`flex min-w-0 items-center gap-1.5 ${className}`}>
        <SourceAvatar name={item.x.authorName} avatarUrl={item.x.avatarUrl} avatarSrcSet={item.x.avatarSrcSet} size={avatarSize} />
        <span className="truncate text-ink-3">{item.x.authorName}</span>
        <span className="hidden shrink-0 text-ink-4 min-[400px]:inline">@{item.x.handle}</span>
      </span>
    );
  }
  const originalUrl = item.url ?? item.links?.original;
  const displayName = shortSourceName(item.source.name, originalUrl);
  return <span className={`min-w-0 truncate ${className}`}>{displayName}</span>;
}

function MediaThumbItem({
  m,
  shownCount,
  onImageClick,
  onVideoClick,
}: {
  m: MediaView;
  shownCount: number;
  onImageClick: () => void;
  onVideoClick: () => void;
}) {
  const [imgError, setImgError] = useState(false);
  const [triedFallback, setTriedFallback] = useState(false);
  const isClickableVideo = m.kind === "video" && !!m.videoUrl;
  const isClickableImage = m.kind === "image";
  const isClickable = isClickableImage || isClickableVideo;
  const Wrapper = isClickable ? "button" : "span";

  const primarySrc = m.poster ?? m.url;
  const fallbackSrc = (m.poster && m.url && m.poster !== m.url) ? m.url : null;

  return (
    <Wrapper
      {...(isClickableImage ? {
        type: "button" as const,
        "aria-label": `查看图片${m.alt ? `：${m.alt}` : ""}`,
        onClick: (e: React.MouseEvent) => {
          e.preventDefault();
          e.stopPropagation();
          onImageClick();
        }
      } : isClickableVideo ? {
        type: "button" as const,
        "aria-label": "在当前页面播放视频",
        onClick: (e: React.MouseEvent) => {
          e.preventDefault();
          e.stopPropagation();
          onVideoClick();
        }
      } : {})}
      className={`relative ${isClickable ? "z-10 cursor-pointer" : ""} ${isClickableImage ? "cursor-zoom-in" : ""} shrink-0 overflow-hidden rounded-control border border-line-soft bg-bg-sunk ${shownCount === 1 ? "max-w-[240px]" : "w-[112px]"}`}
    >
      {!imgError ? (
        <img
          src={triedFallback && fallbackSrc ? fallbackSrc : primarySrc}
          srcSet={triedFallback ? undefined : m.srcSet}
          sizes={shownCount === 1 ? `${m.width && m.height ? Math.min(240, Math.ceil(112 * m.width / m.height)) : 240}px` : "112px"}
          width={m.width ?? undefined}
          height={m.height ?? undefined}
          alt={m.alt ?? ""}
          loading="lazy"
          decoding="async"
          fetchPriority="low"
          onError={() => {
            if (!triedFallback && fallbackSrc) {
              setTriedFallback(true);
            } else {
              setImgError(true);
            }
          }}
          className={`h-[112px] object-cover ${shownCount === 1 ? "w-auto max-w-[240px]" : "w-[112px]"}`}
        />
      ) : (
        /* 优雅的兜底卡片：杜绝黑块，呈现深色质感火箭背景与提示 */
        <div className={`flex h-[112px] flex-col items-center justify-center bg-gradient-to-br from-slate-900 via-neutral-900 to-red-950/40 p-2 text-center select-none ${shownCount === 1 ? "w-[200px]" : "w-[112px]"}`}>
          <div className="size-6 text-[#CE1141]/80 mb-1 opacity-75">
            <svg viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 14H9v-2h2v2zm0-4H9V7h2v5z"/>
            </svg>
          </div>
          <span className="text-[10px] text-ink-3">视频内容</span>
        </div>
      )}

      {m.kind === "video" && (
        <span className="absolute inset-0 grid place-items-center bg-black/20 transition-colors hover:bg-black/30" aria-hidden="true">
          <span className="grid size-9 place-items-center rounded-full bg-red-600/90 text-white shadow-md ring-1 ring-white/30 backdrop-blur-xs transition-transform hover:scale-105">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" className="ml-0.5">
              <path d="M7 4.5v15a1 1 0 001.5.87l13-7.5a1 1 0 000-1.74l-13-7.5A1 1 0 007 4.5z" />
            </svg>
          </span>
        </span>
      )}
    </Wrapper>
  );
}

/** Up to four media thumbnails, kept small in lists (the detail page shows them larger). Videos are stills. */
export function MediaThumbs({ media, className = "" }: { media: MediaView[]; className?: string }) {
  const [index, setIndex] = useState<number | null>(null);
  const [playingVideoUrl, setPlayingVideoUrl] = useState<string | null>(null);
  const [modalVideo, setModalVideo] = useState<{ url: string; poster?: string } | null>(null);
  const images = media.filter((m) => m.kind === "image").map((m) => ({ src: m.fullUrl ?? m.url, alt: m.alt }));
  const shown = media.slice(0, 4);
  if (shown.length === 0) return null;
  return (
    <>
    <div className={`flex gap-1.5 overflow-hidden ${className}`}>
      {shown.map((m, idx) => {
        const isClickableVideo = m.kind === "video" && !!m.videoUrl;
        const isPlaying = isClickableVideo && playingVideoUrl === m.videoUrl;

        if (isPlaying) {
          return (
            <div
              key={m.url || idx}
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
              className="relative z-10 overflow-hidden rounded-control border border-line-soft bg-black w-[280px] max-w-full group"
            >
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setModalVideo({ url: m.videoUrl!, poster: m.poster ?? m.url });
                }}
                className="absolute top-2 right-2 z-20 grid size-7 place-items-center rounded-full bg-black/75 text-white hover:bg-black/95 ring-1 ring-white/30 backdrop-blur-sm shadow-md transition-transform active:scale-90"
                title="大屏全屏播放"
                aria-label="大屏全屏播放"
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="15 3 21 3 21 9" />
                  <polyline points="9 21 3 21 3 15" />
                  <line x1="21" y1="3" x2="14" y2="10" />
                  <line x1="3" y1="21" x2="10" y2="14" />
                </svg>
              </button>
              <video
                src={m.videoUrl!}
                poster={m.poster ?? m.url}
                controls
                controlsList="nofullscreen"
                autoPlay
                playsInline
                preload="auto"
                className="h-[160px] w-full object-contain"
                onPlay={(e) => {
                  const v = e.currentTarget;
                  v.onfullscreenerror = () => {
                    setModalVideo({ url: m.videoUrl!, poster: m.poster ?? m.url });
                  };
                }}
                onDoubleClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setModalVideo({ url: m.videoUrl!, poster: m.poster ?? m.url });
                }}
              />
            </div>
          );
        }

        return (
          <MediaThumbItem
            key={m.url || idx}
            m={m}
            shownCount={shown.length}
            onImageClick={() => {
              setIndex(images.findIndex((image) => image.src === (m.fullUrl ?? m.url)));
            }}
            onVideoClick={() => {
              if (m.videoUrl?.includes("youtube.com") || m.videoUrl?.includes("youtu.be")) {
                setModalVideo({ url: m.videoUrl!, poster: m.poster ?? m.url });
              } else {
                setPlayingVideoUrl(m.videoUrl!);
              }
            }}
          />
        );
      })}
    </div>
    <Lightbox images={images} index={index} onIndex={setIndex} onClose={() => setIndex(null)} />
    <VideoModal
      open={!!modalVideo}
      videoUrl={modalVideo?.url ?? null}
      poster={modalVideo?.poster}
      onClose={() => setModalVideo(null)}
    />
    </>
  );
}

/** Quoted line inside an X tweet: original text + translated excerpt. */
export function QuotedLine({ quoted }: { quoted: { authorName: string; handle: string; text: string; url?: string; translation?: string | null } }) {
  return (
    <div className="mt-2.5 rounded-control border border-line bg-surface-muted/50 p-2.5 text-[13px] leading-relaxed">
      <div className="flex items-center gap-1.5 font-medium text-ink-2">
        <span>{quoted.authorName}</span>
        <span className="text-ink-4">@{quoted.handle}</span>
      </div>
      <div className="mt-1 text-ink-2">{quoted.text}</div>
      {quoted.translation && (
        <div className="mt-1 text-ink-3 border-t border-line-soft pt-1">{quoted.translation}</div>
      )}
    </div>
  );
}

/** Bookmark toggle kept in this browser (收藏). */
export function StarButton({ item, size = 26, className = "" }: { item: Pick<FeedItemSummary, "id" | "title" | "summary" | "source" | "publishedAt" | "score" | "selected">; size?: number; className?: string }) {
  const starred = useIsStarred(item.id);
  const [pulse, setPulse] = useState(0);
  const on = starred;
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={on ? "取消收藏" : "收藏"}
      title={on ? "取消收藏" : "收藏"}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        const added = toggleStar({
          id: item.id, title: item.title, summary: item.summary, sourceName: item.source.name,
          publishedAt: item.publishedAt, score: item.score, aiSelected: item.selected,
        });
        if (added) setPulse((p) => p + 1);
      }}
      style={{ width: size, height: size }}
      className={`relative z-10 inline-flex shrink-0 items-center justify-center rounded-control transition-colors duration-150 ${on ? "text-accent" : "text-ink-4 hover:bg-bg-sunk hover:text-ink-2"} ${className}`}
    >
      <span key={pulse} className={`flex ${pulse ? "anim-bump" : ""}`}>
        <IconBookmark size={Math.round(size * 0.6)} filled={on} />
      </span>
    </button>
  );
}
