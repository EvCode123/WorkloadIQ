"use client";
import { useActionState, useEffect, useMemo, useState, useTransition } from "react";
import { ArrowLeft, ArrowRight, Building2, FlaskConical, Sparkles, UserRound } from "lucide-react";
import { createCompany, createDemoWorkspace } from "./actions";
import { Field, Input, Select } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/submit-button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { COMPANY_SIZES } from "@/lib/validation";

const INDUSTRIES = [
  "Agency / Marketing",
  "Construction",
  "Consulting / Professional services",
  "E-commerce / Online business",
  "Education",
  "Finance / Accounting",
  "Healthcare",
  "Hospitality / Restaurants",
  "Legal",
  "Manufacturing",
  "Non-profit",
  "Real estate",
  "Retail",
  "Software / Technology",
  "Other",
];

export function OnboardingWizard({ defaultName, hasDemo, isAdditional, next }: { defaultName: string; hasDemo: boolean; isAdditional: boolean; next?: string }) {
  const [state, action] = useActionState(createCompany, undefined);
  const [step, setStep] = useState(0);
  const [demoPending, startDemo] = useTransition();
  const [demoError, setDemoError] = useState<string | null>(null);
  const [tz, setTz] = useState("UTC");
  const timezones = useMemo(() => {
    try {
      return Intl.supportedValuesOf("timeZone");
    } catch {
      return ["UTC"];
    }
  }, []);
  useEffect(() => {
    // Default to the browser's time zone once mounted.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTz(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
  }, []);
  useEffect(() => {
    if (state?.fieldErrors && Object.keys(state.fieldErrors).some((k) => ["name", "companySize", "employeeCount", "timezone", "industry"].includes(k))) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setStep(0);
    }
  }, [state]);

  const fe = state?.fieldErrors ?? {};
  const steps = ["Company", "Your role"];

  return (
    <div className="animate-slide-up">
      <div className="mb-8 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-soft">
          <Sparkles className="h-5 w-5 text-primary" />
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">{isAdditional ? "Create another workspace" : `Welcome${defaultName ? `, ${defaultName.split(" ")[0]}` : ""}!`}</h1>
        <p className="mt-1.5 text-sm text-muted">Set up your company workspace. Everything you add stays private to your company.</p>
      </div>

      <div className="mb-5 flex items-center justify-center gap-2">
        {steps.map((s, i) => (
          <div key={s} className="flex items-center gap-2">
            <span
              className={cn(
                "flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold",
                i <= step ? "bg-primary text-primary-fg" : "bg-surface-3 text-muted",
              )}
            >
              {i + 1}
            </span>
            <span className={cn("text-sm", i === step ? "font-medium text-fg" : "text-muted")}>{s}</span>
            {i < steps.length - 1 && <span className="mx-1 h-px w-8 bg-border" />}
          </div>
        ))}
      </div>

      <Card className="p-6 sm:p-8">
        <form action={action} noValidate>
          {next && <input type="hidden" name="next" value={next} />}
          {state?.error && <p className="mb-4 rounded-lg bg-st-over-soft px-3 py-2 text-sm text-st-over-ink" role="alert">{state.error}</p>}

          <div className={cn("space-y-5", step !== 0 && "hidden")}>
            <div className="flex items-center gap-2 text-sm font-semibold"><Building2 className="h-4 w-4 text-primary" /> About your company</div>
            <Field label="Company name" htmlFor="name" error={fe.name}>
              <Input id="name" name="name" required placeholder="Acme Inc." />
            </Field>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Company size" htmlFor="companySize" error={fe.companySize}>
                <Select id="companySize" name="companySize" defaultValue="">
                  <option value="" disabled>Select size</option>
                  {COMPANY_SIZES.map((s) => (
                    <option key={s} value={s}>{s} people</option>
                  ))}
                </Select>
              </Field>
              <Field label="Number of employees" htmlFor="employeeCount" error={fe.employeeCount} tip="Approximate headcount. Used for setup guidance — you'll add the people whose workload you track next.">
                <Input id="employeeCount" name="employeeCount" type="number" min={1} inputMode="numeric" placeholder="12" />
              </Field>
              <Field label="Industry" htmlFor="industry" optional error={fe.industry}>
                <Select id="industry" name="industry" defaultValue="">
                  <option value="">Select industry</option>
                  {INDUSTRIES.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Time zone" htmlFor="timezone" error={fe.timezone} tip="Deadlines and 'today' are calculated in this time zone.">
                <Select id="timezone" name="timezone" value={tz} onChange={(e) => setTz(e.target.value)}>
                  {timezones.map((z) => (
                    <option key={z} value={z}>{z.replace(/_/g, " ")}</option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="flex justify-end pt-2">
              <Button type="button" onClick={() => setStep(1)}>
                Continue <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <div className={cn("space-y-5", step !== 1 && "hidden")}>
            <div className="flex items-center gap-2 text-sm font-semibold"><UserRound className="h-4 w-4 text-primary" /> Your role</div>
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-surface-2 p-4">
              <input type="checkbox" name="addSelf" defaultChecked className="mt-0.5 h-4 w-4 accent-[var(--primary)]" />
              <span>
                <span className="block text-sm font-medium">I also take on tasks</span>
                <span className="block text-[13px] text-muted">Track your own workload alongside your team&apos;s. You can change this later.</span>
              </span>
            </label>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Your job title" htmlFor="jobTitle" optional error={fe.jobTitle} hint="You can add more titles later from your employee profile.">
                <Input id="jobTitle" name="jobTitle" placeholder="Operations Manager" />
              </Field>
              <Field label="Your weekly working hours" htmlFor="weeklyHours" error={fe.weeklyHours}>
                <Input id="weeklyHours" name="weeklyHours" type="number" min={0} max={168} step="0.5" defaultValue={40} />
              </Field>
            </div>
            <div className="flex items-center justify-between pt-2">
              <Button type="button" variant="ghost" onClick={() => setStep(0)}>
                <ArrowLeft className="h-4 w-4" /> Back
              </Button>
              <SubmitButton pendingText="Creating workspace…">Create workspace</SubmitButton>
            </div>
          </div>
        </form>
      </Card>

      {!hasDemo && (
        <div className="mt-6 flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border-strong px-6 py-5 text-center sm:flex-row sm:text-left">
          <FlaskConical className="h-5 w-5 shrink-0 text-accent" />
          <div className="flex-1">
            <p className="text-sm font-medium">Just exploring?</p>
            <p className="text-[13px] text-muted">
              Open a separate demo workspace filled with clearly labeled sample data. It never mixes with your real company.
            </p>
            {demoError && <p className="mt-1 text-xs text-st-over-ink">{demoError}</p>}
          </div>
          <Button
            variant="secondary"
            loading={demoPending}
            onClick={() =>
              startDemo(async () => {
                const res = await createDemoWorkspace();
                if (res?.error) setDemoError(res.error);
              })
            }
          >
            Try demo workspace
          </Button>
        </div>
      )}
    </div>
  );
}
