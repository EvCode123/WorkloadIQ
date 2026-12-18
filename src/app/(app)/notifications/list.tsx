"use client";
import { useTransition } from "react";
import { useAppRouter as useRouter } from "@/components/workspace";
import { AlarmClock, AlertTriangle, Bell, CheckCircle2, ClipboardList, Gauge, MailPlus, MessageSquare, type LucideIcon } from "lucide-react";
import { markNotificationsRead } from "@/lib/actions/settings";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { cn, timeAgo } from "@/lib/utils";

const TYPE_ICON: Record<string, { icon: LucideIcon; cls: string }> = {
  task_assigned: { icon: ClipboardList, cls: "text-primary bg-primary-soft" },
  deadline: { icon: AlarmClock, cls: "text-st-high-ink bg-st-high-soft" },
  overdue: { icon: AlertTriangle, cls: "text-st-over-ink bg-st-over-soft" },
  task_completed: { icon: CheckCircle2, cls: "text-st-low-ink bg-st-low-soft" },
  workload: { icon: Gauge, cls: "text-st-high-ink bg-st-high-soft" },
  comment: { icon: MessageSquare, cls: "text-accent bg-surface-2" },
  invitation: { icon: MailPlus, cls: "text-primary bg-primary-soft" },
};

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

export function MarkAllRead() {
  const [pending, start] = useTransition();
  const router = useRouter();
  const { toast } = useToast();
  return (
    <Button
      variant="secondary"
      size="sm"
      loading={pending}
      onClick={() =>
        start(async () => {
          const r = await markNotificationsRead("all");
          if (!r.ok) toast("error", r.error);
          router.refresh();
        })
      }
    >
      Mark all as read
    </Button>
  );
}

export function NotificationList({ items }: { items: NotificationItem[] }) {
  const [, start] = useTransition();
  const router = useRouter();
  const open = (n: NotificationItem) => {
    start(async () => {
      if (!n.read_at) await markNotificationsRead([n.id]);
      // Links are app-relative paths written by the server; never follow anything else.
      if (n.link && n.link.startsWith("/") && !n.link.startsWith("//")) router.push(n.link);
      else router.refresh();
    });
  };
  return (
    <ul className="divide-y divide-border">
      {items.map((n) => {
        const meta = TYPE_ICON[n.type] ?? { icon: Bell, cls: "text-muted bg-surface-2" };
        const Icon = meta.icon;
        return (
          <li key={n.id}>
            <button
              type="button"
              onClick={() => open(n)}
              className={cn("flex w-full items-start gap-3 px-5 py-4 text-left transition-colors hover:bg-surface-2", !n.read_at && "bg-primary-soft/40")}
            >
              <span className={cn("mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", meta.cls)}>
                <Icon className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn("block text-sm", n.read_at ? "text-fg" : "font-semibold text-fg")}>{n.title}</span>
                {n.body && <span className="mt-0.5 block text-sm text-muted">{n.body}</span>}
                <span className="mt-1 block text-xs text-subtle" suppressHydrationWarning>{timeAgo(n.created_at)}</span>
              </span>
              {!n.read_at && <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-primary" aria-label="Unread" />}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
