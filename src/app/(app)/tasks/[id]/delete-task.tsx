"use client";
import { useState, useTransition } from "react";
import { useAppRouter as useRouter } from "@/components/workspace";
import { Trash2 } from "lucide-react";
import { deleteTask } from "@/lib/actions/tasks";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";

export function DeleteTaskButton({ taskId, title }: { taskId: string; title: string }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  const { toast } = useToast();
  return (
    <>
      <Button variant="ghost" size="icon" aria-label="Delete task" onClick={() => setOpen(true)}>
        <Trash2 className="h-4 w-4" />
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Delete this task?"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button
              variant="danger"
              loading={pending}
              onClick={() =>
                start(async () => {
                  const res = await deleteTask(taskId);
                  if (!res.ok) toast("error", res.error);
                  else {
                    toast("success", "Task deleted");
                    router.push("/tasks");
                  }
                })
              }
            >
              Delete task
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted">
          “{title}” and its comments will be permanently removed. If the work is finished, mark it Completed instead so it counts in reports.
        </p>
      </Modal>
    </>
  );
}
