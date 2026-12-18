"use client";
import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TaskFormModal, type PersonOption, type TaskInitial } from "./task-form";

export interface TaskFormOptions {
  people: PersonOption[];
  projects: { id: string; name: string }[];
  skills: { id: string; name: string }[];
  smartDistribution: boolean;
}

export function NewTaskButton({
  options,
  autoOpen,
  defaultProjectId,
  label = "New task",
  size = "md",
}: {
  options: TaskFormOptions;
  autoOpen?: boolean;
  defaultProjectId?: string;
  label?: string;
  size?: "sm" | "md";
}) {
  const [open, setOpen] = useState(!!autoOpen);
  return (
    <>
      <Button size={size} onClick={() => setOpen(true)} data-tour="new-task">
        <Plus className="h-4 w-4" /> {label}
      </Button>
      {open && <TaskFormModal open onClose={() => setOpen(false)} defaultProjectId={defaultProjectId} {...options} />}
    </>
  );
}

export function EditTaskButton({ options, initial }: { options: TaskFormOptions; initial: TaskInitial }) {
  const [open, setOpen] = useState(false);
  // Make sure current assignees remain selectable even if they're now inactive.
  const people = [...options.people];
  for (const id of initial.assigneeIds) {
    if (!people.some((p) => p.id === id)) people.push({ id, name: "Inactive employee", pct: 0, status: "low" });
  }
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <Pencil className="h-4 w-4" /> Edit
      </Button>
      {open && <TaskFormModal open onClose={() => setOpen(false)} initial={initial} {...options} people={people} />}
    </>
  );
}
