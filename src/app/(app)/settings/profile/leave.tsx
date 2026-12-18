"use client";
import { useTransition } from "react";
import { useAppRouter as useRouter } from "@/components/workspace";
import { leaveWorkspace } from "@/lib/actions/settings";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";

export function LeaveWorkspace() {
  const [pending, start] = useTransition();
  const router = useRouter();
  const { toast } = useToast();
  return (
    <Button
      variant="secondary"
      loading={pending}
      onClick={() => {
        if (!confirm("Leave this workspace? You'll need a new invitation to rejoin.")) return;
        start(async () => {
          const r = await leaveWorkspace();
          if (!r.ok) toast("error", r.error);
          else {
            router.push("/dashboard");
            router.refresh();
          }
        });
      }}
    >
      Leave workspace
    </Button>
  );
}
