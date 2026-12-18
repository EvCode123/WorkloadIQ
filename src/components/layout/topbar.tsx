"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import Link from "@/components/workspace";
import { useAppPathname as usePathname } from "@/components/workspace";
import { Bell, Check, ChevronDown, LogOut, Menu, Plus, Settings, UserRound, X } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { ThemeToggle } from "./theme-toggle";
import { ViewAsButton } from "./employee-view";
import { SidebarContent } from "./sidebar";
import { CommandSearch } from "./command-search";
import type { NavSection } from "./nav";
import { switchCompany } from "@/lib/actions/workspace";
import { cn } from "@/lib/utils";

interface Props {
  sections: NavSection[];
  planName: string;
  companies: { companyId: string; companyName: string; role: string; isDemo: boolean }[];
  activeCompanyId: string;
  user: { name: string; email: string; avatarUrl: string | null };
  role: string;
  unread: number;
}

function useClickOutside(ref: React.RefObject<HTMLElement | null>, onClose: () => void) {
  useEffect(() => {
    function handle(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    }
    function esc(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("mousedown", handle);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", handle);
      document.removeEventListener("keydown", esc);
    };
  }, [ref, onClose]);
}

export function Topbar({ sections, planName, companies, activeCompanyId, user, role, unread }: Props) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [companyOpen, setCompanyOpen] = useState(false);
  const [userOpen, setUserOpen] = useState(false);
  const [pending, start] = useTransition();
  const companyRef = useRef<HTMLDivElement>(null);
  const userRef = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  useClickOutside(companyRef, () => setCompanyOpen(false));
  useClickOutside(userRef, () => setUserOpen(false));
  useEffect(() => {
    // Close the mobile drawer after navigation.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMobileOpen(false);
  }, [pathname]);

  const active = companies.find((c) => c.companyId === activeCompanyId);

  return (
    <>
      <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-border bg-surface/80 px-4 backdrop-blur-md sm:px-6">
        <button className="rounded-lg p-2 text-muted hover:bg-surface-3 lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
          <Menu className="h-5 w-5" />
        </button>

        <div ref={companyRef} className="relative min-w-0 shrink">
          <button
            data-tour="workspace"
            onClick={() => setCompanyOpen((o) => !o)}
            className="flex max-w-full items-center sm:max-w-[260px] gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-surface-3"
            aria-haspopup="menu"
            aria-expanded={companyOpen}
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-[#6d5dfc] to-[#3b82f6] text-xs font-bold text-white">
              {active?.companyName.charAt(0).toUpperCase()}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold text-fg">{active?.companyName}</span>
              <span className="block text-[11px] capitalize leading-tight text-subtle">{role}</span>
            </span>
            <ChevronDown className="h-4 w-4 shrink-0 text-subtle" />
          </button>
          {companyOpen && (
            <div role="menu" className="absolute left-0 top-full z-50 mt-2 w-72 animate-scale-in rounded-xl border border-border bg-surface p-1.5 shadow-pop">
              <p className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-subtle">Workspaces</p>
              {companies.map((c) => (
                <button
                  key={c.companyId}
                  role="menuitem"
                  disabled={pending}
                  onClick={() => start(() => switchCompany(c.companyId))}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-surface-3"
                >
                  <span className="flex h-6 w-6 items-center justify-center rounded-md bg-surface-3 text-xs font-semibold">{c.companyName.charAt(0)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{c.companyName}</span>
                    <span className="block text-xs capitalize text-subtle">{c.isDemo ? "Demo · " : ""}{c.role}</span>
                  </span>
                  {c.companyId === activeCompanyId && <Check className="h-4 w-4 text-primary" />}
                </button>
              ))}
              <div className="my-1 h-px bg-border" />
              <Link href="/onboarding?new=1" className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-muted hover:bg-surface-3 hover:text-fg">
                <Plus className="h-4 w-4" /> Create workspace
              </Link>
            </div>
          )}
        </div>

        <div className="ml-auto flex items-center gap-1">
          <div className="mr-1" data-tour="search"><CommandSearch sections={sections} /></div>
          <ViewAsButton />
          <span className="inline-flex" data-tour="theme"><ThemeToggle /></span>
          <Link
            href="/notifications"
            className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted hover:bg-surface-3 hover:text-fg"
            aria-label={`Notifications${unread ? ` (${unread} unread)` : ""}`}
          >
            <Bell className="h-[18px] w-[18px]" />
            {unread > 0 && (
              <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-st-over px-1 text-[10px] font-semibold text-white">
                {unread > 9 ? "9+" : unread}
              </span>
            )}
          </Link>
          <div ref={userRef} className="relative ml-1">
            <button onClick={() => setUserOpen((o) => !o)} className="flex items-center gap-2 rounded-full p-0.5 hover:ring-4 hover:ring-surface-3" aria-label="Account menu" aria-haspopup="menu" aria-expanded={userOpen}>
              <Avatar name={user.name} src={user.avatarUrl} size={32} />
            </button>
            {userOpen && (
              <div role="menu" className="absolute right-0 top-full z-50 mt-2 w-64 animate-scale-in rounded-xl border border-border bg-surface p-1.5 shadow-pop">
                <div className="px-2.5 py-2">
                  <p className="truncate text-sm font-semibold">{user.name}</p>
                  <p className="truncate text-xs text-muted">{user.email}</p>
                </div>
                <div className="my-1 h-px bg-border" />
                <Link href="/settings/profile" className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm hover:bg-surface-3">
                  <UserRound className="h-4 w-4 text-muted" /> Profile & preferences
                </Link>
                <Link href="/settings" className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm hover:bg-surface-3">
                  <Settings className="h-4 w-4 text-muted" /> Settings
                </Link>
                <form action="/auth/signout" method="post">
                  <button className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-st-over-ink hover:bg-st-over-soft">
                    <LogOut className="h-4 w-4" /> Sign out
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Mobile drawer */}
      <div className={cn("fixed inset-0 z-40 lg:hidden", mobileOpen ? "pointer-events-auto" : "pointer-events-none")} aria-hidden={!mobileOpen}>
        <div className={cn("absolute inset-0 bg-navy/60 transition-opacity", mobileOpen ? "opacity-100" : "opacity-0")} onClick={() => setMobileOpen(false)} />
        <div className={cn("absolute inset-y-0 left-0 w-[272px] bg-navy shadow-2xl transition-transform duration-300", mobileOpen ? "translate-x-0" : "-translate-x-full")}>
          <button className="absolute right-3 top-4 rounded-lg p-1.5 text-white/60 hover:bg-white/10" onClick={() => setMobileOpen(false)} aria-label="Close navigation">
            <X className="h-5 w-5" />
          </button>
          <SidebarContent sections={sections} planName={planName} onNavigate={() => setMobileOpen(false)} />
        </div>
      </div>
    </>
  );
}
