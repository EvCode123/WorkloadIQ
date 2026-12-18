"use client";
import { useActionState, useEffect, useState, useTransition } from "react";
import Link from "@/components/workspace";
import { CheckCircle2, Lock, Plus, Sparkles, TriangleAlert, UserCheck } from "lucide-react";
import { saveTask, suggestAssignees } from "@/lib/actions/tasks";
import type { Recommendation } from "@/lib/workload/distribution";
import type { WorkloadStatus } from "@/lib/workload/engine";
import { Modal } from "@/components/ui/modal";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { Button } from "@/components/ui/button";
import { ChipSelect } from "@/components/ui/chip-select";
import { Avatar } from "@/components/ui/avatar";
import { WorkloadBadge } from "@/components/workload/workload-badge";
import { useToast } from "@/components/ui/toast";
import { cn, formAlert } from "@/lib/utils";

export interface TaskInitial {
  id: string;
  title: string;
  description: string | null;
  projectId: string | null;
  status: "not_started" | "in_progress" | "waiting" | "completed";
  priority: "low" | "medium" | "high" | "urgent";
  estimatedHours: number;
  actualHours: number | null;
  progress: number;
  startDate: string | null;
  dueDate: string | null;
  assigneeIds: string[];
  skillIds: string[];
}

export interface PersonOption {
  id: string;
  name: string;
  pct: number;
  status: WorkloadStatus;
}

const FIT_LABEL: Record<Recommendation["fit"], { label: string; cls: string }> = {
  strong: { label: "Strong fit", cls: "bg-st-low-soft text-st-low-ink" },
  good: { label: "Good fit", cls: "bg-st-healthy-soft text-st-healthy-ink" },
  possible: { label: "Possible", cls: "bg-surface-3 text-muted" },
  not_recommended: { label: "Not recommended", cls: "bg-st-over-soft text-st-over-ink" },
};

export function TaskFormModal({
  open,
  onClose,
  initial,
  projects,
  people,
  skills,
  smartDistribution,
  defaultProjectId,
}: {
  open: boolean;
  onClose: () => void;
  initial?: TaskInitial;
  projects: { id: string; name: string }[];
  people: PersonOption[];
  skills: { id: string; name: string }[];
  smartDistribution: boolean;
  defaultProjectId?: string;
}) {
  const [state, action] = useActionState(saveTask, undefined);
  const { toast } = useToast();
  const [title, setTitle] = useState(initial?.title ?? "");
  const [estimate, setEstimate] = useState(String(initial?.estimatedHours ?? ""));
  const [due, setDue] = useState(initial?.dueDate ?? "");
  const [start, setStart] = useState(initial?.startDate ?? "");
  const [projectId, setProjectId] = useState(initial?.projectId ?? defaultProjectId ?? "");
  const [priority, setPriority] = useState<TaskInitial["priority"]>(initial?.priority ?? "medium");
  const [status, setStatus] = useState<TaskInitial["status"]>(initial?.status ?? "not_started");
  const [skillIds, setSkillIds] = useState<string[]>(initial?.skillIds ?? []);
  const [assignees, setAssignees] = useState<string[]>(initial?.assigneeIds ?? []);
  const [recs, setRecs] = useState<Recommendation[] | null>(null);
  const [recError, setRecError] = useState<string | null>(null);
  const [suggesting, startSuggest] = useTransition();

  useEffect(() => {
    if (state?.ok) {
      toast("success", initial ? "Task updated" : "Task created");
      onClose();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  const fe = state?.fieldErrors ?? {};
  const alert = formAlert(state, ["assigneeIds", "description", "dueDate", "estimatedHours", "startDate", "title"]);

  function suggest() {
    setRecError(null);
    if (!estimate || Number(estimate) <= 0) {
      setRecError("Enter an estimated number of hours first — suggestions depend on how much work this is.");
      return;
    }
    startSuggest(async () => {
      const res = await suggestAssignees({
        title,
        estimatedHours: Number(estimate),
        dueDate: due || null,
        startDate: start || null,
        projectId: projectId || null,
        skillIds,
        priority,
        excludeEmployeeIds: [],
      });
      if (res.ok) setRecs(res.data ?? []);
      else setRecError(res.error === "UPGRADE" ? "Smart Distribution is available on the Growth plan." : res.error);
    });
  }

  return (
    <Modal open={open} onClose={onClose} title={initial ? "Edit task" : "New task"} size="xl">
      <form action={action} noValidate className="grid gap-6 lg:grid-cols-[1fr_320px]">
        {initial && <input type="hidden" name="id" value={initial.id} />}
        <div className="space-y-4">
          {alert && <p className="rounded-lg bg-st-over-soft px-3 py-2 text-sm text-st-over-ink" role="alert">{alert}</p>}
          <Field label="Task name" htmlFor="title" error={fe.title}>
            <Input id="title" name="title" value={title} onChange={(e) => setTitle(e.target.value)} required autoFocus placeholder="e.g. Prepare weekly stock report" />
          </Field>
          <Field label="Description" htmlFor="description" optional error={fe.description}>
            <Textarea id="description" name="description" defaultValue={initial?.description ?? ""} placeholder="What needs to be done? Add context, links or acceptance criteria." />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Project" htmlFor="projectId" optional>
              <Select id="projectId" name="projectId" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                <option value="">No project</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="Priority" htmlFor="priority">
              <Select id="priority" name="priority" value={priority} onChange={(e) => setPriority(e.target.value as TaskInitial["priority"])}>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </Select>
            </Field>
            <Field label="Estimated hours" htmlFor="estimatedHours" error={fe.estimatedHours} tip="Total effort to complete the task. Shared tasks are split evenly between assignees in workload calculations.">
              <Input id="estimatedHours" name="estimatedHours" type="number" min={0} step="0.25" value={estimate} onChange={(e) => setEstimate(e.target.value)} placeholder="4" />
            </Field>
            <Field label="Status" htmlFor="status">
              <Select id="status" name="status" value={status} onChange={(e) => setStatus(e.target.value as TaskInitial["status"])}>
                <option value="not_started">Not Started</option>
                <option value="in_progress">In Progress</option>
                <option value="waiting">Waiting</option>
                <option value="completed">Completed</option>
              </Select>
            </Field>
            <Field label="Start date" htmlFor="startDate" optional error={fe.startDate} tip="If set, work is scheduled from this date rather than today.">
              <Input id="startDate" name="startDate" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
            </Field>
            <Field label="Deadline" htmlFor="dueDate" optional error={fe.dueDate}>
              <Input id="dueDate" name="dueDate" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
            </Field>
            {initial && (
              <>
                <Field label="Progress (%)" htmlFor="progress" tip="Remaining work = estimate × (1 − progress).">
                  <Input id="progress" name="progress" type="number" min={0} max={100} step={5} defaultValue={initial.progress} />
                </Field>
                <Field label="Actual hours" htmlFor="actualHours" optional>
                  <Input id="actualHours" name="actualHours" type="number" min={0} step="0.25" defaultValue={initial.actualHours ?? ""} />
                </Field>
              </>
            )}
          </div>
          <Field label="Required skills" optional tip="Smart Distribution favours people with these skills.">
            <ChipSelect name="skillIds" options={skills.map((s) => ({ value: s.id, label: s.name }))} value={skillIds} onChange={setSkillIds} emptyText="No skills defined yet." />
          </Field>
          <div data-tour="task-assignees">
          <Field label="Assigned to" error={fe.assigneeIds} tip="Assign one or more people. The percentage is each person's current workload.">
            <ChipSelect
              name="assigneeIds"
              options={people.map((p) => ({ value: p.id, label: p.name, hint: `${p.pct}%` }))}
              value={assignees}
              onChange={setAssignees}
              emptyText="Add employees first to assign work."
              searchable
            />
          </Field>
          </div>
        </div>

        {/* Smart Distribution panel */}
        <aside className="rounded-2xl border border-border bg-surface-2 p-4 lg:self-start" data-tour="task-suggestions">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-accent" />
            <h3 className="text-sm font-semibold">Smart Distribution</h3>
          </div>
          <p className="mt-1 text-xs text-muted">Ranks people by capacity before the deadline, skills, department and current load. You decide who gets the work.</p>
          {!smartDistribution ? (
            <div className="mt-4 rounded-xl border border-dashed border-border-strong p-3 text-center text-xs text-muted">
              <Lock className="mx-auto mb-1.5 h-4 w-4" />
              Available on Growth and Business plans.{" "}
              <Link href="/billing" className="font-medium text-primary hover:underline">See plans</Link>
            </div>
          ) : (
            <>
              <Button type="button" variant="soft" size="sm" className="mt-3 w-full" onClick={suggest} loading={suggesting} data-tour="suggest-button">
                {!suggesting && <Sparkles className="h-3.5 w-3.5" />} Suggest assignees
              </Button>
              {recError && <p className="mt-2 text-xs text-st-high-ink">{recError}</p>}
              {recs && recs.length === 0 && <p className="mt-3 text-xs text-muted">No active employees with available capacity were found.</p>}
              {recs && recs.length > 0 && (
                <ul className="-mr-1 mt-3 max-h-[480px] space-y-2.5 overflow-y-auto pr-1 scrollbar-thin" data-tour="suggestion-list">
                  {recs.map((r) => {
                    const chosen = assignees.includes(r.employeeId);
                    return (
                      <li key={r.employeeId} className="rounded-xl border border-border bg-surface p-3">
                        <div className="flex items-center gap-2">
                          <Avatar name={r.name} size={28} />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium">{r.name}</p>
                            <p className="truncate text-[11px] text-muted">{r.jobTitle ?? r.departmentName ?? ""}</p>
                          </div>
                          <span className={cn("rounded-full px-1.5 py-0.5 text-[10px] font-semibold", FIT_LABEL[r.fit].cls)}>{FIT_LABEL[r.fit].label}</span>
                        </div>
                        <div className="mt-2 flex items-center gap-2 text-[11px] text-muted">
                          <WorkloadBadge status={r.currentStatus} />
                          <span className="tabular">{r.currentPct}% → {r.projectedPct}%</span>
                          <span className="ml-auto tabular">{r.availableHoursWeek}h free</span>
                        </div>
                        <ul className="mt-2 space-y-1">
                          {r.reasons.slice(0, 3).map((x) => (
                            <li key={x} className="flex gap-1.5 text-[11.5px] leading-snug text-fg">
                              <CheckCircle2 className="mt-px h-3 w-3 shrink-0 text-st-low" /> {x}
                            </li>
                          ))}
                          {r.warnings.slice(0, 2).map((x) => (
                            <li key={x} className="flex gap-1.5 text-[11.5px] leading-snug text-st-high-ink">
                              <TriangleAlert className="mt-px h-3 w-3 shrink-0" /> {x}
                            </li>
                          ))}
                        </ul>
                        <Button
                          type="button"
                          size="sm"
                          variant={chosen ? "secondary" : "outline"}
                          className="mt-2.5 w-full"
                          data-tour="suggestion-assign"
                          onClick={() => setAssignees((a) => (chosen ? a.filter((x) => x !== r.employeeId) : [...a, r.employeeId]))}
                        >
                          {chosen ? <><UserCheck className="h-3.5 w-3.5" /> Added — click to remove</> : <><Plus className="h-3.5 w-3.5" /> Assign {r.name.split(" ")[0]}</>}
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
        </aside>

        <div className="flex justify-end gap-2 border-t border-border pt-4 lg:col-span-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <span className="inline-flex" data-tour="task-save"><SubmitButton pendingText="Saving…">{initial ? "Save changes" : "Create task"}</SubmitButton></span>
        </div>
      </form>
    </Modal>
  );
}
