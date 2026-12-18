"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Building2, Trash2, X } from "lucide-react";
import { changeMemberRole, removeMember, revokeInvitation, setManagerScopes } from "@/lib/actions/settings";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { ChipSelect } from "@/components/ui/chip-select";
import { useToast } from "@/components/ui/toast";
import { ROLE_LABEL } from "@/lib/utils";

export interface MemberRow {
  id: string;
  userId: string;
  name: string;
  email: string | null;
  role: "owner" | "admin" | "manager" | "employee";
  employeeName: string | null;
  scopes: string[];
  joinedLabel: string;
}


export function MembersTable({
  members,
  currentUserId,
  founderId,
  viewerRole,
  departments,
  scopesEnabled,
}: {
  members: MemberRow[];
  currentUserId: string;
  founderId: string | null;
  viewerRole: "owner" | "admin";
  departments: { id: string; name: string }[];
  scopesEnabled: boolean;
}) {
  const [pending, start] = useTransition();
  const [scopeFor, setScopeFor] = useState<MemberRow | null>(null);
  const [scopeSel, setScopeSel] = useState<string[]>([]);
  const { toast } = useToast();
  const router = useRouter();
  const deptName = new Map(departments.map((d) => [d.id, d.name]));

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, okMsg: string) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) toast("error", r.error ?? "Something went wrong.");
      else {
        toast("success", okMsg);
        router.refresh();
      }
    });

  return (
    <>
      <ul className="divide-y divide-border" data-tour="members-list">
        {members.map((m) => {
          const self = m.userId === currentUserId;
          const founder = m.userId === founderId;
          // Owners manage co-owners and administrators; the founder can't be changed.
          const editable = !self && !founder && (viewerRole === "owner" || (m.role !== "admin" && m.role !== "owner"));
          return (
            <li key={m.id} className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <Avatar name={m.name} size={34} />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">
                    {m.name} {self && <span className="text-xs font-normal text-muted">(you)</span>}
                  </p>
                  <p className="truncate text-xs text-muted">
                    {m.email}
                    {m.employeeName ? ` · linked to ${m.employeeName}` : " · no employee record"} · joined {m.joinedLabel}
                  </p>
                  {m.role === "manager" && scopesEnabled && (
                    <p className="mt-0.5 text-xs text-subtle">
                      Manages: {m.scopes.length ? m.scopes.map((s) => deptName.get(s) ?? "—").join(", ") : "all departments"}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {editable ? (
                  <select
                    value={m.role}
                    disabled={pending}
                    aria-label={`Role for ${m.name}`}
                    onChange={(e) => {
                      const role = e.target.value;
                      if (role === "owner" && !confirm(`Make ${m.name} a co-owner? They'll be able to do everything you can, including billing and managing other members. Owners don't use a paid seat.`)) {
                        e.target.value = m.role;
                        return;
                      }
                      run(() => changeMemberRole(m.id, role), role === "owner" ? `${m.name} is now a co-owner` : "Role updated");
                    }}
                    className="h-8 rounded-lg border border-border bg-surface px-2 text-sm"
                  >
                    {viewerRole === "owner" && <option value="owner">Co-owner</option>}
                    {viewerRole === "owner" && <option value="admin">Administrator</option>}
                    <option value="manager">Manager</option>
                    <option value="employee">Employee</option>
                  </select>
                ) : (
                  <Badge tone={m.role === "owner" ? "primary" : "neutral"}>
                    {m.role === "owner" ? (founder ? "Owner · founder" : "Co-owner") : ROLE_LABEL[m.role]}
                  </Badge>
                )}
                {m.role === "manager" && scopesEnabled && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setScopeFor(m);
                      setScopeSel(m.scopes);
                    }}
                  >
                    <Building2 className="h-3.5 w-3.5" /> Departments
                  </Button>
                )}
                {editable && (
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Remove ${m.name}`}
                    onClick={() => {
                      if (confirm(`Remove ${m.name}${m.role === "owner" ? " (co-owner)" : ""} from this workspace? Their employee record and task history are kept.`)) run(() => removeMember(m.id), "Member removed");
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <Modal
        open={!!scopeFor}
        onClose={() => setScopeFor(null)}
        title={`Departments ${scopeFor?.name ?? ""} manages`}
        description="Managers with no departments selected can manage the whole company."
        footer={
          <>
            <Button variant="ghost" onClick={() => setScopeFor(null)}>Cancel</Button>
            <Button
              loading={pending}
              onClick={() => {
                const m = scopeFor!;
                run(() => setManagerScopes(m.userId, scopeSel), "Manager departments saved");
                setScopeFor(null);
              }}
            >
              Save
            </Button>
          </>
        }
      >
        <ChipSelect name="scopes" options={departments.map((d) => ({ value: d.id, label: d.name }))} value={scopeSel} onChange={setScopeSel} emptyText="Create departments first." />
      </Modal>
    </>
  );
}

export function PendingInvites({ invites }: { invites: { id: string; email: string; role: string; expiresLabel: string; expired: boolean }[] }) {
  const [pending, start] = useTransition();
  const { toast } = useToast();
  const router = useRouter();
  if (invites.length === 0) return <p className="px-5 py-4 text-sm text-muted">No pending invitations.</p>;
  return (
    <ul className="divide-y divide-border">
      {invites.map((i) => (
        <li key={i.id} className="flex items-center gap-3 px-5 py-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{i.email}</p>
            <p className="text-xs text-muted">
              {i.role === "owner" ? "Co-owner" : (ROLE_LABEL[i.role as keyof typeof ROLE_LABEL] ?? i.role)} · {i.expired ? <span className="text-st-over-ink">expired</span> : `expires ${i.expiresLabel}`}
            </p>
          </div>
          <Button
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await revokeInvitation(i.id);
                if (!r.ok) toast("error", r.error);
                else router.refresh();
              })
            }
          >
            <X className="h-3.5 w-3.5" /> Revoke
          </Button>
        </li>
      ))}
    </ul>
  );
}
