import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type Tone = "neutral" | "primary" | "green" | "blue" | "orange" | "red" | "violet";

const tones: Record<Tone, string> = {
  neutral: "bg-surface-3 text-muted",
  primary: "bg-primary-soft text-primary",
  green: "bg-st-low-soft text-st-low-ink",
  blue: "bg-st-healthy-soft text-st-healthy-ink",
  orange: "bg-st-high-soft text-st-high-ink",
  red: "bg-st-over-soft text-st-over-ink",
  violet: "bg-[color-mix(in_oklab,var(--accent)_14%,transparent)] text-accent",
};

export function Badge({ tone = "neutral", children, className, dot }: { tone?: Tone; children: ReactNode; className?: string; dot?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium", tones[tone], className)}>
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}
