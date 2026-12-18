import { redirect } from "next/navigation";
import { EyeOff, FlaskConical } from "lucide-react";
import { requireContext, requestedAppPath, hasFeature, isAdminRole, isManagerRole, getUser } from "@/lib/data/context";
import { TourProvider } from "@/components/tour/tour-provider";
import { Link, WorkspaceProvider } from "@/components/workspace";
import { createClient } from "@/lib/supabase/server";
import { Sidebar } from "@/components/layout/sidebar";
import { Topbar } from "@/components/layout/topbar";
import type { NavSection } from "@/components/layout/nav";
import { EmployeeViewBanner, EmployeeViewProvider, type ViewAsPerson } from "@/components/layout/employee-view";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";

/** Personal pages that belong to the signed-in person, not to the employee being previewed. */
const PERSONAL_PAGES = ["/notifications", "/settings", "/billing"];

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

  // Employee view: managers and above can see the app the way an employee does.
  const realRole = ctx.preview?.realRole ?? ctx.role;
  let viewAsPeople: ViewAsPerson[] = [];
  if (isManagerRole(realRole)) {
    const { data: people } = await supabase
      .from("employees")
      .select("id, full_name, job_title")
      .eq("company_id", ctx.company.id)
      .order("full_name");
    viewAsPeople = (people ?? []).map((p) => ({ id: p.id, name: p.full_name, title: p.job_title }));
  }
  const path = (await requestedAppPath()).split(/[?#]/)[0];
  const personalPage = Boolean(ctx.preview) && PERSONAL_PAGES.some((p) => path === p || path.startsWith(p + "/"));

  const name = ctx.profile?.full_name || ctx.user.email.split("@")[0];
  // The welcome tour starts on its own once, for accounts created since it was added.
  const authUser = await getUser();
  const autoTour = Boolean(authUser && !authUser.user_metadata?.tour_completed_at && authUser.created_at >= TOUR_LAUNCHED);

  return (
    <WorkspaceProvider base={ctx.base}>
    <EmployeeViewProvider
      companyId={ctx.company.id}
      people={viewAsPeople}
      current={ctx.preview ? { employeeId: ctx.preview.employeeId, name: ctx.preview.name } : null}
    >
    <TourProvider role={ctx.role} autoStart={autoTour && !ctx.preview}>
    <div className="min-h-screen">
      <Sidebar sections={sections} planName={ctx.company.is_demo ? "Demo workspace" : ctx.plan.name} />
      <div className="lg:pl-[248px]">
        <Topbar
          sections={sections}
          planName={ctx.company.is_demo ? "Demo workspace" : ctx.plan.name}
          companies={ctx.memberships}
          activeCompanyId={ctx.company.id}
          user={{ name, email: ctx.user.email, avatarUrl: ctx.profile?.avatar_url ?? null }}
          role={realRole}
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
        <EmployeeViewBanner />
        <main className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {personalPage ? (
            <Card>
              <EmptyState
                icon={EyeOff}
                title="Not shown in employee view"
                description="Notifications, settings and billing belong to your own account, so they aren't part of the preview. Exit employee view to open them."
              />
            </Card>
          ) : ctx.preview ? (
            // Read-only: every button and field on the page is switched off. Links still work.
            <fieldset disabled className="m-0 min-w-0 border-0 p-0">
              {children}
            </fieldset>
          ) : (
            children
          )}
        </main>
      </div>
    </div>
    </TourProvider>
    </EmployeeViewProvider>
    </WorkspaceProvider>
  );
}
