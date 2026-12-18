"use client";
import { createContext, useCallback, useContext, useMemo, useState, useTransition } from "react";
import { Eye, EyeOff, Lock, Repeat2, UserRound, Users } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { useAppRouter } from "@/components/workspace";
import { startEmployeeView, exitEmployeeView } from "@/lib/actions/preview";
import { cn } from "@/lib/utils";

export interface ViewAsPerson {
  id: string;
  name: string;
  title: string | null;
}

interface Current {
  employeeId: string | null;
  name: string | null;
}

interface Ctx {
  /** Open the "View as employee" picker, optionally with someone already chosen. */
  open: (employeeId?: string) => void;
  current: Current | null;
}

const EmployeeViewContext = createContext<Ctx | null>(null);

/** Null for people who can't use employee view (employees themselves). */
export function useEmployeeView() {
  return useContext(EmployeeViewContext);
}

export function EmployeeViewProvider({
  companyId,
  people,
  current,
  children,
}: {
  companyId: string;
  people: ViewAsPerson[];
  current: Current | null;
  children: React.ReactNode;
}) {
  const [isOpen, setOpen] = useState(false);
  const [mode, setMode] = useState<"person" | "generic">("person");
  const [personId, setPersonId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useAppRouter();

  const open = useCallback(
    (employeeId?: string) => {
      setError(null);
      const preset = employeeId ?? current?.employeeId ?? "";
      setPersonId(preset || people[0]?.id || "");
      setMode(employeeId || current?.employeeId || (!current && people.length > 0) ? "person" : "generic");
      setOpen(true);
    },
    [current, people],
  );

  function submit() {
    const who = mode === "generic" ? "generic" : personId;
    if (!who) {
      setError("Choose a person, or pick “Any employee”.");
      return;
    }
    start(async () => {
      const res = await startEmployeeView({ companyId, who });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setOpen(false);
      // The cookie is set; load the employee's home page with their view.
      router.push("/my-work");
      router.refresh();
    });
  }

  const value = useMemo(() => ({ open, current }), [open, current]);

  return (
    <EmployeeViewContext.Provider value={value}>
      {children}
      <Modal
        open={isOpen}
        onClose={() => setOpen(false)}
        title="View as employee"
        description="See WorkloadIQ the way an employee does. It's read-only: nothing you click can change anything, and you can leave at any time."
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={pending} data-tour="view-as-start">
              <Eye className="h-4 w-4" /> {pending ? "Opening…" : "Start employee view"}
            </Button>
          </>
        }
      >
        <div className="space-y-3" role="radiogroup" aria-label="Who to view as" data-tour="view-as-choice">
          <Choice
            checked={mode === "person"}
            onSelect={() => setMode("person")}
            icon={UserRound}
            title="A specific person"
            body="See exactly what they see: their tasks, deadlines and workload. Colleagues appear by name only, just as they do for them."
            disabled={people.length === 0}
          >
            {people.length === 0 ? (
              <p className="text-xs text-muted">Add employees first to view as one of them.</p>
            ) : (
              <Select
                aria-label="Employee"
                value={personId}
                onChange={(e) => {
                  setPersonId(e.target.value);
                  setMode("person");
                }}
                data-tour="view-as-person"
              >
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.title ? ` — ${p.title}` : ""}
                  </option>
                ))}
              </Select>
            )}
          </Choice>
          <Choice
            checked={mode === "generic"}
            onSelect={() => setMode("generic")}
            icon={Users}
            title="Any employee (no one's data)"
            body="See the pages and menus an employee gets, without anyone's tasks or details. Useful for showing someone around."
            tour="view-as-generic"
          />
          {error && (
            <p role="alert" className="text-sm text-st-over-ink">
              {error}
            </p>
          )}
        </div>
      </Modal>
    </EmployeeViewContext.Provider>
  );
}

function Choice({
  checked,
  onSelect,
  icon: Icon,
  title,
  body,
  disabled,
  tour,
  children,
}: {
  checked: boolean;
  onSelect: () => void;
  icon: typeof Eye;
  title: string;
  body: string;
  disabled?: boolean;
  tour?: string;
  children?: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border p-3.5 transition-colors",
        checked ? "border-primary bg-[color-mix(in_oklab,var(--primary)_6%,var(--surface))]" : "border-border",
        disabled && "opacity-60",
      )}
    >
      <button
        type="button"
        role="radio"
        aria-checked={checked}
        disabled={disabled}
        onClick={onSelect}
        className="flex w-full items-start gap-3 text-left"
        data-tour={tour}
      >
        <span
          className={cn(
            "mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full border",
            checked ? "border-primary" : "border-border-strong",
          )}
          aria-hidden="true"
        >
          {checked && <span className="h-2 w-2 rounded-full bg-primary" />}
        </span>
        <span className="min-w-0">
          <span className="flex items-center gap-1.5 text-sm font-medium">
            <Icon className="h-4 w-4 text-muted" aria-hidden="true" /> {title}
          </span>
          <span className="mt-0.5 block text-xs text-muted">{body}</span>
        </span>
      </button>
      {children && <div className="mt-3 pl-7">{children}</div>}
    </div>
  );
}

/** Topbar button that opens the picker. Hidden in employee view (the banner has the controls). */
export function ViewAsButton() {
  const ev = useEmployeeView();
  if (!ev || ev.current) return null;
  return (
    <button
      type="button"
      onClick={() => ev.open()}
      className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-muted hover:bg-surface-3 hover:text-fg"
      title="See the app the way an employee does"
      data-tour="view-as"
    >
      <Eye className="h-4 w-4" aria-hidden="true" />
      <span className="hidden xl:inline">View as employee</span>
      <span className="sr-only xl:hidden">View as employee</span>
    </button>
  );
}

/** Shown on every page while in employee view. */
export function EmployeeViewBanner() {
  const ev = useEmployeeView();
  const router = useAppRouter();
  const [pending, start] = useTransition();
  if (!ev?.current) return null;
  const { name } = ev.current;

  function exit() {
    start(async () => {
      await exitEmployeeView();
      router.push("/dashboard");
      router.refresh();
    });
  }

  return (
    <div
      className="sticky top-16 z-20 flex flex-wrap items-center justify-center gap-x-3 gap-y-2 border-b border-amber-300/60 bg-amber-50 px-4 py-2 text-center text-[13px] text-amber-950 dark:border-amber-400/30 dark:bg-amber-950/60 dark:text-amber-100"
      role="status"
      data-tour="view-as-banner"
    >
      <span className="inline-flex items-center gap-1.5">
        <Eye className="h-4 w-4" aria-hidden="true" />
        <span>
          <strong>Employee view</strong>
          {name ? <> — you&apos;re seeing what <strong>{name}</strong> sees.</> : <> — what any employee sees, without anyone&apos;s data.</>}
        </span>
      </span>
      <span className="inline-flex items-center gap-1 text-xs opacity-80">
        <Lock className="h-3.5 w-3.5" aria-hidden="true" /> Read-only
      </span>
      <span className="inline-flex gap-2">
        <button
          type="button"
          onClick={() => ev.open()}
          className="inline-flex items-center gap-1 rounded-md border border-current/25 px-2 py-0.5 text-xs font-medium hover:bg-black/5 dark:hover:bg-white/10"
          data-tour="view-as-switch"
        >
          <Repeat2 className="h-3.5 w-3.5" aria-hidden="true" /> Switch
        </button>
        <button
          type="button"
          onClick={exit}
          disabled={pending}
          className="inline-flex items-center gap-1 rounded-md bg-amber-900 px-2 py-0.5 text-xs font-medium text-white hover:bg-amber-950 dark:bg-amber-200 dark:text-amber-950"
          data-tour="view-as-exit"
        >
          <EyeOff className="h-3.5 w-3.5" aria-hidden="true" /> {pending ? "Leaving…" : "Exit employee view"}
        </button>
      </span>
    </div>
  );
}
