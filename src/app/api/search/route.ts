import { getAppContext, isManagerRole } from "@/lib/data/context";
import { loadCompanyData } from "@/lib/data/company-data";
import { createClient } from "@/lib/supabase/server";

export interface SearchResult {
  type: "task" | "person" | "project";
  id: string;
  title: string;
  subtitle: string | null;
  href: string;
}

/** Escape LIKE wildcards so user input is matched literally. */
function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/**
 * Workspace-wide quick search over tasks, people and projects.
 * Runs through the user's own Supabase session, so Row Level Security decides
 * what they can see (an employee only finds tasks they're allowed to read),
 * and every query is additionally pinned to the active workspace.
 */
export async function GET(req: Request) {
  const ctx = await getAppContext();
  if (!ctx) return Response.json({ error: "Not authenticated" }, { status: 401 });

  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 80);
  if (q.length < 2) return Response.json({ results: [] });

  const supabase = await createClient();
  const cid = ctx.company.id;
  const pattern = likePattern(q);
  const manager = isManagerRole(ctx.role);

  const [tasks, projects, people] = await Promise.all([
    supabase.from("tasks").select("id, title, status, due_date").eq("company_id", cid).ilike("title", pattern).order("updated_at", { ascending: false }).limit(8),
    supabase.from("projects").select("id, name, status").eq("company_id", cid).ilike("name", pattern).order("name").limit(5),
    manager
      ? supabase.from("employees").select("id, full_name, job_title").eq("company_id", cid).ilike("full_name", pattern).order("full_name").limit(5)
      : Promise.resolve({ data: [] as { id: string; full_name: string; job_title: string | null }[], error: null }),
  ]);

  // Employee view: only the tasks that employee could find themselves.
  if (ctx.preview && tasks.data) {
    const visible = new Set((await loadCompanyData(ctx)).tasks.map((t) => t.id));
    tasks.data = tasks.data.filter((t) => visible.has(t.id));
  }

  const err = tasks.error ?? projects.error ?? people.error;
  if (err) {
    console.error("[search]", err.message);
    return Response.json({ error: "Search failed. Please try again." }, { status: 500 });
  }

  const statusLabel = (s: string) => s.replace(/_/g, " ");
  const results: SearchResult[] = [
    ...(people.data ?? []).map((p) => ({ type: "person" as const, id: p.id, title: p.full_name, subtitle: p.job_title, href: `/employees/${p.id}` })),
    ...(projects.data ?? []).map((p) => ({ type: "project" as const, id: p.id, title: p.name, subtitle: statusLabel(p.status), href: `/projects/${p.id}` })),
    ...(tasks.data ?? []).map((t) => ({
      type: "task" as const,
      id: t.id,
      title: t.title,
      subtitle: [statusLabel(t.status), t.due_date ? `due ${t.due_date}` : null].filter(Boolean).join(" · "),
      href: `/tasks/${t.id}`,
    })),
  ];
  return Response.json({ results }, { headers: { "Cache-Control": "no-store" } });
}
