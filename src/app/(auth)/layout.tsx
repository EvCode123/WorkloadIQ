import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { CheckCircle2 } from "lucide-react";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_minmax(420px,560px)]">
      <div className="flex flex-col px-6 py-8 sm:px-10">
        <Link href="/" className="w-fit">
          <Logo />
        </Link>
        <div className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-[400px] animate-slide-up">{children}</div>
        </div>
        <p className="text-center text-xs text-subtle">© {new Date().getFullYear()} WorkloadIQ. Your company data stays private to your workspace.</p>
      </div>
      <aside className="relative hidden overflow-hidden bg-navy lg:flex lg:flex-col lg:justify-center lg:px-14">
        <div className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-[#6d5dfc]/30 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 -left-16 h-96 w-96 rounded-full bg-[#3b82f6]/20 blur-3xl" />
        <div className="relative">
          <p className="text-sm font-medium text-[#a5b4fc]">Workload intelligence</p>
          <h2 className="mt-3 text-3xl font-semibold leading-tight tracking-tight text-white">
            Know exactly how your business is using its people.
          </h2>
          <p className="mt-4 text-[15px] leading-relaxed text-white/70">
            See where work is piling up, who has room for more, and how to distribute it better — calculated from your real tasks.
          </p>
          <ul className="mt-8 space-y-3 text-sm text-white/80">
            {[
              "Live workload % for every employee",
              "Bottleneck detection across projects and teams",
              "Smart task distribution with clear reasoning",
              "Intelligence insights (beta, free while in development)",
            ].map((t) => (
              <li key={t} className="flex items-center gap-2.5">
                <CheckCircle2 className="h-4 w-4 text-[#8b7bff]" /> {t}
              </li>
            ))}
          </ul>
          <AuthPreview />
        </div>
      </aside>
    </div>
  );
}

function AuthPreview() {
  const rows = [
    { name: "Workload engine", pct: 62, color: "var(--status-healthy)" },
    { name: "Capacity check", pct: 88, color: "var(--status-high)" },
    { name: "Available hours", pct: 34, color: "var(--status-low)" },
  ];
  return (
    <div className="mt-10 rounded-2xl border border-white/10 bg-white/[0.04] p-5 backdrop-blur" aria-hidden="true">
      <p className="mb-4 text-xs font-medium uppercase tracking-wider text-white/50">Illustration</p>
      <div className="space-y-3.5">
        {rows.map((r) => (
          <div key={r.name}>
            <div className="mb-1.5 flex justify-between text-xs text-white/70">
              <span>{r.name}</span>
            </div>
            <div className="h-2 rounded-full bg-white/10">
              <div className="h-2 rounded-full" style={{ width: `${r.pct}%`, background: r.color }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
