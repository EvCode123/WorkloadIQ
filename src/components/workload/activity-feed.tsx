import { CheckCircle2, CirclePlus, FolderPlus, MessageSquare, RefreshCw, UserPlus, UserRoundCheck, Activity } from "lucide-react";
import { timeAgo } from "@/lib/utils";

export interface ActivityItem {
  id: string;
  action: string;
  actor_name: string | null;
  summary: string;
  created_at: string;
}

const ICONS: Record<string, { icon: typeof Activity; cls: string }> = {
  "task.created": { icon: CirclePlus, cls: "bg-primary-soft text-primary" },
  "task.completed": { icon: CheckCircle2, cls: "bg-st-low-soft text-st-low-ink" },
  "task.status_changed": { icon: RefreshCw, cls: "bg-st-healthy-soft text-st-healthy-ink" },
  "task.assigned": { icon: UserRoundCheck, cls: "bg-surface-3 text-muted" },
  "employee.added": { icon: UserPlus, cls: "bg-[color-mix(in_oklab,var(--accent)_14%,transparent)] text-accent" },
  "member.joined": { icon: UserPlus, cls: "bg-[color-mix(in_oklab,var(--accent)_14%,transparent)] text-accent" },
  "project.created": { icon: FolderPlus, cls: "bg-st-high-soft text-st-high-ink" },
  comment: { icon: MessageSquare, cls: "bg-surface-3 text-muted" },
};

export function ActivityFeed({ items }: { items: ActivityItem[] }) {
  if (items.length === 0) {
    return <p className="px-5 pb-5 text-sm text-muted">Activity like new tasks, completions and assignments will appear here.</p>;
  }
  return (
    <ol className="relative space-y-0 px-5 pb-4">
      {items.map((a, i) => {
        const meta = ICONS[a.action] ?? { icon: Activity, cls: "bg-surface-3 text-muted" };
        const Icon = meta.icon;
        return (
          <li key={a.id} className="relative flex gap-3 pb-4">
            {i < items.length - 1 && <span className="absolute left-[13px] top-8 h-[calc(100%-24px)] w-px bg-border" aria-hidden="true" />}
            <span className={`relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${meta.cls}`}>
              <Icon className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0 pt-0.5">
              <p className="text-[13px] leading-snug text-fg">
                <span className="font-medium">{a.actor_name ?? "Someone"}</span> {a.summary}
              </p>
              <p className="mt-0.5 text-xs text-subtle">{timeAgo(a.created_at)}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
