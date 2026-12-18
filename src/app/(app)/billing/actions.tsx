"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { cancelSubscription, changePlan, openBillingPortal, resumeSubscription, startCheckout, type BillingResult } from "@/lib/actions/billing";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import type { PlanId } from "@/lib/plans";

function useBillingAction() {
  const [pending, start] = useTransition();
  const router = useRouter();
  const { toast } = useToast();
  const run = (fn: () => Promise<BillingResult | void>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      // A successful checkout/portal call redirects to Stripe and never returns here.
      if (!r) return;
      if (!r.ok) toast("error", r.error);
      else {
        if (r.message) toast("success", r.message);
        after?.();
        router.refresh();
      }
    });
  return { pending, run };
}

export function PlanAction({
  planId,
  planName,
  isCurrent,
  direction,
  paidActive,
  cancelAtPeriodEnd,
  disabledReason,
  overSeats,
}: {
  planId: PlanId;
  planName: string;
  isCurrent: boolean;
  direction: "up" | "down";
  paidActive: boolean;
  cancelAtPeriodEnd: boolean;
  disabledReason?: string;
  overSeats: boolean;
}) {
  const { pending, run } = useBillingAction();
  const [confirm, setConfirm] = useState(false);
  if (isCurrent) return <Button variant="secondary" className="w-full" disabled>Current plan</Button>;
  if (disabledReason) return <Button variant="secondary" className="w-full" disabled>{disabledReason}</Button>;
  if (overSeats) return <Button variant="secondary" className="w-full" disabled title="You have more active employees than this plan allows">Too many employees</Button>;

  if (planId === "free") {
    if (!paidActive) return null;
    if (cancelAtPeriodEnd) return <Button variant="secondary" className="w-full" disabled>Switching at period end</Button>;
    return (
      <>
        <Button variant="secondary" className="w-full" onClick={() => setConfirm(true)}>Downgrade to Free</Button>
        <Modal open={confirm} onClose={() => setConfirm(false)} title="Downgrade to Free?">
          <p className="text-sm text-muted">
            Your subscription will be canceled at the end of the current billing period. You keep paid features until then; after that the workspace is limited to 3 employees and 2 active projects. Nothing is deleted.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirm(false)}>Keep my plan</Button>
            <Button variant="danger" loading={pending} onClick={() => run(cancelSubscription, () => setConfirm(false))}>Cancel at period end</Button>
          </div>
        </Modal>
      </>
    );
  }

  const label = direction === "up" ? `Upgrade to ${planName}` : `Switch to ${planName}`;
  if (!paidActive) {
    return <Button className="w-full" variant={direction === "up" ? "primary" : "secondary"} loading={pending} onClick={() => run(() => startCheckout(planId))}>{label}</Button>;
  }
  return (
    <>
      <Button className="w-full" variant={direction === "up" ? "primary" : "secondary"} onClick={() => setConfirm(true)}>{label}</Button>
      <Modal open={confirm} onClose={() => setConfirm(false)} title={`${direction === "up" ? "Upgrade" : "Switch"} to ${planName}?`}>
        <p className="text-sm text-muted">
          {direction === "up"
            ? "Stripe will charge the prorated difference for the rest of this billing period to your saved payment method. The new plan applies once the payment succeeds."
            : "The change applies now. Stripe credits the unused part of your current plan to your next invoice. Features not included in the new plan stop being available."}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirm(false)}>Cancel</Button>
          <Button loading={pending} onClick={() => run(() => changePlan(planId), () => setConfirm(false))}>Confirm change</Button>
        </div>
      </Modal>
    </>
  );
}

export function SubscriptionActions({ hasCustomer, paidActive, cancelAtPeriodEnd }: { hasCustomer: boolean; paidActive: boolean; cancelAtPeriodEnd: boolean }) {
  const { pending, run } = useBillingAction();
  return (
    <div className="flex flex-wrap gap-2">
      {hasCustomer && <Button variant="secondary" size="sm" loading={pending} onClick={() => run(openBillingPortal)}>Manage billing & invoices</Button>}
      {paidActive && cancelAtPeriodEnd && <Button size="sm" loading={pending} onClick={() => run(resumeSubscription)}>Keep my subscription</Button>}
    </div>
  );
}
