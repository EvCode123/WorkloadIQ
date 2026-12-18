"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateTaskProgress } from "@/lib/actions/tasks";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";

type Status = "not_started" | "in_progress" | "waiting" | "completed";

export function ProgressForm(props: {
  taskId: string;
  status: Status;
  progress: number;
  actualHours: number | null;
  waitingOnEmployeeId: string | null;
  waitingReason: string | null;
  people: { id: string; name: string }[];
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [status, setStatus] = useState<Status>(props.status);
  const [progress, setProgress] = useState(props.progress);
  const [actual, setActual] = useState(props.actualHours != null ? String(props.actualHours) : "");
  const [waitingOn, setWaitingOn] = useState(props.waitingOnEmployeeId ?? "");
  const [reason, setReason] = useState(props.waitingReason ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const dirty =
    status !== props.status ||
    progress !== props.progress ||
    actual !== (props.actualHours != null ? String(props.actualHours) : "") ||
    waitingOn !== (props.waitingOnEmployeeId ?? "") ||
    reason !== (props.waitingReason ?? "");

  function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await updateTaskProgress(props.taskId, {
        status,
        progress: status === "completed" ? 100 : progress,
        actualHours: actual,
        waitingOnEmployeeId: status === "waiting" ? waitingOn : "",
        waitingReason: status === "waiting" ? reason : "",
      });
      if (!res.ok) setError(res.error);
      else {
        toast("success", status === "completed" && props.status !== "completed" ? "Task completed — nice work" : "Progress saved");
        router.refresh();
      }
    });
  }

  return (
    <form onSubmit={save} className="space-y-4">
      {error && <p className="rounded-lg bg-st-over-soft px-3 py-2 text-sm text-st-over-ink" role="alert">{error}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Status" htmlFor="p-status">
          <Select
            id="p-status"
            value={status}
            onChange={(e) => {
              const s = e.target.value as Status;
              setStatus(s);
              if (s === "completed") setProgress(100);
              else if (progress === 100) setProgress(90);
            }}
          >
            <option value="not_started">Not Started</option>
            <option value="in_progress">In Progress</option>
            <option value="waiting">Waiting</option>
            <option value="completed">Completed</option>
          </Select>
        </Field>
        <Field label="Actual hours spent" htmlFor="p-actual" optional tip="Helps compare estimates against reality in reports.">
          <Input id="p-actual" type="number" min={0} step="0.25" value={actual} onChange={(e) => setActual(e.target.value)} placeholder="0" />
        </Field>
      </div>
      <Field label={`Progress: ${status === "completed" ? 100 : progress}%`} htmlFor="p-progress" tip="Remaining hours = estimate × (1 − progress). This is what drives workload.">
        <input
          id="p-progress"
          type="range"
          min={0}
          max={100}
          step={5}
          value={status === "completed" ? 100 : progress}
          disabled={status === "completed"}
          onChange={(e) => {
            const v = Number(e.target.value);
            setProgress(v);
            if (v > 0 && status === "not_started") setStatus("in_progress");
          }}
          className="w-full accent-[var(--primary)]"
        />
      </Field>
      {status === "waiting" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Waiting on" htmlFor="p-waiting" optional tip="Used by Bottleneck Detection to spot work stuck behind one person.">
            <Select id="p-waiting" value={waitingOn} onChange={(e) => setWaitingOn(e.target.value)}>
              <option value="">Someone outside the team / not a person</option>
              {props.people.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Reason" htmlFor="p-reason" optional>
            <Input id="p-reason" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Waiting for supplier quote" />
          </Field>
        </div>
      )}
      <div className="flex justify-end">
        <Button type="submit" loading={pending} disabled={!dirty}>
          Save progress
        </Button>
      </div>
    </form>
  );
}
