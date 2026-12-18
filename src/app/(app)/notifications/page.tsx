import type { Metadata } from "next";
import Link from "@/components/workspace";
import { Bell } from "lucide-react";
import { requireContext } from "@/lib/data/context";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { LinkTabs } from "@/components/ui/tabs";
import { NotificationList, MarkAllRead } from "./list";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  const ctx = await requireContext();
  const sp = await searchParams;
  const unreadOnly = sp.filter === "unread";
  const supabase = await createClient();
  let q = supabase
    .from("notifications")
    .select("id, type, title, body, link, read_at, created_at")
    .eq("company_id", ctx.company.id)
    .eq("user_id", ctx.user.id)
    .order("created_at", { ascending: false })
    .limit(100);
  if (unreadOnly) q = q.is("read_at", null);
  const [{ data }, { count }] = await Promise.all([
    q,
    supabase.from("notifications").select("id", { count: "exact", head: true }).eq("company_id", ctx.company.id).eq("user_id", ctx.user.id).is("read_at", null),
  ]);
  const items = data ?? [];
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Notifications"
        description={
          <>
            Task assignments, deadlines, comments and workload alerts.{" "}
            <Link href="/settings/profile" className="text-primary hover:underline">Choose what you receive</Link>
          </>
        }
        actions={count ? <MarkAllRead /> : undefined}
      />
      <LinkTabs
        active={unreadOnly ? "unread" : "all"}
        tabs={[
          { key: "all", href: "/notifications", label: "All" },
          { key: "unread", href: "/notifications?filter=unread", label: "Unread", badge: count || undefined },
        ]}
      />
      <Card className="overflow-hidden">
        {items.length === 0 ? (
          <EmptyState
            icon={Bell}
            title={unreadOnly ? "You're all caught up" : "No notifications yet"}
            description={unreadOnly ? "There are no unread notifications." : "You'll be notified here when tasks are assigned to you, deadlines approach, or someone comments."}
          />
        ) : (
          <NotificationList items={items} />
        )}
      </Card>
    </div>
  );
}
