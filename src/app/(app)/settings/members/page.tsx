import type { Metadata } from "next";
import { requireAdmin, hasFeature } from "@/lib/data/context";
import { createClient } from "@/lib/supabase/server";
import { timeAgo } from "@/lib/utils";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { InviteForm } from "../forms";
import { MembersTable, PendingInvites, type MemberRow } from "./members-table";

export const metadata: Metadata = { title: "Members & invitations" };

export default async function MembersPage({ searchParams }: { searchParams: Promise<{ invite?: string; employee?: string }> }) {
  const ctx = await requireAdmin();
  const sp = await searchParams;
  const supabase = await createClient();
  const [{ data: memberships }, { data: invites }, { data: employees }, { data: departments }, { data: scopes }] = await Promise.all([
    supabase.from("company_memberships").select("id, user_id, role, created_at").eq("company_id", ctx.company.id).order("created_at"),
    supabase.from("invitations").select("id, email, role, expires_at").eq("company_id", ctx.company.id).is("accepted_at", null).order("created_at", { ascending: false }),
    supabase.from("employees").select("id, full_name, email, user_id").eq("company_id", ctx.company.id).order("full_name"),
    supabase.from("departments").select("id, name").eq("company_id", ctx.company.id).order("name"),
    supabase.from("manager_scopes").select("user_id, department_id").eq("company_id", ctx.company.id),
  ]);
  const userIds = (memberships ?? []).map((m) => m.user_id);
  const { data: profiles } = userIds.length ? await supabase.from("profiles").select("id, full_name, email").in("id", userIds) : { data: [] };
  const profile = new Map((profiles ?? []).map((p) => [p.id, p]));
  const empByUser = new Map((employees ?? []).filter((e) => e.user_id).map((e) => [e.user_id!, e.full_name]));
  const rows: MemberRow[] = (memberships ?? []).map((m) => ({
    id: m.id,
    userId: m.user_id,
    name: profile.get(m.user_id)?.full_name || profile.get(m.user_id)?.email?.split("@")[0] || "Member",
    email: profile.get(m.user_id)?.email ?? null,
    role: m.role,
    employeeName: empByUser.get(m.user_id) ?? null,
    scopes: (scopes ?? []).filter((s) => s.user_id === m.user_id).map((s) => s.department_id),
    joinedLabel: timeAgo(m.created_at),
  }));
  const now = new Date().toISOString();
  const fmtDate = (iso: string) => new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: ctx.company.timezone }).format(new Date(iso));
  return (
    <div className="max-w-4xl space-y-5">
      <Card>
        <CardHeader title="Invite someone" description="Invited people sign up (or sign in) with the invited email and join this workspace with the role you choose." />
        <CardBody className="pt-0">
          <InviteForm
            employees={(employees ?? []).filter((e) => !e.user_id).map((e) => ({ id: e.id, name: e.full_name, email: e.email }))}
            isOwner={ctx.role === "owner"}
            defaultEmail={sp.invite}
            defaultEmployeeId={sp.employee}
            disabledReason={ctx.company.is_demo ? "Invitations are disabled in demo workspaces, so sample data is never shared. Create your real workspace to invite your team." : undefined}
          />
        </CardBody>
      </Card>
      <Card className="overflow-hidden">
        <CardHeader title="Members" description={`${rows.length} ${rows.length === 1 ? "person has" : "people have"} access to this workspace`} />
        <MembersTable
          members={rows}
          currentUserId={ctx.user.id}
          founderId={ctx.company.created_by}
          viewerRole={ctx.role as "owner" | "admin"}
          departments={departments ?? []}
          scopesEnabled={hasFeature(ctx, "manager_scopes")}
        />
      </Card>
      <Card className="overflow-hidden">
        <CardHeader title="Pending invitations" />
        <PendingInvites invites={(invites ?? []).map((i) => ({ id: i.id, email: i.email, role: i.role, expiresLabel: fmtDate(i.expires_at), expired: i.expires_at < now }))} />
      </Card>
      <Card>
        <CardBody className="text-xs text-muted">
          <p className="font-medium text-fg">What each role can do</p>
          <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
            <li><b>Owner / co-owner</b> — everything, including billing and company settings. Owners don&apos;t use a seat, so they don&apos;t add to your plan&apos;s cost (up to 5 per workspace). Only the founder can delete the workspace.</li>
            <li><b>Administrator</b> — employees, departments, projects, tasks, reports, workload rules and invitations.</li>
            <li><b>Manager</b> — assign and manage tasks and projects, view workload and reports{hasFeature(ctx, "manager_scopes") ? " (optionally limited to chosen departments)" : ""}.</li>
            <li><b>Employee</b> — sees and updates their own tasks, comments, and their own workload.</li>
          </ul>
        </CardBody>
      </Card>
    </div>
  );
}
