"use client";
import { useActionState, useEffect, useState, useTransition } from "react";
import { useAppRouter as useRouter } from "@/components/workspace";
import Link from "@/components/workspace";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { deleteProject, saveProject } from "@/lib/actions/projects";
import { Modal } from "@/components/ui/modal";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { cn, formAlert } from "@/lib/utils";

export interface ProjectInitial {
  id: string;
  name: string;
  description: string | null;
  status: "planning" | "active" | "on_hold" | "completed" | "archived";
  departmentId: string | null;
  color: string;
  startDate: string | null;
  dueDate: string | null;
}

// Categorical palette (fixed order) — stored as hex on the project.
const COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];

function ProjectFormModal({
  onClose,
  initial,
  departments,
}: {
  onClose: () => void;
  initial?: ProjectInitial;
  departments: { id: string; name: string }[];
}) {
  const [state, action] = useActionState(saveProject, undefined);
  const [color, setColor] = useState(initial?.color ?? COLORS[0]);
  const { toast } = useToast();
  const router = useRouter();
  useEffect(() => {
    if (state?.ok) {
      toast("success", initial ? "Project updated" : "Project created");
      onClose();
      if (!initial && state.id) router.push(`/projects/${state.id}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
  const fe = state?.fieldErrors ?? {};
  const alert = formAlert(state, ["description", "dueDate", "name", "startDate"]);
  const limitHit = state?.error?.includes("plan allows");

  return (
    <Modal open onClose={onClose} title={initial ? "Edit project" : "New project"} size="lg">
      <form action={action} className="space-y-4" noValidate>
        {initial && <input type="hidden" name="id" value={initial.id} />}
        {alert && (
          <p className="rounded-lg bg-st-over-soft px-3 py-2 text-sm text-st-over-ink" role="alert">
            {alert}{" "}
            {limitHit && (
              <Link href="/billing" className="font-semibold underline">
                See plans
              </Link>
            )}
          </p>
        )}
        <Field label="Project name" htmlFor="name" error={fe.name}>
          <Input id="name" name="name" defaultValue={initial?.name} required autoFocus placeholder="e.g. Spring store refit" />
        </Field>
        <Field label="Description" htmlFor="pdesc" optional error={fe.description}>
          <Textarea id="pdesc" name="description" defaultValue={initial?.description ?? ""} rows={3} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Status" htmlFor="pstatus">
            <Select id="pstatus" name="status" defaultValue={initial?.status ?? "active"}>
              <option value="planning">Planning</option>
              <option value="active">Active</option>
              <option value="on_hold">On hold</option>
              <option value="completed">Completed</option>
              <option value="archived">Archived</option>
            </Select>
          </Field>
          <Field label="Department" htmlFor="pdept" optional tip="Smart Distribution favours people from the project's department.">
            <Select id="pdept" name="departmentId" defaultValue={initial?.departmentId ?? ""}>
              <option value="">Cross-department</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Start date" htmlFor="pstart" optional error={fe.startDate}>
            <Input id="pstart" name="startDate" type="date" defaultValue={initial?.startDate ?? ""} />
          </Field>
          <Field label="Target date" htmlFor="pdue" optional error={fe.dueDate}>
            <Input id="pdue" name="dueDate" type="date" defaultValue={initial?.dueDate ?? ""} />
          </Field>
        </div>
        <Field label="Colour">
          <input type="hidden" name="color" value={color} />
          <div className="flex flex-wrap gap-2">
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Colour ${c}`}
                aria-pressed={color === c}
                onClick={() => setColor(c)}
                className={cn("h-7 w-7 rounded-full ring-offset-2 ring-offset-surface transition", color === c && "ring-2 ring-fg")}
                style={{ background: c }}
              />
            ))}
          </div>
        </Field>
        <div className="flex justify-end gap-2 border-t border-border pt-4">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <SubmitButton pendingText="Saving…">{initial ? "Save changes" : "Create project"}</SubmitButton>
        </div>
      </form>
    </Modal>
  );
}

export function NewProjectButton({ departments, autoOpen }: { departments: { id: string; name: string }[]; autoOpen?: boolean }) {
  const [open, setOpen] = useState(!!autoOpen);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus className="h-4 w-4" /> New project
      </Button>
      {open && <ProjectFormModal onClose={() => setOpen(false)} departments={departments} />}
    </>
  );
}

export function EditProjectButton({ initial, departments }: { initial: ProjectInitial; departments: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <Pencil className="h-4 w-4" /> Edit
      </Button>
      {open && <ProjectFormModal onClose={() => setOpen(false)} initial={initial} departments={departments} />}
    </>
  );
}

export function DeleteProjectButton({ id, name, taskCount }: { id: string; name: string; taskCount: number }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  const { toast } = useToast();
  return (
    <>
      <Button variant="ghost" size="icon" aria-label="Delete project" onClick={() => setOpen(true)}>
        <Trash2 className="h-4 w-4" />
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Delete this project?"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button
              variant="danger"
              loading={pending}
              onClick={() =>
                start(async () => {
                  const res = await deleteProject(id);
                  if (!res.ok) toast("error", res.error);
                  else {
                    toast("success", "Project deleted");
                    router.push("/projects");
                  }
                })
              }
            >
              Delete project
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted">
          “{name}” will be deleted. Its {taskCount} task{taskCount === 1 ? "" : "s"} will be kept but no longer belong to a project. Consider archiving instead to keep history.
        </p>
      </Modal>
    </>
  );
}
