"use client";
import { useState, useTransition } from "react";
import Link from "@/components/workspace";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, X } from "lucide-react";
import type { RebalanceSuggestion } from "@/lib/workload/distribution";
import { reassignTask } from "@/lib/actions/tasks";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/avatar";
import { Modal } from "@/components/ui/modal";
import { PriorityBadge } from "@/components/workload/task-pills";
import { useToast } from "@/components/ui/toast";
import { formatDate } from "@/lib/workload/dates";
import { formatHours } from "@/lib/utils";

export function RebalanceList({ suggestions }: { suggestions: RebalanceSuggestion[] }) {
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState<RebalanceSuggestion | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const { toast } = useToast();
  const visible = suggestions.filter((s) => !dismissed.has(s.taskId));

  return (
    <>
      <ul className="divide-y divide-border">
        {visible.map((s) => (
          <li key={s.taskId} className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-center">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <Link href={`/tasks/${s.taskId}`} className="font-medium hover:text-primary">{s.taskTitle}</Link>
                <PriorityBadge priority={s.priority} />
                <span className="text-xs text-muted">
                  {formatHours(s.hours)} · {s.dueDate ? `due ${formatDate(s.dueDate)}` : "no deadline"}
                </span>
              </div>
              <ul className="mt-1.5 space-y-0.5">
                {s.reasons.map((r) => (
                  <li key={r} className="text-xs text-muted">• {r}</li>
                ))}
              </ul>
            </div>
            <div className="flex items-center gap-3 text-sm">
              <Move name={s.fromName} before={s.fromBefore} after={s.fromAfter} />
              <ArrowRight className="h-4 w-4 text-subtle" />
              <Move name={s.toName} before={s.toBefore} after={s.toAfter} />
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => setDismissed((d) => new Set(d).add(s.taskId))} aria-label="Dismiss suggestion">
                <X className="h-3.5 w-3.5" /> Dismiss
              </Button>
              <Button size="sm" onClick={() => setConfirming(s)}>
                Review & move
              </Button>
            </div>
          </li>
        ))}
        {visible.length === 0 && <li className="px-5 py-8 text-center text-sm text-muted">All suggestions handled.</li>}
      </ul>

      <Modal
        open={!!confirming}
        onClose={() => setConfirming(null)}
        title="Move this task?"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirming(null)}>Cancel</Button>
            <Button
              loading={pending}
              onClick={() => {
                const s = confirming!;
                start(async () => {
                  const res = await reassignTask(s.taskId, s.fromEmployeeId, s.toEmployeeId);
                  if (!res.ok) toast("error", res.error);
                  else {
                    toast("success", `Moved to ${s.toName}`);
                    setConfirming(null);
                    router.refresh();
                  }
                });
              }}
            >
              <Check className="h-4 w-4" /> Approve move
            </Button>
          </>
        }
      >
        {confirming && (
          <div className="space-y-3 text-sm">
            <p>
              <b>{confirming.taskTitle}</b> will be reassigned from <b>{confirming.fromName}</b> to <b>{confirming.toName}</b>. {confirming.toName} will be notified.
            </p>
            <p className="text-muted">
              Projected workload this week: {confirming.fromName} {confirming.fromBefore}% → {confirming.fromAfter}%, {confirming.toName} {confirming.toBefore}% → {confirming.toAfter}%.
            </p>
          </div>
        )}
      </Modal>
    </>
  );
}

function Move({ name, before, after }: { name: string; before: number; after: number }) {
  return (
    <span className="flex items-center gap-2">
      <Avatar name={name} size={26} />
      <span>
        <span className="block max-w-[120px] truncate text-xs font-medium">{name}</span>
        <span className="tabular block text-xs text-muted">
          {before}% → <b className="text-fg">{after}%</b>
        </span>
      </span>
    </span>
  );
}
