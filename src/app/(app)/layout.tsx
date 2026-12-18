import { redirect } from "next/navigation";
import { FlaskConical } from "lucide-react";
import { requireContext, requestedAppPath, hasFeature, isAdminRole, isManagerRole, getUser } from "@/lib/data/context";
import { TourProvider } from "@/components/tour/tour-provider";
import { Link, WorkspaceProvider } from "@/components/workspace";
import { createClient } from "@/lib/supabase/server";
import { Sidebar } from "@/components/layout/sidebar";
import { Topbar } from "@/components/layout/topbar";
import type { NavSection } from "@/components/layout/nav";

const TOUR_LAUNCHED = "2026-12-18T00:00:00Z";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireContext();
  // Pages are always served under /w/<workspace>/… so each tab keeps its own workspace.
  if (!ctx.fromUrl) redirect(ctx.base + (await requestedAppPath()));
  const supabase = await createClient();
  const { count: unread } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", ctx.user.id)
    .eq("company_id", ctx.company.id)
    .is("read_at", null);

  const manager = isManagerRole(ctx.role);
  const sections: NavSection[] = [
    {
      items: [
        manager ? { label: "Dashboard", href: "/dashboard", icon: "dashboard" } : null,
        { label: "My work", href: "/my-work", icon: "mywork" },
        manager
          ? { label: "Employees", href: "/employees", icon: "employees" }
          : ctx.employeeId
            ? { label: "My workload", href: `/employees/${ctx.employeeId}`, icon: "me" }
            : null,
        { label: "Tasks", href: "/tasks", icon: "tasks" },
        { label: "Projects", href: "/projects", icon: "projects" },
      ].filter(Boolean) as NavSection["items"],
    },
  ];
  if (manager) {
    sections.push({
      title: "Insights",
      items: [
        { label: "Workload analysis", href: "/workload", icon: "workload" },
        { label: "Capacity planner", href: "/capacity", icon: "capacity" },
        { label: "Smart Distribution", href: "/distribution", icon: "distribution", locked: !hasFeature(ctx, "smart_distribution") },
        { label: "Bottlenecks", href: "/bottlenecks", icon: "bottlenecks", locked: !hasFeature(ctx, "bottlenecks") },
        { label: "Intelligence", href: "/intelligence", icon: "intelligence", locked: !hasFeature(ctx, "ai_assistant"), tag: "Beta" },
        { label: "Reports", href: "/reports", icon: "reports" },
      ],
    });
  }
  sections.push({
    title: "Workspace",
    items: [
      { label: "Notifications", href: "/notifications", icon: "notifications", badge: unread ?? 0 },
      { label: "Settings", href: "/settings", icon: "settings" },
      ...(ctx.role === "owner" ? [{ label: "Billing", href: "/billing", icon: "billing" as const }] : []),
      { label: "Help", href: "/help", icon: "help" },
    ],
  });

  const name = ctx.profile?.full_name || ctx.user.email.split("@")[0];
  // The welcome tour starts on its own once, for accounts created since it was added.
  const authUser = await getUser();
  const autoTour = Boolean(authUser && !authUser.user_metadata?.tour_completed_at && authUser.created_at >= TOUR_LAUNCHED);

  return (
    <WorkspaceProvider base={ctx.base}>
    <TourProvider role={ctx.role} autoStart={autoTour}>
    <div className="min-h-screen">
      <Sidebar sections={sections} planName={ctx.company.is_demo ? "Demo workspace" : ctx.plan.name} />
      <div className="lg:pl-[248px]">
        <Topbar
          sections={sections}
          planName={ctx.company.is_demo ? "Demo workspace" : ctx.plan.name}
          companies={ctx.memberships}
          activeCompanyId={ctx.company.id}
          user={{ name, email: ctx.user.email, avatarUrl: ctx.profile?.avatar_url ?? null }}
          role={ctx.role}
          unread={unread ?? 0}
        />
        {ctx.company.is_demo && (
          <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 border-b border-[color-mix(in_oklab,var(--accent)_25%,transparent)] bg-[color-mix(in_oklab,var(--accent)_10%,var(--surface))] px-4 py-2 text-center text-[13px] text-fg">
            <FlaskConical className="h-4 w-4 text-accent" />
            <span>
              <strong>Demo workspace.</strong> Everything here is fictional sample data, kept separate from your real company.
            </span>
            {isAdminRole(ctx.role) && (
              <Link href="/onboarding?new=1" className="font-medium text-primary hover:underline">
                Create your real workspace →
              </Link>
            )}
          </div>
        )}
        <main className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
    </TourProvider>
    </WorkspaceProvider>
  );
}
