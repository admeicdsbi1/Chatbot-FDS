"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Box, ClipboardList, Cpu, GraduationCap, Home, Library, LogIn, LogOut, Menu, MessageSquare, Monitor, Moon,
  ChevronDown, FilePenLine, MoreHorizontal, ShieldCheck, Sun, Wrench, X,
} from "lucide-react";
import { NidaanMark, TricolourRule, Wordmark } from "@/components/brand/Brand";
import { getSession, logout, type Session } from "@/lib/nidaan/api";
import { applyTheme, loadTheme } from "@/lib/storage";
import type { Theme } from "@/lib/types";
import { S } from "@/lib/nidaan/strings";

const N = S.nav;
type Item = { href: string; label: string; icon: typeof Home; external?: boolean };
const ITEMS: Item[] = [
  { href: "/", label: N.home, icon: Home },
  { href: "/ask", label: N.ask, icon: MessageSquare },
  { href: "/troubleshoot", label: N.troubleshoot, icon: Wrench },
  { href: "/simulator", label: N.practice, icon: GraduationCap },
  { href: "/cases", label: N.cases, icon: ClipboardList },
  { href: "/cai", label: N.cai, icon: FilePenLine },
  { href: "/parts", label: N.components, icon: Cpu },
  { href: "/viewer/coach.html", label: N.coach3d, icon: Box, external: true },
  { href: "/ask?library=1", label: N.library, icon: Library },
];
const TABS = [ITEMS[0], { ...ITEMS[1] }, { ...ITEMS[2], label: N.fix }, ITEMS[3]];

const THEMES: Theme[] = ["dark", "light", "system"];
const THEME_ICON = { dark: Moon, light: Sun, system: Monitor };

function ThemeButton() {
  const [t, setT] = useState<Theme>("dark");
  useEffect(() => setT(loadTheme()), []);   // the bootstrap in layout.tsx has already applied it
  const Icon = THEME_ICON[t];
  return (
    <button type="button" aria-label={N.theme[t]} title={N.theme[t]} data-theme-button={t}
      onClick={() => { const n = THEMES[(THEMES.indexOf(t) + 1) % THEMES.length]; setT(n); applyTheme(n); }}
      className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-line/15 text-ink-dim transition hover:border-glow/50 hover:text-glow active:scale-95">
      <Icon size={17} aria-hidden />
    </button>
  );
}

/** A link of the bar. Inside the app the next page opens without loading everything again; the 3D viewer is a page
    of its own, and a link to the page already open (Library, from the chat) loads it afresh. */
function Go({ href, ...rest }: React.ComponentPropsWithoutRef<"a"> & { href: string }) {
  const path = usePathname();
  return href.includes(".html") || href.split("?")[0] === path ? <a href={href} {...rest} /> : <Link href={href} {...rest} />;
}

const isOn = (path: string, href: string) =>
  href === "/" ? path === "/" : !href.includes("?") && !href.endsWith(".html") && path.startsWith(href);

/**
 * The one navigation of Nidaan. A top bar everywhere (the module links from `lg`); below `lg` a bottom tab
 * bar (Home, Ask, Fix, Practice, More) with glove-sized targets, except where the page keeps its own bottom
 * (the chat's question box): there `tabs={false}` and the page gives a menu button (`onMenu`).
 * On the desktop a "More" menu holds the admin links, and on a page that puts its own tools in the bar
 * (the chat) also the module links below `2xl` and the log in/out, so the bar never wraps.
 */
export default function NidaanNav({ session = null, tools, onMenu, tabs = true }: {
  session?: Session | null; tools?: React.ReactNode; onMenu?: () => void; tabs?: boolean;
}) {
  const path = usePathname() || "/";
  const [own, setOwn] = useState<Session | null>(null);
  const [more, setMore] = useState(false);
  const [menu, setMenu] = useState(false);
  useEffect(() => setOwn(getSession()), []);
  useEffect(() => {   // the desktop menu closes on Escape or a click elsewhere
    if (!menu) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !(e.target as Element).closest("[data-nav-menu]")) setMenu(false);
    };
    addEventListener("keydown", close); addEventListener("pointerdown", close);
    return () => { removeEventListener("keydown", close); removeEventListener("pointerdown", close); };
  }, [menu]);
  const compact = !!tools;
  const s = session ?? own;
  const admin = s?.role === "admin" ? [
    { href: "/admin/cases", label: S.admin, icon: ShieldCheck }, { href: "/review", label: S.rev.nav, icon: ShieldCheck },
  ] : [];
  const link = (on: boolean) => `flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[0.82rem] font-medium transition ${
    on ? "bg-glow/10 text-glow" : "text-ink-dim hover:bg-line/5 hover:text-ink"}`;
  const ext = (i: Item) => (i.external ? { target: "_blank", rel: "noopener" } : {});

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-line/10 bg-bg-base/80 pt-[env(safe-area-inset-top,0px)] backdrop-blur-xl print:hidden" data-nidaan-nav>
        <div className="mx-auto flex h-14 max-w-[96rem] items-center gap-2 px-3 sm:px-4">
          {onMenu && (
            <button type="button" onClick={onMenu} aria-label="Open navigation"
              className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-line/15 text-ink-dim transition hover:text-glow active:scale-95 lg:hidden">
              <Menu size={19} aria-hidden />
            </button>
          )}
          <Go href="/" className="flex shrink-0 items-center gap-2" aria-label={N.main}>
            <NidaanMark size={30} />
            <span className={onMenu ? "hidden sm:block" : ""}><Wordmark /></span>
          </Go>
          <nav aria-label={N.main} className={`ml-3 hidden items-center gap-0.5 ${compact ? "2xl:flex" : "lg:flex"}`}>
            {ITEMS.map((i) => <Go key={i.href} href={i.href} {...ext(i)} className={link(isOn(path, i.href))}
              aria-current={isOn(path, i.href) ? "page" : undefined}>{i.label}</Go>)}
          </nav>
          {(compact || admin.length > 0) && (
            <div className="relative hidden lg:block" data-nav-menu>
              <button type="button" onClick={() => setMenu(!menu)} aria-expanded={menu} aria-haspopup="menu"
                className={`${link(menu || admin.some((i) => isOn(path, i.href)))} ${compact ? "" : "ml-0.5"}`}>
                {compact ? <><Menu size={15} aria-hidden className="2xl:hidden" /><span className="2xl:hidden">{N.modules}</span><span className="hidden 2xl:inline">{N.more}</span></> : N.more}
                <ChevronDown size={14} aria-hidden className={`transition ${menu ? "rotate-180" : ""}`} />
              </button>
              {menu && (
                <ul role="menu" className="absolute left-0 top-full z-40 mt-1.5 min-w-[13rem] rounded-xl border border-line/15 bg-bg-panel p-1.5 shadow-rail">
                  {[...(compact ? ITEMS.map((i) => ({ ...i, wide: true })) : []), ...admin].map((i) => {
                    const Icon = i.icon, on = isOn(path, i.href);
                    return (
                      <li key={i.href} role="none" className={"wide" in i ? "2xl:hidden" : ""}>
                        <Go role="menuitem" href={i.href} {...ext(i as Item)} aria-current={on ? "page" : undefined}
                          className={`flex min-h-[40px] items-center gap-2 rounded-lg px-2.5 text-[0.84rem] font-medium ${on ? "bg-glow/10 text-glow" : "text-ink-dim hover:bg-line/5 hover:text-ink"}`}>
                          <Icon size={16} aria-hidden className="text-glow" /> {i.label}
                        </Go>
                      </li>
                    );
                  })}
                  {compact && (
                    <li role="none" className="mt-1 border-t border-line/10 pt-1">
                      {s ? (
                        <button type="button" role="menuitem" onClick={logout} className="flex min-h-[40px] w-full items-center gap-2 rounded-lg px-2.5 text-[0.84rem] font-medium text-ink-dim hover:bg-line/5 hover:text-ink">
                          <LogOut size={16} aria-hidden className="text-glow" /> {S.logout}</button>
                      ) : (
                        <Go role="menuitem" href={`/login?next=${encodeURIComponent(path)}`} className="flex min-h-[40px] items-center gap-2 rounded-lg px-2.5 text-[0.84rem] font-medium text-ink-dim hover:bg-line/5 hover:text-ink">
                          <LogIn size={16} aria-hidden className="text-glow" /> {N.login}</Go>
                      )}
                    </li>
                  )}
                </ul>
              )}
            </div>
          )}
          <span className="flex-1" />
          {tools}
          <ThemeButton />
          <span className={compact ? "hidden" : "hidden lg:block"}>
            {s ? (
              <button type="button" onClick={logout} className={link(false)}><LogOut size={15} aria-hidden /> {S.logout}</button>
            ) : (
              <Go href={`/login?next=${encodeURIComponent(path)}`} className={link(false)}><LogIn size={15} aria-hidden /> {N.login}</Go>
            )}
          </span>
        </div>
        <TricolourRule className="!h-px !rounded-none opacity-70" />
      </header>

      {tabs && (
        <nav aria-label={N.main} id="nidaan-tabs" data-nidaan-tabs
          className="fixed inset-x-0 bottom-0 z-30 border-t border-line/10 bg-bg-panel/95 pb-[env(safe-area-inset-bottom,0px)] backdrop-blur-xl lg:hidden print:hidden">
          <div className="mx-auto grid max-w-xl grid-cols-5">
            {TABS.map((i) => {
              const on = isOn(path, i.href), Icon = i.icon;
              return (
                <Go key={i.href} href={i.href} aria-current={on ? "page" : undefined}
                  className={`flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[0.68rem] font-semibold ${on ? "text-glow" : "text-ink-dim"}`}>
                  <Icon size={20} aria-hidden /> {i.label}
                </Go>
              );
            })}
            <button type="button" onClick={() => setMore(true)} aria-expanded={more}
              className="flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[0.68rem] font-semibold text-ink-dim">
              <MoreHorizontal size={20} aria-hidden /> {N.more}
            </button>
          </div>
        </nav>
      )}

      {more && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal aria-label={N.more}>
          <div className="absolute inset-0 bg-bg-base/70 backdrop-blur-sm" onClick={() => setMore(false)} />
          <div className="absolute inset-x-0 bottom-0 rounded-t-2xl border-t border-line/15 bg-bg-panel p-3 pb-[calc(env(safe-area-inset-bottom,0px)+0.75rem)] shadow-rail">
            <div className="mb-1 flex items-center justify-between px-1">
              <Wordmark />
              <button type="button" onClick={() => setMore(false)} aria-label={N.close}
                className="grid h-10 w-10 place-items-center rounded-lg text-ink-dim"><X size={18} aria-hidden /></button>
            </div>
            <ul className="grid grid-cols-2 gap-1.5">
              {[...ITEMS.slice(4), ...admin].map((i) => {
                const Icon = i.icon;
                return (
                  <li key={i.href}>
                    <Go href={i.href} {...ext(i as Item)} className="flex min-h-[52px] items-center gap-2 rounded-xl border border-line/10 bg-bg-card px-3 text-[0.85rem] font-medium text-ink">
                      <Icon size={18} aria-hidden className="text-glow" /> {i.label}
                    </Go>
                  </li>
                );
              })}
              <li>
                {s ? (
                  <button type="button" onClick={logout} className="flex min-h-[52px] w-full items-center gap-2 rounded-xl border border-line/10 bg-bg-card px-3 text-[0.85rem] font-medium text-ink">
                    <LogOut size={18} aria-hidden className="text-glow" /> {S.logout}</button>
                ) : (
                  <Go href={`/login?next=${encodeURIComponent(path)}`} className="flex min-h-[52px] items-center gap-2 rounded-xl border border-line/10 bg-bg-card px-3 text-[0.85rem] font-medium text-ink">
                    <LogIn size={18} aria-hidden className="text-glow" /> {N.login}</Go>
                )}
              </li>
            </ul>
          </div>
        </div>
      )}
    </>
  );
}
