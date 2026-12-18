"use client";
import { useState, useTransition } from "react";
import { acceptInvitation } from "@/lib/actions/workspace";
import { Button } from "@/components/ui/button";

export function AcceptInvite({ token }: { token: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="mt-6 space-y-3">
      {error && <p role="alert" className="rounded-lg bg-st-over-soft px-3 py-2 text-sm text-st-over-ink">{error}</p>}
      <Button
        className="w-full"
        loading={pending}
        onClick={() =>
          start(async () => {
            const r = await acceptInvitation(token);
            if (r?.error) setError(r.error);
          })
        }
      >
        Accept invitation
      </Button>
    </div>
  );
}
