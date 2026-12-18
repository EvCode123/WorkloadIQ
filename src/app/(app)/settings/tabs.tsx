"use client";
import Link from "@/components/workspace";
import { useAppPathname as usePathname } from "@/components/workspace";
import { cn } from "@/lib/utils";

export function SettingsTabs({ tabs }: { tabs: { key: string; label: string }[] }) {
  const path = usePathname();
  return (
    <div className="mb-6 flex gap-1 overflow-x-auto border-b border-border scrollbar-thin">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.key}
          className={cn(
            "-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors",
            path === t.key ? "border-primary text-fg" : "border-transparent text-muted hover:text-fg",
          )}
        >
          {t.label}
        </Link>
      ))}
    </div>
  );
}
