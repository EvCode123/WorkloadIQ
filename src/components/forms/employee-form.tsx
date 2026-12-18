"use client";
import { useActionState, useEffect, useState } from "react";
import { saveEmployee } from "@/lib/actions/employees";
import { Modal } from "@/components/ui/modal";
import { Field, Input, Select } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { Button } from "@/components/ui/button";
import { ChipSelect } from "@/components/ui/chip-select";
import { TagInput } from "@/components/ui/tag-input";
import { useToast } from "@/components/ui/toast";
import { formAlert } from "@/lib/utils";

export interface EmployeeInitial {
  id: string;
  fullName: string;
  email: string | null;
  jobTitles: string[];
  departmentId: string | null;
  departmentIds: string[];
  weeklyHours: number;
  status: "active" | "inactive";
  skillIds: string[];
}

export function EmployeeFormModal({
  open,
  onClose,
  departments,
  skills,
  initial,
  defaultWeeklyHours = 40,
  seatInfo,
}: {
  open: boolean;
  onClose: () => void;
  departments: { id: string; name: string }[];
  skills: { id: string; name: string }[];
  initial?: EmployeeInitial;
  defaultWeeklyHours?: number;
  seatInfo?: string;
}) {
  const [state, action] = useActionState(saveEmployee, undefined);
  const { toast } = useToast();
  useEffect(() => {
    if (state?.ok) {
      toast("success", initial ? "Employee updated" : "Employee added");
      onClose();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
  const fe = state?.fieldErrors ?? {};
  const alert = formAlert(state, ["departmentId", "email", "fullName", "jobTitles", "status", "weeklyHours"]);

  return (
    <Modal open={open} onClose={onClose} title={initial ? "Edit employee" : "Add employee"} description={initial ? undefined : seatInfo} size="lg">
      <form action={action} className="space-y-5" noValidate key={initial?.id ?? "new"}>
        {initial && <input type="hidden" name="id" value={initial.id} />}
        {alert && <p className="rounded-lg bg-st-over-soft px-3 py-2 text-sm text-st-over-ink" role="alert">{alert}</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" htmlFor="fullName" error={fe.fullName}>
            <Input id="fullName" name="fullName" defaultValue={initial?.fullName} required autoFocus />
          </Field>
          <Field label="Email" htmlFor="email" optional error={fe.email} hint="Used to link their login when you invite them.">
            <Input id="email" name="email" type="email" defaultValue={initial?.email ?? ""} />
          </Field>
          <Field label="Job titles" htmlFor="jobTitles" optional error={fe.jobTitles} hint="Press Enter after each one, e.g. Co-founder, then CFO.">
            <TagInput id="jobTitles" name="jobTitles" defaultValue={initial?.jobTitles ?? []} placeholder="e.g. Store Supervisor" />
          </Field>
          <DepartmentFields departments={departments} initialMain={initial?.departmentId ?? ""} initialIds={initial?.departmentIds ?? []} error={fe.departmentId} />
          <Field
            label="Weekly working hours"
            htmlFor="weeklyHours"
            error={fe.weeklyHours}
            tip="The hours this person is available for work each week. Workload % is measured against this, so part-time staff are handled correctly."
          >
            <Input id="weeklyHours" name="weeklyHours" type="number" min={0} max={168} step="0.5" defaultValue={initial?.weeklyHours ?? defaultWeeklyHours} />
          </Field>
          <Field label="Status" htmlFor="status" error={fe.status} tip="Inactive employees keep their history but don't count toward capacity or your plan's seat limit.">
            <Select id="status" name="status" defaultValue={initial?.status ?? "active"}>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </Select>
          </Field>
        </div>
        <Field label="Skills" optional tip="Used by Smart Distribution to recommend the right people for a task. Manage the skill list in Settings.">
          <ChipSelect name="skillIds" options={skills.map((s) => ({ value: s.id, label: s.name }))} defaultValue={initial?.skillIds ?? []} emptyText="No skills defined yet — add them in Settings → Skills." searchable />
        </Field>
        <div className="flex justify-end gap-2 border-t border-border pt-4">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <span className="inline-flex" data-tour="employee-save"><SubmitButton pendingText="Saving…">{initial ? "Save changes" : "Add employee"}</SubmitButton></span>
        </div>
      </form>
    </Modal>
  );
}

/** Main department, plus any other departments the person also works in. */
function DepartmentFields({
  departments,
  initialMain,
  initialIds,
  error,
}: {
  departments: { id: string; name: string }[];
  initialMain: string;
  initialIds: string[];
  error?: string;
}) {
  const [main, setMain] = useState(initialMain);
  const [others, setOthers] = useState(initialIds.filter((id) => id !== initialMain));
  const otherOptions = departments.filter((d) => d.id !== main).map((d) => ({ value: d.id, label: d.name }));
  return (
    <>
      <Field label="Main department" htmlFor="departmentId" optional error={error} tip="Shown next to their name. They also count in any other departments you add below.">
        <Select
          id="departmentId"
          name="departmentId"
          value={main}
          onChange={(e) => {
            setMain(e.target.value);
            setOthers(others.filter((id) => id !== e.target.value));
          }}
        >
          <option value="">No department</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>{d.name}</option>
          ))}
        </Select>
      </Field>
      {main && departments.length > 1 && (
        <div className="sm:col-span-2">
          <Field label="Also works in" optional tip="Other departments this person belongs to. Their workload counts in each of them.">
            <ChipSelect name="otherDepartmentIds" options={otherOptions} value={others} onChange={setOthers} />
          </Field>
        </div>
      )}
    </>
  );
}
