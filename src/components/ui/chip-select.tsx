"use client";
import { useState } from "react";
import { Check, Search } from "lucide-react";
import { cn } from "@/lib/utils";

/** Multi-select rendered as toggle chips; submits values as `${name}[]`. */
export function ChipSelect({
  name,
  options,
  defaultValue = [],
  value,
  onChange,
  emptyText = "Nothing to choose from yet.",
  searchable,
}: {
  name?: string;
  options: { value: string; label: string; hint?: string }[];
  defaultValue?: string[];
  value?: string[];
  onChange?: (v: string[]) => void;
  emptyText?: string;
  searchable?: boolean;
}) {
  const [internal, setInternal] = useState<string[]>(defaultValue);
  const [q, setQ] = useState("");
  const selected = value ?? internal;
  function toggle(v: string) {
    const next = selected.includes(v) ? selected.filter((x) => x !== v) : [...selected, v];
    if (!value) setInternal(next);
    onChange?.(next);
  }
  if (options.length === 0) return <p className="text-xs text-subtle">{emptyText}</p>;
  const shown = q ? options.filter((o) => o.label.toLowerCase().includes(q.toLowerCase())) : options;
  return (
    <div>
      {searchable && options.length > 8 && (
        <div className="relative mb-2">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-subtle" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter…" className="h-8 w-full rounded-lg border border-border bg-surface pl-8 pr-2 text-sm focus:border-primary focus:outline-none" />
        </div>
      )}
      <div className="flex max-h-44 flex-wrap gap-1.5 overflow-y-auto scrollbar-thin">
        {shown.map((o) => {
          const on = selected.includes(o.value);
          return (
            <button
              type="button"
              key={o.value}
              onClick={() => toggle(o.value)}
              aria-pressed={on}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[13px] transition-colors",
                on ? "border-primary bg-primary-soft text-primary" : "border-border text-muted hover:border-border-strong hover:text-fg",
              )}
            >
              {on && <Check className="h-3.5 w-3.5" />}
              {o.label}
              {o.hint && <span className="text-[11px] opacity-70">{o.hint}</span>}
            </button>
          );
        })}
      </div>
      {name && selected.map((v) => <input key={v} type="hidden" name={`${name}[]`} value={v} />)}
    </div>
  );
}
