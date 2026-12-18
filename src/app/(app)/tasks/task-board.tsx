"use client";
import { useMemo, useOptimistic, useState, useTransition } from "react";
import Link from "@/components/workspace";
import { useRouter } from "next/navigation";
import { ArrowDownUp, CalendarClock, Columns3, List, Search, X } from "lucide-react";
import type { TaskRow } from "@/lib/data/rows";
import { setTaskStatus } from "@/lib/actions/tasks";
import { addDays, daysBetween, formatDate } from "@/lib/workload/dates";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Segmented } from "@/components/ui/tabs";
import { Avatar } from "@/components/ui/avatar";
import { Tooltip } from "@/components/ui/tooltip";
import { EmptyState } from "@/components/ui/empty-state";
import { useToast } from "@/components/ui/toast";
import { PriorityBadge, STATUS_LABEL, TaskStatusPill } from "@/components/workload/task-pills";
import { cn, formatHours } from "@/lib/utils";

type Status = TaskRow["status"];
const COLUMNS: Status[] = ["not_started", "in_progress", "waiting", "completed"];
const PRIORITY_RANK = { urgent: 0, high: 1, medium: 2, low: 3 } as const;
type SortKey = "due" | "priority" | "title" | "remaining" | "updated";

export function TaskBoard({
  rows,
  canManage,
  myEmployeeId,
  people,
  projects,
  today,
  warningDays,
  initial,
}: {
  rows: TaskRow[];
  canManage: boolean;
  myEmployeeId: string | null;
  people: { id: string; name: string }[];
  projects: { id: string; name: string }[];
  today: string;
  warningDays: number;
  initial: { employee?: string; status?: string; project?: string; view: "list" | "board" };
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [view, setView] = useState<"list" | "board">(initial.view);
  const [q, setQ] = useState("");
  const [employee, setEmployee] = useState(initial.employee ?? "");
  const [status, setStatus] = useState(initial.status ?? (initial.view === "board" ? "" : "open"));
  const [priority, setPriority] = useState("");
  const [deadline, setDeadline] = useState("");
  const [project, setProject] = useState(initial.project ?? "");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "due", dir: 1 });
  const [, startTransition] = useTransition();
  const [optimisticRows, applyOptimistic] = useOptimistic(rows, (state, u: { id: string; status: Status }) =>
    state.map((r) => (r.id === u.id ? { ...r, status: u.status, overdue: u.status === "completed" ? false : r.overdue } : r)),
  );

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const weekEnd = addDays(today, 6);
    return optimisticRows.filter((r) => {
      if (needle && !r.title.toLowerCase().includes(needle) && !(r.projectName ?? "").toLowerCase().includes(needle)) return false;
      if (employee === "unassigned" ? r.assignees.length > 0 : employee && !r.assignees.some((a) => a.id === employee)) return false;
      if (status === "open" && r.status === "completed") return false;
      if (status === "overdue" && !r.overdue) return false;
      if (status && !["open", "overdue"].includes(status) && r.status !== status) return false;
      if (priority && r.priority !== priority) return false;
      if (project === "none" ? r.projectId : project && r.projectId !== project) return false;
      if (deadline) {
        if (deadline === "none") return !r.dueDate;
        if (!r.dueDate) return false;
        if (deadline === "overdue") return r.overdue;
        if (deadline === "today") return r.dueDate === today;
        if (deadline === "week") return r.dueDate >= today && r.dueDate <= weekEnd;
        if (deadline === "month") return r.dueDate >= today && r.dueDate <= addDays(today, 29);
      }
      return true;
    });
  }, [optimisticRows, q, employee, status, priority, deadline, project, today]);

  const sorted = useMemo(() => {
    const list = [...filtered];
    const { key, dir } = sort;
    list.sort((a, b) => {
      let c = 0;
      if (key === "due") c = (a.dueDate ?? "9999") < (b.dueDate ?? "9999") ? -1 : (a.dueDate ?? "9999") > (b.dueDate ?? "9999") ? 1 : 0;
      else if (key === "priority") c = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
      else if (key === "title") c = a.title.localeCompare(b.title);
      else if (key === "remaining") c = a.remainingHours - b.remainingHours;
      else if (key === "updated") c = a.updatedAt < b.updatedAt ? 1 : -1;
      return c * dir || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    });
    return list;
  }, [filtered, sort]);

  const canChange = (r: TaskRow) => canManage || (!!myEmployeeId && r.assignees.some((a) => a.id === myEmployeeId));

  function move(r: TaskRow, to: Status) {
    if (r.status === to) return;
    if (!canChange(r)) {
      toast("error", "You can only move tasks assigned to you.");
      return;
    }
    startTransition(async () => {
      applyOptimistic({ id: r.id, status: to });
      const res = await setTaskStatus(r.id, to);
      if (!res.ok) toast("error", res.error);
      else {
        toast("success", `Moved to ${STATUS_LABEL[to]}`);
        router.refresh();
      }
    });
  }

  const activeFilters = [q, employee, status && status !== "open" ? status : "", priority, deadline, project].filter(Boolean).length;
  const clear = () => {
    setQ("");
    setEmployee("");
    setStatus(view === "board" ? "" : "open");
    setPriority("");
    setDeadline("");
    setProject("");
  };

  return (
    <div className="space-y-4">
      {/* Filter bar */}
      <Card className="p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[180px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tasks or projects" className="pl-8" aria-label="Search tasks" />
          </div>
          {canManage && (
            <Select value={employee} onChange={(e) => setEmployee(e.target.value)} aria-label="Filter by employee" className="w-auto min-w-[150px]">
              <option value="">Everyone</option>
              <option value="unassigned">Unassigned</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </Select>
          )}
          <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status" className="w-auto">
            <option value="">All statuses</option>
            <option value="open">Open (not completed)</option>
            <option value="not_started">Not Started</option>
            <option value="in_progress">In Progress</option>
            <option value="waiting">Waiting</option>
            <option value="overdue">Overdue</option>
            <option value="completed">Completed</option>
          </Select>
          <Select value={priority} onChange={(e) => setPriority(e.target.value)} aria-label="Filter by priority" className="w-auto">
            <option value="">Any priority</option>
            <option value="urgent">Urgent</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </Select>
          <Select value={deadline} onChange={(e) => setDeadline(e.target.value)} aria-label="Filter by deadline" className="w-auto">
            <option value="">Any deadline</option>
            <option value="overdue">Past due</option>
            <option value="today">Due today</option>
            <option value="week">Due in next 7 days</option>
            <option value="month">Due in next 30 days</option>
            <option value="none">No deadline</option>
          </Select>
          {projects.length > 0 && (
            <Select value={project} onChange={(e) => setProject(e.target.value)} aria-label="Filter by project" className="w-auto min-w-[130px]">
              <option value="">All projects</option>
              <option value="none">No project</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </Select>
          )}
          {activeFilters > 0 && (
            <button onClick={clear} className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-muted hover:bg-surface-3 hover:text-fg">
              <X className="h-3.5 w-3.5" /> Clear
            </button>
          )}
          <div className="ml-auto">
            <Segmented
              value={view}
              onChange={(v) => {
                setView(v);
                if (v === "board" && status === "open") setStatus("");
              }}
              options={[
                { value: "list", label: "List", icon: <List className="h-3.5 w-3.5" /> },
                { value: "board", label: "Board", icon: <Columns3 className="h-3.5 w-3.5" /> },
              ]}
            />
          </div>
        </div>
      </Card>

      {view === "list" ? (
        <ListView rows={sorted} sort={sort} setSort={setSort} today={today} warningDays={warningDays} canChange={canChange} onMove={move} />
      ) : (
        <BoardView rows={sorted} today={today} warningDays={warningDays} canChange={canChange} onMove={move} />
      )}
      <p className="text-xs text-subtle">
        Showing {filtered.length} of {rows.length} tasks. “Overdue” is calculated automatically from the deadline — it isn’t a status anyone sets.
      </p>
    </div>
  );
}

function DueCell({ r, today, warningDays }: { r: TaskRow; today: string; warningDays: number }) {
  if (!r.dueDate) return <span className="text-subtle">No deadline</span>;
  const d = daysBetween(today, r.dueDate);
  const label = formatDate(r.dueDate);
  if (r.status === "completed") return <span className="text-muted">{label}</span>;
  if (r.overdue)
    return (
      <span className="font-medium text-st-over-ink">
        {label} · {-d}d late
      </span>
    );
  if (d <= warningDays)
    return (
      <span className="inline-flex items-center gap-1 font-medium text-st-high-ink">
        <CalendarClock className="h-3.5 w-3.5" />
        {d === 0 ? "Today" : d === 1 ? "Tomorrow" : `${label} · ${d}d`}
      </span>
    );
  return <span className="text-fg">{label}</span>;
}

function Assignees({ people, max = 3 }: { people: TaskRow["assignees"]; max?: number }) {
  if (people.length === 0) return <span className="text-xs text-st-high-ink">Unassigned</span>;
  return (
    <Tooltip content={people.map((p) => p.name).join(", ")}>
      <span className="flex items-center -space-x-1.5">
        {people.slice(0, max).map((p) => (
          <Avatar key={p.id} name={p.name} size={24} />
        ))}
        {people.length > max && <span className="pl-2.5 text-xs text-muted">+{people.length - max}</span>}
      </span>
    </Tooltip>
  );
}

function ProjectTag({ r }: { r: TaskRow }) {
  if (!r.projectName) return null;
  return (
    <span className="flex min-w-0 max-w-full items-center gap-1.5 text-xs text-muted">
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: r.projectColor ?? "var(--muted)" }} />
      <span className="truncate">{r.projectName}</span>
    </span>
  );
}

function SortHeader({
  k,
  sort,
  setSort,
  children,
  className,
}: {
  k: SortKey;
  sort: { key: SortKey; dir: 1 | -1 };
  setSort: (s: { key: SortKey; dir: 1 | -1 }) => void;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <th className={cn("px-3 py-2.5 font-medium", className)} aria-sort={sort.key === k ? (sort.dir === 1 ? "ascending" : "descending") : undefined}>
      <button
        className={cn("inline-flex items-center gap-1 hover:text-fg", sort.key === k && "text-fg")}
        onClick={() => setSort({ key: k, dir: sort.key === k ? ((sort.dir * -1) as 1 | -1) : 1 })}
      >
        {children}
        <ArrowDownUp className="h-3 w-3 opacity-60" />
      </button>
    </th>
  );
}

function ListView({
  rows,
  sort,
  setSort,
  today,
  warningDays,
  canChange,
  onMove,
}: {
  rows: TaskRow[];
  sort: { key: SortKey; dir: 1 | -1 };
  setSort: (s: { key: SortKey; dir: 1 | -1 }) => void;
  today: string;
  warningDays: number;
  canChange: (r: TaskRow) => boolean;
  onMove: (r: TaskRow, s: Status) => void;
}) {
  if (rows.length === 0)
    return (
      <Card>
        <EmptyState icon={Search} title="No tasks match these filters" description="Try clearing a filter or searching for something else." compact />
      </Card>
    );
  return (
    <Card className="overflow-hidden">
      {/* Desktop table */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <thead className="border-b border-border bg-surface-2 text-left text-xs text-muted">
            <tr>
              <SortHeader sort={sort} setSort={setSort} k="title" className="pl-4">Task</SortHeader>
              <th className="px-3 py-2.5 font-medium">Assigned</th>
              <th className="px-3 py-2.5 font-medium">Status</th>
              <SortHeader sort={sort} setSort={setSort} k="priority">Priority</SortHeader>
              <SortHeader sort={sort} setSort={setSort} k="due">Deadline</SortHeader>
              <SortHeader sort={sort} setSort={setSort} k="remaining" className="text-right">Remaining</SortHeader>
              <th className="px-3 py-2.5 pr-4 font-medium">Progress</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((r) => (
              <tr key={r.id} className="group hover:bg-surface-2">
                <td className="max-w-[320px] px-3 py-2.5 pl-4">
                  <Link href={`/tasks/${r.id}`} className="block truncate font-medium text-fg hover:text-primary">
                    {r.title}
                  </Link>
                  <ProjectTag r={r} />
                </td>
                <td className="px-3 py-2.5">
                  <Assignees people={r.assignees} />
                </td>
                <td className="px-3 py-2.5">
                  {canChange(r) ? (
                    <StatusSelect r={r} onMove={onMove} />
                  ) : (
                    <TaskStatusPill status={r.overdue ? "overdue" : r.status} />
                  )}
                </td>
                <td className="px-3 py-2.5">
                  <PriorityBadge priority={r.priority} />
                </td>
                <td className="whitespace-nowrap px-3 py-2.5">
                  <DueCell r={r} today={today} warningDays={warningDays} />
                </td>
                <td className="tabular px-3 py-2.5 text-right">
                  {formatHours(r.remainingHours)}
                  <span className="text-subtle"> / {formatHours(r.estimatedHours)}</span>
                </td>
                <td className="px-3 py-2.5 pr-4">
                  <ProgressBar value={r.progress} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/* Mobile cards */}
      <ul className="divide-y divide-border md:hidden">
        {rows.map((r) => (
          <li key={r.id} className="p-3.5">
            <div className="flex items-start justify-between gap-3">
              <Link href={`/tasks/${r.id}`} className="font-medium leading-snug text-fg">
                {r.title}
              </Link>
              <TaskStatusPill status={r.overdue ? "overdue" : r.status} />
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <ProjectTag r={r} />
              <PriorityBadge priority={r.priority} />
              <DueCell r={r} today={today} warningDays={warningDays} />
              <span className="tabular text-muted">{formatHours(r.remainingHours)} left</span>
            </div>
            <div className="mt-2 flex items-center justify-between">
              <Assignees people={r.assignees} />
              {canChange(r) && <StatusSelect r={r} onMove={onMove} />}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function StatusSelect({ r, onMove }: { r: TaskRow; onMove: (r: TaskRow, s: Status) => void }) {
  return (
    <div className="flex items-center gap-1.5">
      <select
        value={r.status}
        onChange={(e) => onMove(r, e.target.value as Status)}
        aria-label={`Status of ${r.title}`}
        className="h-7 rounded-md border border-border bg-surface px-1.5 text-xs text-fg hover:border-border-strong focus:outline-none focus:ring-2 focus:ring-primary/30"
      >
        {COLUMNS.map((s) => (
          <option key={s} value={s}>{STATUS_LABEL[s]}</option>
        ))}
      </select>
      {r.overdue && <TaskStatusPill status="overdue" />}
    </div>
  );
}

function ProgressBar({ value }: { value: number }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full bg-primary" style={{ width: `${value}%` }} />
      </div>
      <span className="tabular w-8 text-xs text-muted">{value}%</span>
    </div>
  );
}

function BoardView({
  rows,
  today,
  warningDays,
  canChange,
  onMove,
}: {
  rows: TaskRow[];
  today: string;
  warningDays: number;
  canChange: (r: TaskRow) => boolean;
  onMove: (r: TaskRow, s: Status) => void;
}) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<Status | null>(null);
  const byId = new Map(rows.map((r) => [r.id, r]));
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {COLUMNS.map((col) => {
        const items = rows.filter((r) => r.status === col);
        const hours = items.reduce((s, r) => s + r.remainingHours, 0);
        return (
          <section
            key={col}
            aria-label={STATUS_LABEL[col]}
            onDragOver={(e) => {
              if (!dragId) return;
              e.preventDefault();
              setOver(col);
            }}
            onDragLeave={() => setOver((o) => (o === col ? null : o))}
            onDrop={(e) => {
              e.preventDefault();
              const r = dragId ? byId.get(dragId) : undefined;
              setOver(null);
              setDragId(null);
              if (r) onMove(r, col);
            }}
            className={cn(
              "flex min-h-[200px] flex-col rounded-2xl border border-border bg-surface-2 p-2.5 transition-colors",
              over === col && "border-primary bg-primary-soft",
            )}
          >
            <header className="mb-2 flex items-center justify-between px-1">
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                {STATUS_LABEL[col]}
                <span className="rounded-full bg-surface-3 px-1.5 text-xs font-medium text-muted">{items.length}</span>
              </h3>
              {col !== "completed" && <span className="tabular text-xs text-subtle">{formatHours(hours)} left</span>}
            </header>
            <div className="flex flex-1 flex-col gap-2">
              {items.length === 0 && <p className="px-1 py-6 text-center text-xs text-subtle">Drop tasks here</p>}
              {items.map((r) => {
                const draggable = canChange(r);
                return (
                  <article
                    key={r.id}
                    draggable={draggable}
                    onDragStart={(e) => {
                      setDragId(r.id);
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    onDragEnd={() => {
                      setDragId(null);
                      setOver(null);
                    }}
                    className={cn(
                      "rounded-xl border border-border bg-surface p-3 shadow-sm transition-shadow hover:shadow-md",
                      draggable && "cursor-grab active:cursor-grabbing",
                      dragId === r.id && "opacity-50",
                      r.overdue && "border-l-[3px] border-l-st-over",
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <Link href={`/tasks/${r.id}`} className="text-sm font-medium leading-snug text-fg hover:text-primary">
                        {r.title}
                      </Link>
                      <PriorityBadge priority={r.priority} />
                    </div>
                    <ProjectTag r={r} />
                    {r.status !== "completed" && r.progress > 0 && (
                      <div className="mt-2 h-1 overflow-hidden rounded-full bg-surface-3">
                        <div className="h-full rounded-full bg-primary" style={{ width: `${r.progress}%` }} />
                      </div>
                    )}
                    <div className="mt-2.5 flex items-center justify-between gap-2 text-xs">
                      <DueCell r={r} today={today} warningDays={warningDays} />
                      <Assignees people={r.assignees} max={2} />
                    </div>
                    {/* Keyboard / touch alternative to drag & drop */}
                    {draggable && (
                      <div className="mt-2 sm:hidden">
                        <StatusSelect r={r} onMove={onMove} />
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
