import { useEffect, useRef, useState } from "react";
import { IconArrowUp } from "../icons";
import { markForceRefresh } from "../../lib/client-cache";

function BasketballIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} fill="none" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <radialGradient id="bball-glow" cx="35%" cy="30%" r="70%">
          <stop offset="0%" stopColor="#FA7942" />
          <stop offset="100%" stopColor="#C93F12" />
        </radialGradient>
      </defs>
      <circle cx="16" cy="16" r="14" fill="url(#bball-glow)" stroke="#1A1A1A" strokeWidth="1.5" />
      <line x1="2" y1="16" x2="30" y2="16" stroke="#1A1A1A" strokeWidth="1.5" strokeLinecap="round" />
      <line x1="16" y1="2" x2="16" y2="30" stroke="#1A1A1A" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M 6.1 6.1 C 12 11 12 21 6.1 25.9" stroke="#1A1A1A" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M 25.9 6.1 C 20 11 20 21 25.9 25.9" stroke="#1A1A1A" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/** Basketball rolling loading indicator when switching tabs/routes or refreshing */
export function NavigationProgress({ active }: { active: boolean }) {
  const [visible, setVisible] = useState(false);
  const showTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const onAppRefresh = () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      setVisible(true);
      hideTimerRef.current = setTimeout(() => setVisible(false), 700);
    };
    window.addEventListener("app-refresh", onAppRefresh);
    return () => window.removeEventListener("app-refresh", onAppRefresh);
  }, []);

  useEffect(() => {
    if (active) {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      // Only show if loading takes longer than 150ms (avoids flashing on instant cache hits)
      showTimerRef.current = setTimeout(() => {
        setVisible(true);
      }, 150);
    } else {
      if (showTimerRef.current) clearTimeout(showTimerRef.current);
      if (visible) {
        hideTimerRef.current = setTimeout(() => {
          setVisible(false);
        }, 250);
      }
    }
    return () => {
      if (showTimerRef.current) clearTimeout(showTimerRef.current);
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    };
  }, [active, visible]);

  return (
    <div
      aria-hidden={!visible}
      className={`pointer-events-none fixed top-[max(20px,calc(env(safe-area-inset-top)+14px))] left-1/2 -translate-x-1/2 z-[999] flex items-center gap-2 rounded-full border border-line bg-surface/95 px-3.5 py-1.5 shadow-[0_8px_30px_rgb(0,0,0,0.3)] backdrop-blur-md transition-all duration-200 ${
        visible ? "translate-y-0 opacity-100 scale-100" : "-translate-y-3 opacity-0 scale-95 pointer-events-none"
      }`}
    >
      <div className="size-5 shrink-0 animate-spin" style={{ animationDuration: "0.75s" }}>
        <BasketballIcon className="size-full" />
      </div>
      <span className="text-[12px] font-medium text-ink-2 select-none tracking-wide">加载中...</span>
    </div>
  );
}

/** Mobile-only pull-to-refresh gesture at the top of the viewport. */
export function PullToRefresh({ onRefresh }: { onRefresh: () => void }) {
  const [pullY, setPullY] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const startYRef = useRef<number | null>(null);
  const pullingRef = useRef(false);
  const threshold = 56;

  useEffect(() => {
    const onTouchStart = (e: TouchEvent) => {
      if (window.innerWidth >= 1024 || window.scrollY > 2 || refreshing) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, video, [data-no-ptr], [role='dialog'], .fixed.inset-0")) return;
      startYRef.current = e.touches[0]?.clientY ?? null;
      pullingRef.current = false;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (startYRef.current === null || refreshing) return;
      if (window.scrollY > 2) {
        startYRef.current = null;
        setPullY(0);
        return;
      }
      const dy = (e.touches[0]?.clientY ?? 0) - startYRef.current;
      if (dy > 8) {
        pullingRef.current = true;
        // Rubber-band damping
        const damped = Math.min(82, Math.pow(dy - 8, 0.82));
        setPullY(damped);
      } else if (pullingRef.current && dy <= 0) {
        setPullY(0);
      }
    };

    const onTouchEnd = () => {
      if (startYRef.current === null) return;
      startYRef.current = null;
      if (!pullingRef.current) return;
      pullingRef.current = false;
      setPullY((current) => {
        if (current >= threshold) {
          setRefreshing(true);
          markForceRefresh();
          onRefresh();
          setTimeout(() => {
            setRefreshing(false);
            setPullY(0);
          }, 650);
          return 48;
        }
        return 0;
      });
    };

    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("touchcancel", onTouchEnd, { passive: true });
    return () => {
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [onRefresh, refreshing]);

  if (pullY <= 0 && !refreshing) return null;
  const ready = pullY >= threshold;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-x-0 top-0 z-[998] flex justify-center lg:hidden"
      style={{ transform: `translateY(${Math.max(10, pullY - 8)}px)`, transition: pullingRef.current ? "none" : "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)" }}
    >
      <div className="flex items-center gap-2 rounded-full border border-line bg-surface/95 px-3.5 py-1.5 shadow-md backdrop-blur-md">
        <div
          className={`size-4 shrink-0 ${refreshing ? "animate-spin" : ""}`}
          style={!refreshing ? { transform: `rotate(${pullY * 4}deg)` } : { animationDuration: "0.7s" }}
        >
          <BasketballIcon className="size-full" />
        </div>
        <span className="text-[11.5px] font-semibold text-ink-2">
          {refreshing ? "正在刷新..." : ready ? "松手立即刷新" : "下拉刷新"}
        </span>
      </div>
    </div>
  );
}

/** Round "back to top" button once the reader has scrolled a screen or so. */
export function BackToTop() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const onScroll = () => setShown(window.scrollY > window.innerHeight * 1.2);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return (
    <button
      type="button"
      aria-label="回到顶部"
      onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })}
      className={`fixed bottom-[calc(70px+env(safe-area-inset-bottom))] right-4 z-30 flex size-11 items-center justify-center rounded-full border border-line bg-surface text-ink-2 shadow-[var(--shadow-soft)] transition-all duration-200 hover:text-ink lg:bottom-6 lg:right-6 ${
        shown ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-2 opacity-0"
      }`}
    >
      <IconArrowUp size={18} />
    </button>
  );
}
