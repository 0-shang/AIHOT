import { useLayoutEffect, useRef, type MouseEvent, type ReactNode } from "react";
import { Link, useRevalidator } from "react-router";
import { IntentLink } from "./IntentLink";
import { useEntrance } from "../../lib/hydration";
import { markForceRefresh } from "../../lib/client-cache";

function handleActiveTabRefresh(
  e: MouseEvent,
  on: boolean,
  revalidator: ReturnType<typeof useRevalidator>,
) {
  if (!on) return;
  e.preventDefault();
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  markForceRefresh();
  window.dispatchEvent(new CustomEvent("app-refresh"));
  revalidator.revalidate();
}

/** Where each switch's thumb sat when it last left, relative to its track. */
const thumbs = new Map<string, { left: number; width: number; at: number }>();

function placeOf(el: HTMLElement) {
  const tab = el.parentElement!.getBoundingClientRect();
  const track = el.closest("[data-pill-track]")?.getBoundingClientRect();
  return { left: tab.left - (track?.left ?? 0), width: tab.width, at: Date.now() };
}

/**
 * The white thumb inside the chosen option. It is rendered in place (so it is right without
 * JavaScript) and, when the choice moves, glides over from where the previous thumb was.
 */
function Thumb({ id }: { id: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const entrance = useEntrance();
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const now = placeOf(el);
    const prev = thumbs.get(id);
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (entrance && !reduce && prev && now.at - prev.at < 1000 && (prev.left !== now.left || prev.width !== now.width) && el.animate) {
      el.animate(
        [{ transform: `translateX(${prev.left - now.left}px)`, width: `${prev.width}px` }, { transform: "translateX(0)", width: `${now.width}px` }],
        { duration: 300, easing: "cubic-bezier(0.25, 1, 0.5, 1)" },
      );
    }
    return () => {
      thumbs.set(id, placeOf(el));
    };
  }, [id, entrance]);
  return <span ref={ref} className="absolute inset-0 rounded-full bg-surface shadow-xs ring-1 ring-[#CE1141]/25 dark:ring-white/10 dark:bg-raised" />;
}

export interface TabItem {
  key: string;
  label: ReactNode;
  /** Link target; tabs without one call onSelect. */
  to?: string;
  prefetch?: "intent";
  replace?: boolean;
  count?: number | null;
}

const SIZES = {
  md: "h-9 px-4 text-[14px]",
  sm: "h-8 px-3.5 text-[13px]",
  xs: "h-7 px-3 text-[12.5px]",
} as const;

/**
 * The site's one switch control: a grey pill track with a white thumb that glides to the chosen
 * option. Boards, categories, sources, report kinds, page sections and language all use it, so every
 * switch looks and moves the same. Scrolls sideways when it runs out of room; `fill` spreads the
 * options evenly across the available width.
 */
export function PillTabs({
  items, active, onSelect, layoutId, size = "md", label, fill = false, className = "",
}: {
  items: TabItem[];
  active: string;
  onSelect?: (key: string) => void;
  /** Unique per control on a page, for the gliding thumb. */
  layoutId: string;
  size?: keyof typeof SIZES;
  label?: string;
  fill?: boolean;
  className?: string;
}) {
  const revalidator = useRevalidator();
  const links = items.some((t) => t.to);
  const Track = links ? "nav" : "div";
  return (
    <div className={`scrollbar-none max-w-full overflow-x-auto ${fill ? "w-full" : ""} ${className}`}>
      <Track
        data-pill-track=""
        aria-label={label}
        role={links ? undefined : "tablist"}
        className={`${fill ? "grid w-full" : "inline-flex w-max"} gap-0.5 rounded-full bg-bg-sunk p-[3px] ring-1 ring-inset ring-line-soft dark:bg-bg-muted/60`}
        style={fill ? { gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` } : undefined}
      >
        {items.map((t) => {
          const on = t.key === active;
          const inner = (
            <>
              {on && <Thumb id={layoutId} />}
              <span className="relative inline-flex items-center gap-1">
                {t.label}
                {t.count !== undefined && t.count !== null && <span className={`num text-[0.86em] font-normal ${on ? "text-ink-3" : "text-ink-4"}`}>{t.count}</span>}
              </span>
            </>
          );
          const cls = `relative inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap rounded-full outline-offset-1 transition-all duration-150 active:scale-[0.98] ${SIZES[size]} ${on ? "text-[#CE1141] dark:text-[#ff3864] font-extrabold" : "text-ink-3 hover:text-ink font-semibold"}`;
          const TabLink = t.prefetch === "intent" ? IntentLink : Link;
          return t.to ? (
            <TabLink
              key={t.key}
              to={t.to}
              replace={t.replace}
              preventScrollReset
              aria-current={on ? "page" : undefined}
              onClick={(e) => handleActiveTabRefresh(e, on, revalidator)}
              className={cls}
            >
              {inner}
            </TabLink>
          ) : (
            <button key={t.key} type="button" role="tab" aria-selected={on} onClick={() => onSelect?.(t.key)} className={cls}>
              {inner}
            </button>
          );
        })}
      </Track>
    </div>
  );
}

/**
 * Editorial Underline Tabs: Pure typography with Houston Crimson bottom indicator.
 * No enclosing chunky pill background. Clean, breathable, modern sports magazine style.
 */
export function UnderlineTabs({
  items,
  active,
  layoutId,
  label,
  className = "",
}: {
  items: TabItem[];
  active: string;
  layoutId?: string;
  label?: string;
  className?: string;
}) {
  const revalidator = useRevalidator();
  const links = items.some((t) => t.to);
  const Track = links ? "nav" : "div";

  return (
    <div className={`scrollbar-none max-w-full overflow-x-auto ${className}`}>
      <Track
        aria-label={label}
        className="flex items-center gap-6 w-full"
      >
        {items.map((t) => {
          const on = t.key === active;
          const TabLink = t.prefetch === "intent" ? IntentLink : Link;
          const content = (
            <span className="relative flex flex-col items-center pt-2 pb-2.5 transition-colors">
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
            </span>
          );

          return t.to ? (
            <TabLink
              key={t.key}
              to={t.to}
              replace={t.replace}
              prefetch={t.prefetch}
              preventScrollReset
              aria-current={on ? "page" : undefined}
              onClick={(e) => handleActiveTabRefresh(e, on, revalidator)}
              className="shrink-0 outline-none active:scale-95 transition-transform"
            >
              {content}
            </TabLink>
          ) : (
            <button
              key={t.key}
              type="button"
              className="shrink-0 outline-none"
            >
              {content}
            </button>
          );
        })}
      </Track>
    </div>
  );
}
