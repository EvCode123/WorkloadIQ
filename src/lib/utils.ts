import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function initials(name: string | null | undefined): string {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

export function formatHours(h: number | null | undefined): string {
  if (h === null || h === undefined || Number.isNaN(h)) return "—";
  const r = Math.round(h * 10) / 10;
  return `${r % 1 === 0 ? r.toFixed(0) : r.toFixed(1)}h`;
}

export function formatPct(p: number | null | undefined): string {
  if (p === null || p === undefined) return "—";
  return p >= 999 ? "999%+" : `${Math.round(p)}%`;
}

export function timeAgo(iso: string, now: Date = new Date()): string {
  const diff = (now.getTime() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)}d ago`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** Stable avatar color from a string. */
export function avatarColor(seed: string): string {
  const palette = ["#4f46e5", "#0ea5e9", "#0d9488", "#7c3aed", "#db2777", "#ea580c", "#2563eb", "#059669"];
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return palette[h % palette.length];
}

export const CHART_SERIES = [
  "var(--series-1)",
  "var(--series-2)",
  "var(--series-3)",
  "var(--series-4)",
  "var(--series-5)",
  "var(--series-6)",
  "var(--series-7)",
  "var(--series-8)",
];

export type ActionResult<T = undefined> = { ok: true; data?: T; message?: string } | { ok: false; error: string };

/** Map database / unknown errors to safe, human-readable messages. */
export function friendlyError(err: unknown, fallback = "Something went wrong. Please try again."): string {
  const e = err as { message?: string; code?: string } | null;
  const msg = e?.message ?? "";
  if (msg.startsWith("SEAT_LIMIT:")) return msg.replace("SEAT_LIMIT: ", "");
  if (msg.startsWith("PROJECT_LIMIT:")) return msg.replace("PROJECT_LIMIT: ", "");
  if (e?.code === "42501" || /row-level security|permission denied/i.test(msg)) {
    return msg && !/row-level security|permission denied/i.test(msg) ? msg : "You don't have permission to do that.";
  }
  if (e?.code === "23505") return "That already exists. Please use a different name or email.";
  if (e?.code === "23503") return "That item references something that no longer exists.";
  if (e?.code === "23514") return "Some values are out of the allowed range.";
  if (e?.code === "P0001" && msg) return msg;
  return fallback;
}

/**
 * Picks the message to show at the top of a form: the action's error, or a
 * field error for a field that has no inline message of its own — so a
 * validation failure is never silent.
 */
export function formAlert(
  state: { error?: string; fieldErrors?: Record<string, string> } | undefined,
  inlineFields: readonly string[],
): string | null {
  if (!state) return null;
  if (state.error) return state.error;
  const hidden = Object.entries(state.fieldErrors ?? {}).find(([k]) => !inlineFields.includes(k));
  return hidden ? hidden[1] : null;
}

export const ROLE_LABEL = { owner: "Owner", admin: "Administrator", manager: "Manager", employee: "Employee" } as const;
