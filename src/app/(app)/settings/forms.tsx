"use client";
import { useActionState, useState, useTransition } from "react";
import { useAppRouter as useRouter } from "@/components/workspace";
import { Check, Copy, Trash2 } from "lucide-react";
import {
  addSkill,
  deleteDepartment,
  deleteSkill,
  deleteWorkspace,
  inviteMember,
  saveDepartment,
  updateCompany,
  updateNotificationPrefs,
  updateProfile,
  updateWorkloadSettings,
  type SettingsState,
} from "@/lib/actions/settings";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { cn, formAlert } from "@/lib/utils";

function Feedback({ state, inline }: { state: SettingsState; inline: string[] }) {
  const alert = formAlert(state, inline);
  if (alert) return <p className="rounded-lg bg-st-over-soft px-3 py-2 text-sm text-st-over-ink" role="alert">{alert}</p>;
  if (state?.ok && state.message) return <p className="rounded-lg bg-st-low-soft px-3 py-2 text-sm text-st-low-ink" role="status">{state.message}</p>;
  return null;
}

// ---------------------------------------------------------------------------
export function CompanyForm({
  company,
  sizes,
}: {
  company: { name: string; company_size: string | null; industry: string | null; employee_count: number | null; timezone: string };
  sizes: readonly string[];
}) {
  const [state, action] = useActionState(updateCompany, undefined);
  const fe = state?.fieldErrors ?? {};
  const zones = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [company.timezone];
  return (
    <form action={action} className="space-y-4">
      <Feedback state={state} inline={["name", "companySize", "industry", "employeeCount", "timezone"]} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Company name" htmlFor="name" error={fe.name}>
          <Input id="name" name="name" defaultValue={company.name} required />
        </Field>
        <Field label="Industry" htmlFor="industry" optional error={fe.industry}>
          <Input id="industry" name="industry" defaultValue={company.industry ?? ""} />
        </Field>
        <Field label="Company size" htmlFor="companySize" error={fe.companySize}>
          <Select id="companySize" name="companySize" defaultValue={company.company_size ?? ""}>
            <option value="" disabled>Choose…</option>
            {sizes.map((s) => (
              <option key={s} value={s}>{s} people</option>
            ))}
          </Select>
        </Field>
        <Field label="Number of employees" htmlFor="employeeCount" error={fe.employeeCount}>
          <Input id="employeeCount" name="employeeCount" type="number" min={1} defaultValue={company.employee_count ?? ""} />
        </Field>
        <Field label="Time zone" htmlFor="timezone" error={fe.timezone} tip="Defines 'today' for deadlines, overdue status and daily snapshots.">
          <Select id="timezone" name="timezone" defaultValue={company.timezone}>
            {zones.map((z) => (
              <option key={z} value={z}>{z.replace(/_/g, " ")}</option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="flex justify-end">
        <SubmitButton pendingText="Saving…">Save company details</SubmitButton>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
const DAYS = [
  [1, "Mon"],
  [2, "Tue"],
  [3, "Wed"],
  [4, "Thu"],
  [5, "Fri"],
  [6, "Sat"],
  [7, "Sun"],
] as const;

export function WorkloadSettingsForm({
  settings,
  canEdit,
  customAllowed,
}: {
  settings: {
    threshold_healthy: number;
    threshold_high: number;
    threshold_overloaded: number;
    working_days: number[];
    default_weekly_hours: number;
    deadline_warning_days: number;
    max_concurrent_tasks: number;
    no_deadline_horizon_days: number;
  };
  canEdit: boolean;
  customAllowed: boolean;
}) {
  const [state, action] = useActionState(updateWorkloadSettings, undefined);
  const [days, setDays] = useState<number[]>(settings.working_days);
  const fe = state?.fieldErrors ?? {};
  const lockedThresholds = !canEdit || !customAllowed;
  return (
    <form action={action} className="space-y-5">
      <Feedback state={state} inline={["thresholdHealthy", "thresholdHigh", "thresholdOverloaded", "workingDays", "defaultWeeklyHours", "deadlineWarningDays", "maxConcurrentTasks", "noDeadlineHorizonDays"]} />
      <Card>
        <CardHeader
          title="Workload categories"
          description={customAllowed ? "Where each status starts, as a percentage of available hours." : "Custom thresholds are available on the Business plan. These defaults apply."}
        />
        <CardBody className="grid gap-4 pt-0 sm:grid-cols-3">
          <Field label="Healthy from (%)" htmlFor="thresholdHealthy" error={fe.thresholdHealthy} tip="Below this, a person is shown as Available.">
            <Input id="thresholdHealthy" name="thresholdHealthy" type="number" min={1} max={299} defaultValue={settings.threshold_healthy} disabled={lockedThresholds} />
          </Field>
          <Field label="Near capacity from (%)" htmlFor="thresholdHigh" error={fe.thresholdHigh}>
            <Input id="thresholdHigh" name="thresholdHigh" type="number" min={2} max={299} defaultValue={settings.threshold_high} disabled={lockedThresholds} />
          </Field>
          <Field label="Overloaded from (%)" htmlFor="thresholdOverloaded" error={fe.thresholdOverloaded}>
            <Input id="thresholdOverloaded" name="thresholdOverloaded" type="number" min={3} max={300} defaultValue={settings.threshold_overloaded} disabled={lockedThresholds} />
          </Field>
          <div className="sm:col-span-3">
            <p className="mb-1.5 text-sm font-medium">Working days</p>
            <div className="flex flex-wrap gap-1.5">
              {DAYS.map(([n, label]) => {
                const on = days.includes(n);
                return (
                  <label key={n} className={cn("cursor-pointer rounded-lg border px-3 py-1.5 text-sm transition-colors", on ? "border-primary bg-primary-soft font-medium text-primary" : "border-border text-muted", lockedThresholds && "cursor-not-allowed opacity-70")}>
                    <input
                      type="checkbox"
                      className="sr-only"
                      name="workingDays[]"
                      value={n}
                      checked={on}
                      disabled={lockedThresholds}
                      onChange={() => setDays((d) => (on ? d.filter((x) => x !== n) : [...d, n]))}
                    />
                    {label}
                  </label>
                );
              })}
            </div>
            {fe.workingDays && <p className="mt-1 text-xs text-st-over-ink">{fe.workingDays}</p>}
            <p className="mt-1.5 text-xs text-subtle">Capacity is spread over these days; work isn&apos;t scheduled on other days.</p>
          </div>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Scheduling rules" description="How WorkloadIQ estimates when work happens." />
        <CardBody className="grid gap-4 pt-0 sm:grid-cols-2">
          <Field label="Default weekly hours for new employees" htmlFor="defaultWeeklyHours" error={fe.defaultWeeklyHours}>
            <Input id="defaultWeeklyHours" name="defaultWeeklyHours" type="number" min={0} max={168} step="0.5" defaultValue={settings.default_weekly_hours} disabled={!canEdit} />
          </Field>
          <Field label="Deadline warning (days before)" htmlFor="deadlineWarningDays" error={fe.deadlineWarningDays} tip="When 'deadline approaching' notifications are sent and deadlines are highlighted.">
            <Input id="deadlineWarningDays" name="deadlineWarningDays" type="number" min={0} max={30} defaultValue={settings.deadline_warning_days} disabled={!canEdit} />
          </Field>
          <Field label="Max active tasks per person" htmlFor="maxConcurrentTasks" error={fe.maxConcurrentTasks} tip="Above this, Bottleneck Detection flags too many parallel assignments.">
            <Input id="maxConcurrentTasks" name="maxConcurrentTasks" type="number" min={1} max={100} defaultValue={settings.max_concurrent_tasks} disabled={!canEdit} />
          </Field>
          <Field label="Spread tasks without a deadline over (working days)" htmlFor="noDeadlineHorizonDays" error={fe.noDeadlineHorizonDays}>
            <Input id="noDeadlineHorizonDays" name="noDeadlineHorizonDays" type="number" min={1} max={90} defaultValue={settings.no_deadline_horizon_days} disabled={!canEdit} />
          </Field>
        </CardBody>
      </Card>
      {canEdit && (
        <div className="flex justify-end">
          <SubmitButton pendingText="Saving…">Save workload rules</SubmitButton>
        </div>
      )}
    </form>
  );
}

// ---------------------------------------------------------------------------
const DEPT_COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];

export function DepartmentsManager({ departments, counts, canEdit }: { departments: { id: string; name: string; color: string }[]; counts: Record<string, number>; canEdit: boolean }) {
  const [state, action] = useActionState(saveDepartment, undefined);
  const [color, setColor] = useState(DEPT_COLORS[departments.length % DEPT_COLORS.length]);
  const [formKey, setFormKey] = useState(0);
  const [, start] = useTransition();
  const { toast } = useToast();
  const [seenState, setSeenState] = useState(state);
  if (state !== seenState) {
    setSeenState(state);
    if (state?.ok) setFormKey((k) => k + 1);
  }
  return (
    <div className="space-y-4">
      {departments.length === 0 ? (
        <p className="text-sm text-muted">No departments yet. Departments let you compare workload across teams and scope managers.</p>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {departments.map((d) => (
            <li key={d.id} className="flex items-center gap-3 px-3 py-2.5">
              <span className="h-3 w-3 rounded-full" style={{ background: d.color }} />
              <span className="flex-1 text-sm font-medium">{d.name}</span>
              <span className="text-xs text-muted">{counts[d.id] ?? 0} people</span>
              {canEdit && (
                <button
                  className="rounded p-1 text-subtle hover:bg-surface-3 hover:text-st-over-ink"
                  aria-label={`Delete ${d.name}`}
                  onClick={() => {
                    if (!confirm(`Delete "${d.name}"? Its employees and projects will have no department.`)) return;
                    start(async () => {
                      const r = await deleteDepartment(d.id);
                      if (!r.ok) toast("error", r.error);
                    });
                  }}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <form key={formKey} action={action} className="flex flex-wrap items-start gap-2">
          <input type="hidden" name="color" value={color} />
          <div className="min-w-[200px] flex-1">
            <Input name="name" placeholder="New department, e.g. Operations" aria-label="Department name" required maxLength={80} />
            {(state?.fieldErrors?.name || state?.error) && <p className="mt-1 text-xs text-st-over-ink">{state.fieldErrors?.name ?? state.error}</p>}
          </div>
          <div className="flex h-9 items-center gap-1">
            {DEPT_COLORS.map((c) => (
              <button key={c} type="button" aria-label={`Colour ${c}`} aria-pressed={color === c} onClick={() => setColor(c)} className={cn("h-5 w-5 rounded-full", color === c && "ring-2 ring-fg ring-offset-2 ring-offset-surface")} style={{ background: c }} />
            ))}
          </div>
          <SubmitButton variant="secondary" pendingText="Adding…">Add department</SubmitButton>
        </form>
      )}
    </div>
  );
}

export function SkillsManager({ skills }: { skills: { id: string; name: string }[] }) {
  const [state, action] = useActionState(addSkill, undefined);
  const [formKey, setFormKey] = useState(0);
  const [, start] = useTransition();
  const { toast } = useToast();
  const [seenState, setSeenState] = useState(state);
  if (state !== seenState) {
    setSeenState(state);
    if (state?.ok) setFormKey((k) => k + 1);
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {skills.length === 0 && <p className="text-sm text-muted">No skills yet. Skills help Smart Distribution match tasks to people.</p>}
        {skills.map((s) => (
          <span key={s.id} className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-2 py-1 pl-3 pr-1 text-sm">
            {s.name}
            <button
              aria-label={`Remove ${s.name}`}
              className="rounded-full p-0.5 text-subtle hover:bg-surface-3 hover:text-st-over-ink"
              onClick={() =>
                start(async () => {
                  const r = await deleteSkill(s.id);
                  if (!r.ok) toast("error", r.error);
                })
              }
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </span>
        ))}
      </div>
      <form key={formKey} action={action} className="flex gap-2">
        <Input name="name" placeholder="New skill, e.g. Forklift certified" aria-label="Skill name" required maxLength={60} className="max-w-xs" />
        <SubmitButton variant="secondary" pendingText="Adding…">Add skill</SubmitButton>
      </form>
      {(state?.fieldErrors?.name || state?.error) && <p className="text-xs text-st-over-ink">{state.fieldErrors?.name ?? state.error}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------
const INVITE_ROLES = [
  { value: "employee", label: "Employee", description: "Sees and updates their own tasks and workload. Uses a seat.", ownerOnly: false },
  { value: "manager", label: "Manager", description: "Assigns and manages tasks and projects, views workload and reports. Uses a seat.", ownerOnly: false },
  { value: "admin", label: "Administrator", description: "Everything a manager can do, plus employees, settings and invitations. Uses a seat.", ownerOnly: true },
  { value: "owner", label: "Co-owner", description: "Can do everything you can, including billing. Doesn't use a seat, so it doesn't add to your plan's cost.", ownerOnly: true },
] as const;

export function InviteForm({
  employees,
  isOwner,
  defaultEmail,
  defaultEmployeeId,
  disabledReason,
}: {
  employees: { id: string; name: string; email: string | null }[];
  isOwner: boolean;
  defaultEmail?: string;
  defaultEmployeeId?: string;
  disabledReason?: string;
}) {
  const [state, action] = useActionState(inviteMember, undefined);
  const [employeeId, setEmployeeId] = useState(defaultEmployeeId ?? "");
  const [role, setRole] = useState<(typeof INVITE_ROLES)[number]["value"]>("employee");
  const [email, setEmail] = useState(defaultEmail ?? employees.find((e) => e.id === defaultEmployeeId)?.email ?? "");
  const [copied, setCopied] = useState(false);
  const fe = state?.fieldErrors ?? {};
  if (disabledReason) return <p className="text-sm text-muted">{disabledReason}</p>;
  return (
    <div className="space-y-4">
      <form action={action} className="space-y-4">
        <Field label="Email" htmlFor="inv-email" error={fe.email}>
          <Input id="inv-email" name="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" />
        </Field>
        <fieldset>
          <legend className="text-[13px] font-medium text-fg">Invite them as</legend>
          <input type="hidden" name="role" value={role} />
          <div className="mt-1.5 grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Invite them as" data-tour="invite-role">
            {INVITE_ROLES.filter((r) => isOwner || !r.ownerOnly).map((r) => (
              <button
                key={r.value}
                type="button"
                role="radio"
                aria-checked={role === r.value}
                onClick={() => setRole(r.value)}
                data-tour={`invite-role-${r.value}`}
                className={cn(
                  "rounded-xl border p-3 text-left transition-colors",
                  role === r.value ? "border-primary bg-[color-mix(in_oklab,var(--primary)_6%,var(--surface))]" : "border-border hover:bg-surface-2",
                )}
              >
                <span className="flex items-center justify-between gap-2 text-sm font-medium">
                  {r.label}
                  {r.value === "owner" && <span className="rounded-full bg-st-low-soft px-2 py-0.5 text-[11px] font-medium text-st-low-ink">Free · no seat</span>}
                </span>
                <span className="mt-0.5 block text-xs text-muted">{r.description}</span>
              </button>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <Field label="Link to employee record" htmlFor="inv-emp" optional tip="Connects their login to an existing employee so they see their own tasks and workload.">
            <Select
              id="inv-emp"
              name="employeeId"
              value={employeeId}
              onChange={(e) => {
                setEmployeeId(e.target.value);
                const em = employees.find((x) => x.id === e.target.value)?.email;
                if (em && !email) setEmail(em);
              }}
            >
              <option value="">Match by email / create new</option>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>{e.name}</option>
              ))}
            </Select>
          </Field>
          <span data-tour="invite-send">
            <SubmitButton pendingText="Inviting…">{role === "owner" ? "Invite co-owner" : "Send invite"}</SubmitButton>
          </span>
        </div>
      </form>
      {state?.error && <p className="rounded-lg bg-st-over-soft px-3 py-2 text-sm text-st-over-ink" role="alert">{state.error}</p>}
      {state?.ok && state.link && (
        <div className="rounded-xl border border-border bg-surface-2 p-3" role="status">
          <p className="text-sm">{state.message}</p>
          <div className="mt-2 flex gap-2">
            <Input readOnly value={state.link} aria-label="Invitation link" onFocus={(e) => e.currentTarget.select()} className="font-mono text-xs" />
            <Button
              type="button"
              variant="secondary"
              onClick={async () => {
                await navigator.clipboard.writeText(state.link!);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
            >
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? "Copied" : "Copy"}
            </Button>
          </div>
          <p className="mt-1.5 text-xs text-subtle">This link won&apos;t be shown again. Revoke and re-invite if it&apos;s lost.</p>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
export function ProfileForm({ fullName, email }: { fullName: string; email: string }) {
  const [state, action] = useActionState(updateProfile, undefined);
  return (
    <form action={action} className="space-y-4">
      <Feedback state={state} inline={["fullName"]} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Full name" htmlFor="fullName" error={state?.fieldErrors?.fullName}>
          <Input id="fullName" name="fullName" defaultValue={fullName} required />
        </Field>
        <Field label="Email" htmlFor="pemail" tip="Your sign-in email.">
          <Input id="pemail" value={email} readOnly disabled />
        </Field>
      </div>
      <div className="flex justify-end">
        <SubmitButton pendingText="Saving…">Save profile</SubmitButton>
      </div>
    </form>
  );
}

const PREFS: { key: string; label: string; hint: string }[] = [
  { key: "task_assigned", label: "New task assigned to me", hint: "When a manager assigns you work" },
  { key: "deadline", label: "Deadline approaching", hint: "Before your tasks are due" },
  { key: "overdue", label: "Task overdue", hint: "When one of your tasks passes its deadline" },
  { key: "task_completed", label: "Task completed", hint: "When a task you created is completed" },
  { key: "workload", label: "Workload threshold reached", hint: "When your workload is near or over capacity" },
  { key: "comment", label: "Comments", hint: "New comments on your tasks" },
  { key: "invitation", label: "Workspace invitations", hint: "When you're invited to another workspace" },
];

export function NotificationPrefsForm({ prefs, emailAvailable }: { prefs: Record<string, boolean>; emailAvailable: boolean }) {
  const [values, setValues] = useState<Record<string, boolean>>(() => {
    const base: Record<string, boolean> = { email: false };
    for (const p of PREFS) base[p.key] = prefs[p.key] !== false;
    base.email = prefs.email === true;
    return base;
  });
  const [pending, start] = useTransition();
  const { toast } = useToast();
  const router = useRouter();
  function toggle(key: string) {
    const next = { ...values, [key]: !values[key] };
    setValues(next);
    start(async () => {
      const r = await updateNotificationPrefs(next);
      if (!r.ok) {
        toast("error", r.error);
        setValues(values);
      } else router.refresh();
    });
  }
  return (
    <div className="space-y-1" aria-busy={pending}>
      {PREFS.map((p) => (
        <Toggle key={p.key} label={p.label} hint={p.hint} on={values[p.key]} onClick={() => toggle(p.key)} />
      ))}
      <div className="mt-3 border-t border-border pt-3">
        <Toggle
          label="Also send these by email"
          hint={emailAvailable ? "In-app notifications are always kept. Email copies go to your sign-in address." : "Email delivery isn't configured on this server yet — in-app notifications still work."}
          on={values.email}
          onClick={() => toggle("email")}
          disabled={!emailAvailable}
        />
      </div>
    </div>
  );
}

function Toggle({ label, hint, on, onClick, disabled }: { label: string; hint: string; on: boolean; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={onClick} disabled={disabled} className="flex w-full items-center gap-4 rounded-lg px-2 py-2.5 text-left hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-60">
      <span className="flex-1">
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-xs text-muted">{hint}</span>
      </span>
      <span className={cn("relative h-5 w-9 shrink-0 rounded-full transition-colors", on ? "bg-primary" : "bg-border-strong")}>
        <span className={cn("absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform", on ? "translate-x-[18px]" : "translate-x-0.5")} />
      </span>
    </button>
  );
}

// ---------------------------------------------------------------------------
export function DangerZone({ companyName, isDemo }: { companyName: string; isDemo: boolean }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [pending, start] = useTransition();
  const { toast } = useToast();
  const router = useRouter();
  return (
    <>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-medium">Delete this workspace</p>
          <p className="text-xs text-muted">
            {isDemo ? "Removes the demo workspace and all its sample data." : "Permanently deletes all employees, tasks, projects, reports and history for this company. This can't be undone."}
          </p>
        </div>
        <Button variant="danger" onClick={() => setOpen(true)}>Delete workspace</Button>
      </div>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Delete workspace?"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button
              variant="danger"
              loading={pending}
              disabled={text.trim() !== companyName}
              onClick={() =>
                start(async () => {
                  const r = await deleteWorkspace(text);
                  if (!r.ok) toast("error", r.error);
                  else {
                    toast("success", "Workspace deleted");
                    router.push("/dashboard");
                    router.refresh();
                  }
                })
              }
            >
              Delete permanently
            </Button>
          </>
        }
      >
        <p className="mb-3 text-sm text-muted">
          Type <b className="text-fg">{companyName}</b> to confirm.
        </p>
        <Input value={text} onChange={(e) => setText(e.target.value)} aria-label="Workspace name" autoFocus />
      </Modal>
    </>
  );
}
