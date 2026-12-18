"use client";
import { useState, useTransition } from "react";
import Link from "@/components/workspace";
import { useAppRouter as useRouter } from "@/components/workspace";
import { Eye, Pencil, Trash2, Send } from "lucide-react";
import { useEmployeeView } from "@/components/layout/employee-view";
import { Button, buttonClasses } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { EmployeeFormModal, type EmployeeInitial } from "@/components/forms/employee-form";
import { deleteEmployee } from "@/lib/actions/employees";
import { useToast } from "@/components/ui/toast";

export function EmployeeActions({
  initial,
  departments,
  skills,
  canDelete,
  canInvite,
}: {
  initial: EmployeeInitial;
  departments: { id: string; name: string }[];
  skills: { id: string; name: string }[];
  canDelete: boolean;
  canInvite: boolean;
}) {
  const [edit, setEdit] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  const { toast } = useToast();
  const employeeView = useEmployeeView();

  return (
    <div className="flex flex-wrap gap-2">
      {employeeView && (
        <Button variant="secondary" onClick={() => employeeView.open(initial.id)} title="See what this person sees" data-tour="view-as-this">
          <Eye className="h-4 w-4" /> View as {initial.fullName.split(/\s/)[0]}
        </Button>
      )}
      {canInvite && (
        <Link href={`/settings/members?invite=${encodeURIComponent(initial.email ?? "")}&employee=${initial.id}`} className={buttonClasses("secondary")} data-tour="invite">
          <Send className="h-4 w-4" /> Invite to workspace
        </Link>
      )}
      <Button variant="secondary" onClick={() => setEdit(true)}>
        <Pencil className="h-4 w-4" /> Edit
      </Button>
      {canDelete && (
        <Button variant="ghost" onClick={() => setConfirm(true)} className="text-st-over-ink hover:bg-st-over-soft hover:text-st-over-ink">
          <Trash2 className="h-4 w-4" /> Remove
        </Button>
      )}
      {edit && <EmployeeFormModal open onClose={() => setEdit(false)} departments={departments} skills={skills} initial={initial} />}
      <Modal
        open={confirm}
        onClose={() => setConfirm(false)}
        title={`Remove ${initial.fullName}?`}
        description="Their task assignments and workload history will be deleted. Tasks themselves are kept. To keep history, mark them inactive instead."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(false)}>Cancel</Button>
            <Button
              variant="danger"
              loading={pending}
              onClick={() =>
                start(async () => {
                  const res = await deleteEmployee(initial.id);
                  if (res.ok) {
                    toast("success", "Employee removed");
                    router.push("/employees");
                  } else {
                    toast("error", res.error);
                    setConfirm(false);
                  }
                })
              }
            >
              Remove employee
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted">This can&apos;t be undone.</p>
      </Modal>
    </div>
  );
}
