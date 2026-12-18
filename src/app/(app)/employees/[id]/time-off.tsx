"use client";
import { useActionState, useEffect, useState, useTransition } from "react";
import { Plus, Trash2 } from "lucide-react";
import { addTimeOff, deleteTimeOff } from "@/lib/actions/employees";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { useToast } from "@/components/ui/toast";
import { formatDate } from "@/lib/workload/dates";

export function TimeOffManager({
  employeeId,
  items,
  canEdit,
  today,
}: {
  employeeId: string;
  items: { id: string; startDate: string; endDate: string; note: string | null }[];
  canEdit: boolean;
  today: string;
}) {
  const [adding, setAdding] = useState(false);
  const [state, action] = useActionState(addTimeOff, undefined);
  const [pending, start] = useTransition();
  const { toast } = useToast();
  useEffect(() => {
    if (state?.ok) {
      toast("success", "Time off added");
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setAdding(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  return (
    <div className="space-y-3">
      {items.length === 0 && !adding && <p className="text-sm text-muted">No time off recorded. Available every working day.</p>}
      <ul className="space-y-2">
        {items.map((t) => {
          const past = t.endDate < today;
          return (
            <li key={t.id} className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2">
              <div className={past ? "opacity-60" : ""}>
                <p className="text-sm font-medium">
                  {formatDate(t.startDate)}
                  {t.endDate !== t.startDate && ` – ${formatDate(t.endDate)}`}
                  {t.startDate <= today && t.endDate >= today && <span className="ml-2 rounded-full bg-st-high-soft px-1.5 py-px text-[11px] text-st-high-ink">Now</span>}
                </p>
                {t.note && <p className="text-xs text-muted">{t.note}</p>}
              </div>
              {canEdit && (
                <button
                  className="rounded-md p-1.5 text-subtle hover:bg-st-over-soft hover:text-st-over-ink"
                  aria-label="Remove time off"
                  disabled={pending}
                  onClick={() =>
                    start(async () => {
                      const r = await deleteTimeOff(t.id, employeeId);
                      if (!r.ok) toast("error", r.error);
                    })
                  }
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {canEdit &&
        (adding ? (
          <form action={action} className="space-y-3 rounded-xl border border-border bg-surface-2 p-3" noValidate>
            <input type="hidden" name="employeeId" value={employeeId} />
            {state?.error && <p className="text-xs text-st-over-ink">{state.error}</p>}
            <div className="grid grid-cols-2 gap-2">
              <Field label="From" htmlFor="startDate" error={state?.fieldErrors?.startDate}>
                <Input id="startDate" name="startDate" type="date" defaultValue={today} />
              </Field>
              <Field label="To" htmlFor="endDate" error={state?.fieldErrors?.endDate}>
                <Input id="endDate" name="endDate" type="date" defaultValue={today} />
              </Field>
            </div>
            <Field label="Note" htmlFor="note" optional>
              <Input id="note" name="note" placeholder="e.g. Vacation, training" maxLength={200} />
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setAdding(false)}>Cancel</Button>
              <span className="inline-flex" data-tour="time-off-save"><SubmitButton size="sm">Save</SubmitButton></span>
            </div>
          </form>
        ) : (
          <Button variant="outline" size="sm" onClick={() => setAdding(true)} data-tour="add-time-off">
            <Plus className="h-3.5 w-3.5" /> Add time off
          </Button>
        ))}
    </div>
  );
}
