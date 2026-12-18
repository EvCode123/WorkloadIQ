import Link from "next/link";
import { AlertTriangle, ArrowRight, BarChart3, BrainCircuit, CheckCircle2, CircleGauge, Lock, Shuffle, Users, Gauge, AlertOctagon, ShieldCheck } from "lucide-react";
import { buttonClasses } from "@/components/ui/button";

const FEATURES = [
  { icon: CircleGauge, title: "Live workload for every person", text: "Remaining task hours against each person's real weekly availability, time off included — updated as work moves." },
  { icon: AlertTriangle, title: "Bottleneck detection", text: "Missed deadlines, stalled projects, overloaded teams and work waiting on one person, with the evidence and next steps." },
  { icon: Shuffle, title: "Smart Distribution", text: "When you create a task, see who has room, who has the skills, and why — you approve every assignment." },
  { icon: BrainCircuit, title: "WorkloadIQ Intelligence", beta: true, text: "Key insights about your team's capacity, calculated from your data. Under development and free on every plan while we build it." },
  { icon: BarChart3, title: "Reports & trends", text: "Workload, completion, overdue, estimate accuracy and capacity forecasts, filterable and exportable to CSV." },
  { icon: Users, title: "Roles that match your org", text: "Owners, administrators, managers and employees each see exactly what they should — enforced by the database." },
];

const CATEGORIES = [
  { label: "Low", range: "0–49%", cls: "bg-st-low", text: "Has room for more work" },
  { label: "Healthy", range: "50–79%", cls: "bg-st-healthy", text: "Well-balanced" },
  { label: "High", range: "80–99%", cls: "bg-st-high", text: "Approaching capacity" },
  { label: "Overloaded", range: "100%+", cls: "bg-st-over", text: "More work than time" },
];

export default function LandingPage() {
  return (
    <>
      <section className="relative overflow-hidden">
        <div className="pointer-events-none absolute -top-40 left-1/2 h-[520px] w-[900px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklab,var(--primary)_22%,transparent),transparent)]" />
        <div className="relative mx-auto max-w-6xl px-5 pb-16 pt-16 text-center sm:pt-24">
          <p className="mx-auto inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3 py-1 text-xs font-medium text-muted shadow-card">
            <Gauge className="h-3.5 w-3.5 text-primary" /> Workload intelligence for any team
          </p>
          <h1 className="mx-auto mt-6 max-w-3xl text-4xl font-semibold tracking-tight text-fg sm:text-6xl">
            Know exactly how your business is using its people.
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-muted">
            See where work is piling up, who has room for more, and how to distribute it better — calculated from your real tasks, deadlines and hours.
          </p>
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link href="/signup" className={buttonClasses("primary", "lg")}>Start free <ArrowRight className="h-4 w-4" /></Link>
            <Link href="/signup?next=/onboarding" className={buttonClasses("secondary", "lg")}>Explore a demo workspace</Link>
          </div>
          <p className="mt-3 text-xs text-subtle">Free for up to 3 employees. No credit card required.</p>
          <HeroIllustration />
        </div>
      </section>

      <section id="features" className="border-t border-border bg-surface/50 py-20">
        <div className="mx-auto max-w-6xl px-5">
          <h2 className="text-center text-3xl font-semibold tracking-tight text-fg">Everything you need to balance the work</h2>
          <p className="mx-auto mt-3 max-w-2xl text-center text-muted">Built for operations leaders, team managers and founders in any industry.</p>
          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <div key={f.title} className="rounded-2xl border border-border bg-surface p-6 shadow-card">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-soft text-primary"><f.icon className="h-5 w-5" /></div>
                <h3 className="mt-4 flex flex-wrap items-center gap-2 font-semibold text-fg">
                  {f.title}
                  {"beta" in f && f.beta && <span className="rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-medium text-primary">Beta · Free</span>}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">{f.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="how" className="py-20">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 lg:grid-cols-2">
          <div>
            <h2 className="text-3xl font-semibold tracking-tight text-fg">A workload number you can trust</h2>
            <p className="mt-3 text-muted">
              Workload is the remaining hours of a person&apos;s open tasks divided by the hours they actually have available, spread across working days up to each deadline. Completed work never counts, shared tasks are split fairly, and time off reduces capacity.
            </p>
            <div className="mt-6 rounded-2xl border border-border bg-surface p-5 shadow-card">
              <p className="text-xs font-medium uppercase tracking-wide text-subtle">Example</p>
              <p className="mt-2 font-mono text-sm text-fg">36 hours assigned ÷ 40 hours available × 100 = <b>90%</b></p>
              <p className="mt-1 text-sm text-st-high-ink">High — approaching capacity</p>
            </div>
            <p className="mt-4 text-sm text-muted">Thresholds are customizable on the Business plan.</p>
          </div>
          <div className="space-y-3">
            {CATEGORIES.map((c) => (
              <div key={c.label} className="flex items-center gap-4 rounded-xl border border-border bg-surface p-4">
                <span className={`h-3 w-3 shrink-0 rounded-full ${c.cls}`} />
                <span className="w-24 font-medium text-fg">{c.label}</span>
                <span className="w-20 font-mono text-sm text-muted">{c.range}</span>
                <span className="text-sm text-muted">{c.text}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="border-t border-border bg-surface/50 py-20">
        <div className="mx-auto grid max-w-6xl gap-6 px-5 md:grid-cols-3">
          {[
            { icon: Lock, title: "Private by design", text: "Every company's employees, tasks and reports are isolated by row-level security in the database — not just hidden in the interface." },
            { icon: ShieldCheck, title: "Fair, not judgmental", text: "WorkloadIQ highlights workload and process issues. It never labels people as underperforming or makes employment decisions." },
            { icon: AlertOctagon, title: "Real data only", text: "No made-up numbers. When information isn't available, WorkloadIQ says so instead of guessing." },
          ].map((f) => (
            <div key={f.title}>
              <f.icon className="h-5 w-5 text-primary" />
              <h3 className="mt-3 font-semibold text-fg">{f.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted">{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="py-20">
        <div className="mx-auto max-w-4xl px-5">
          <div className="relative overflow-hidden rounded-3xl bg-navy px-8 py-12 text-center">
            <div className="pointer-events-none absolute -right-20 -top-20 h-72 w-72 rounded-full bg-[#6d5dfc]/30 blur-3xl" />
            <h2 className="relative text-3xl font-semibold tracking-tight text-white">See your team&apos;s workload in minutes</h2>
            <p className="relative mx-auto mt-3 max-w-xl text-white/70">Create a workspace, add your people and tasks, and WorkloadIQ does the math.</p>
            <div className="relative mt-7 flex flex-col justify-center gap-3 sm:flex-row">
              <Link href="/signup" className={buttonClasses("primary", "lg")}>Get started free</Link>
              <Link href="/pricing" className="inline-flex items-center justify-center rounded-xl border border-white/20 px-5 py-2.5 text-sm font-medium text-white hover:bg-white/10">View pricing</Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

/** Product illustration with clearly fictional people — not statistics. */
function HeroIllustration() {
  const rows = [
    { name: "Avery", role: "Designer", pct: 42, cls: "bg-st-low", label: "Low" },
    { name: "Jordan", role: "Engineer", pct: 71, cls: "bg-st-healthy", label: "Healthy" },
    { name: "Sam", role: "Account lead", pct: 92, cls: "bg-st-high", label: "High" },
    { name: "Riley", role: "Operations", pct: 118, cls: "bg-st-over", label: "Overloaded" },
  ];
  return (
    <div className="mx-auto mt-14 max-w-3xl rounded-2xl border border-border bg-surface p-5 text-left shadow-pop" aria-label="Illustration of the team workload view">
      <div className="mb-4 flex items-center justify-between">
        <p className="text-sm font-semibold text-fg">Team workload</p>
        <span className="rounded-full bg-surface-3 px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide text-subtle">Illustration</span>
      </div>
      <div className="space-y-3.5">
        {rows.map((r) => (
          <div key={r.name} className="grid grid-cols-[120px_1fr_88px] items-center gap-3 sm:grid-cols-[160px_1fr_110px]">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-fg">{r.name}</p>
              <p className="truncate text-xs text-muted">{r.role}</p>
            </div>
            <div className="h-2.5 rounded-full bg-surface-3">
              <div className={`h-2.5 rounded-full ${r.cls}`} style={{ width: `${Math.min(r.pct, 100)}%` }} />
            </div>
            <p className="flex items-center justify-end gap-1.5 text-sm tabular-nums text-fg">
              {r.pct >= 100 ? <AlertTriangle className="h-3.5 w-3.5 text-st-over" /> : <CheckCircle2 className="h-3.5 w-3.5 text-muted" />}
              {r.pct}% <span className="hidden text-xs text-muted sm:inline">{r.label}</span>
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
