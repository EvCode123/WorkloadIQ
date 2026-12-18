import { cn } from "@/lib/utils";

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("h-8 w-8", className)} aria-hidden="true">
      <defs>
        <linearGradient id="wiq-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#6d5dfc" />
          <stop offset="1" stopColor="#3b82f6" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill="url(#wiq-g)" />
      <rect x="7" y="17" width="4" height="8" rx="2" fill="#fff" fillOpacity="0.65" />
      <rect x="14" y="12" width="4" height="13" rx="2" fill="#fff" fillOpacity="0.85" />
      <rect x="21" y="7" width="4" height="18" rx="2" fill="#fff" />
    </svg>
  );
}

export function Logo({ className, inverted }: { className?: string; inverted?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className={cn("text-[17px] font-semibold tracking-tight", inverted ? "text-white" : "text-fg")}>
        Workload<span className="bg-gradient-to-r from-[#8b7bff] to-[#5aa2ff] bg-clip-text text-transparent">IQ</span>
      </span>
    </span>
  );
}
