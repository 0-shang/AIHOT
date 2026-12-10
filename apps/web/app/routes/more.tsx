import { SITE } from "@aihot/industry/site";
import { FEATURES } from "@aihot/industry/features";
import type { ReactNode } from "react";
import { Link, useRouteLoaderData } from "react-router";
import type { loader as rootLoader } from "../root";
import { useChangelogDot } from "../components/shell/Sidebar";
import { pageMeta } from "../lib/seo";
import { ThemeSwitch } from "../components/shell/ThemeSwitch";
import { MyAccountCard } from "../features/community/AuthModal";
import { IconApps, IconBookmark, IconChart, IconChevronRight, IconCoffee, IconFlame, IconGrid, IconHeart, IconHistory, IconMessage, IconMoon, IconPlug } from "../components/icons";

/** Shared caches may keep this page for five minutes. */
export function headers() {
  return { "Cache-Control": "public, max-age=0, s-maxage=300, stale-while-revalidate=600" };
}

export function meta() {
  return pageMeta({ title: "我的", path: "/more", noindex: true });
}

type Row = { to: string; label: string; icon: ReactNode };

const GROUPS: Array<{ title: string; rows: Row[] }> = [
  {
    title: "应用",
    rows: [
      { to: "/install", label: "安装APP", icon: <IconApps size={18} /> },
      { to: "/starred", label: "我的收藏", icon: <IconBookmark size={18} /> },
    ],
  },
  {
    title: "关于与反馈",
    rows: [
      { to: "/about", label: `关于 ${SITE.name}`, icon: <IconHeart size={18} /> },
      { to: "/feedback", label: "意见反馈", icon: <IconMessage size={18} /> },
      { to: "/sponsor", label: "支持本站", icon: <IconCoffee size={18} /> },
    ],
  },
];

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="-mx-4 border-b border-line-soft lg:mx-0 lg:rounded-2xl lg:border lg:border-line lg:bg-surface lg:overflow-hidden">
      <div className="px-4 pb-1.5 pt-3.5 text-[11.5px] font-semibold uppercase tracking-wider text-ink-4">{title}</div>
      <ul className="divide-y divide-line-soft">{children}</ul>
    </section>
  );
}

export default function MorePage() {
  const root = useRouteLoaderData<typeof rootLoader>("root");
  const changelogDot = useChangelogDot(root?.changelogVersion ?? null);
  return (
    <div className="pb-8 lg:mx-auto lg:max-w-[var(--page-max-reading)]">
      {/* 移动端统一吸顶顶栏（与动态/播客/数据完全对齐） */}
      <div className="lg:hidden sticky top-0 z-30 -mx-4 mb-1 flex items-center justify-between border-b border-line-soft bg-bg/95 px-4 py-3 backdrop-blur-md">
        <span className="text-[18px] font-black tracking-tight text-ink">我的</span>
        <span className="text-[11.5px] font-medium text-ink-4">{SITE.name}</span>
      </div>
      <h1 className="hidden lg:block pb-4 pt-1 text-[22px] font-bold text-ink">我的</h1>
      <div className="my-3">
        <MyAccountCard />
      </div>
      <div className="space-y-1 lg:grid lg:grid-cols-2 lg:items-start lg:gap-4 lg:space-y-0 2xl:grid-cols-3">
        {GROUPS.map((g) => (
          <Group key={g.title} title={g.title}>
            {g.rows.map((r) => (
              <li key={r.to}>
                <Link to={r.to} className="flex h-[50px] items-center gap-3 px-4 text-[15px] font-medium text-ink transition-colors active:bg-bg-sunk lg:hover:bg-bg-sunk">
                  <span className="text-ink-3">{r.icon}</span>
                  <span className="flex flex-1 items-center gap-2">{r.label}{r.to === "/changelog" && changelogDot && <span className="size-1.5 rounded-full bg-hot" aria-label="有新的更新" />}</span>
                  <IconChevronRight size={16} className="text-ink-4" />
                </Link>
              </li>
            ))}
            {g.title === "关于与反馈" && (
              <li className="flex h-[58px] items-center gap-3 px-4 text-[15px] font-medium text-ink">
                <span className="text-ink-3">
                  <IconMoon size={18} />
                </span>
                <span className="flex-1">外观深色模式</span>
                <ThemeSwitch className="w-[124px]" />
              </li>
            )}
          </Group>
        ))}
      </div>
      <div className="mt-5 flex flex-wrap justify-center gap-x-4 gap-y-1 text-[12px] text-ink-4">
        <Link to="/terms" className="hover:text-ink-2">使用规则</Link>
        <Link to="/privacy" className="hover:text-ink-2">隐私说明</Link>
        <a href="/feed.xml" className="hover:text-ink-2">RSS</a>
        {SITE.icp && <a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer" className="hover:text-ink-2">{SITE.icp}</a>}
      </div>
    </div>
  );
}
