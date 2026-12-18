"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Ticket } from "lucide-react";
import { redeemPromoCode } from "@/lib/actions/billing";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";

export function PromoForm({ initialCode = "" }: { initialCode?: string }) {
  const [code, setCode] = useState(initialCode);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const { toast } = useToast();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await redeemPromoCode(code);
      if (!r.ok) setError(r.error);
      else {
        toast("success", r.message ?? "Promo applied.");
        setCode("");
        router.refresh();
      }
    });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 sm:flex-row sm:items-start">
      <div className="flex-1">
        <label htmlFor="promo-code" className="sr-only">Promo code</label>
        <div className="relative">
          <Ticket className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" />
          <input
            id="promo-code"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="Enter promo code"
            autoComplete="off"
            spellCheck={false}
            maxLength={40}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? "promo-error" : undefined}
            className="h-10 w-full rounded-lg border border-border bg-surface pl-9 pr-3 font-mono text-sm uppercase tracking-wide text-fg outline-none placeholder:font-sans placeholder:normal-case placeholder:tracking-normal placeholder:text-subtle focus:border-primary focus:ring-2 focus:ring-primary/20"
          />
        </div>
        {error && <p id="promo-error" className="mt-1.5 text-sm text-st-over-ink">{error}</p>}
      </div>
      <Button type="submit" loading={pending} disabled={!code.trim()}>Apply code</Button>
    </form>
  );
}
