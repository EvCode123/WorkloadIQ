"use client";
import Link from "@/components/workspace";
import { useAppPathname as usePathname } from "@/components/workspace";
import {
  BarChart3,
  CircleCheckBig,
  CalendarRange,
  CircleHelp,
  Bell,
  Brain,
  CreditCard,
  FolderKanban,
  Gauge,
  LayoutDashboard,
  ListChecks,
  Lock,
  Settings,
  Shuffle,
  TriangleAlert,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { cn } from "@/lib/utils";
import type { NavIcon, NavSection } from "./nav";

const ICONS: Record<NavIcon, LucideIcon> = {
  dashboard: LayoutDashboard,
  mywork: CircleCheckBig,
  employees: Users,
  tasks: ListChecks,
  projects: FolderKanban,
  workload: Gauge,
  capacity: CalendarRange,
  distribution: Shuffle,
  bottlenecks: TriangleAlert,
  intelligence: Brain,
  reports: BarChart3,
  notifications: Bell,
  settings: Settings,
  billing: CreditCard,
  me: UserRound,
  help: CircleHelp,
};

export function SidebarContent({ sections, planName, onNavigate }: { sections: NavSection[]; planName: string; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center px-5">
        <Link href="/dashboard" onClick={onNavigate}>
          <Logo inverted />
        </Link>
      </div>
      <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-3 scrollbar-thin" aria-label="Main">
        {sections.map((section, i) => (
          <div key={i}>
            {section.title && <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-white/40">{section.title}</p>}
            <ul className="space-y-0.5">
              {section.items.map((item) => {
                const Icon = ICONS[item.icon];
                const active = pathname === item.href || (item.href !== "/dashboard" && pathname.startsWith(item.href + "/")) || pathname === item.href;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      data-tour={`nav-${item.icon}`}
                      className={cn(
                        "group flex items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] font-medium transition-colors",
                        active ? "bg-white/[0.09] text-white" : "text-white/65 hover:bg-white/[0.05] hover:text-white",
                      )}
                      aria-current={active ? "page" : undefined}
                    >
                      <Icon className={cn("h-[17px] w-[17px] shrink-0", active ? "text-[#a5b4fc]" : "text-white/45 group-hover:text-white/70")} />
                      <span className="flex-1 truncate">{item.label}</span>
                      {item.tag && (
                        <span className="rounded-full border border-white/15 px-1.5 py-px text-[10.5px] font-medium text-white/60">{item.tag}</span>
                      )}
                      {item.locked && <Lock className="h-3.5 w-3.5 text-white/35" aria-label="Upgrade required" />}
                      {!!item.badge && (
                        <span className="rounded-full bg-[#6d5dfc] px-1.5 py-px text-[11px] font-semibold text-white">{item.badge > 99 ? "99+" : item.badge}</span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className="border-t border-white/[0.08] p-4">
        <div className="rounded-xl bg-white/[0.05] px-3 py-2.5">
          <p className="text-[11px] uppercase tracking-wider text-white/40">Current plan</p>
          <p className="text-sm font-medium text-white">{planName}</p>
        </div>
      </div>
    </div>
  );
}

export function Sidebar(props: { sections: NavSection[]; planName: string }) {
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-[248px] bg-navy lg:block">
      <SidebarContent {...props} />
    </aside>
  );
}
