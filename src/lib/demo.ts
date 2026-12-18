import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { addDays, todayInTimeZone } from "@/lib/workload/dates";

/**
 * Seeds a DEMO workspace (companies.is_demo = true) with clearly fictional
 * sample data so prospective customers can explore every feature. Demo data
 * lives only in its own isolated company and is labeled "Demo" throughout the UI.
 */
export async function seedDemoCompany(supabase: SupabaseClient<Database>, companyId: string, userId: string, timeZone: string) {
  const today = todayInTimeZone(timeZone);
  const d = (n: number) => addDays(today, n);

  // Departments
  const { data: depts, error: dErr } = await supabase
    .from("departments")
    .insert([
      { company_id: companyId, name: "Marketing", color: "#257de0" },
      { company_id: companyId, name: "Creative", color: "#f47230" },
      { company_id: companyId, name: "Client Services", color: "#00b894" },
      { company_id: companyId, name: "Operations", color: "#f2a600" },
    ])
    .select("id, name");
  if (dErr) throw dErr;
  const dept = (name: string) => depts!.find((x) => x.name === name)!.id;

  // Skills
  const skillNames = ["Copywriting", "Design", "SEO", "Analytics", "Project management", "Video", "Client communication", "Paid media"];
  const { data: skills, error: sErr } = await supabase
    .from("skills")
    .insert(skillNames.map((name) => ({ company_id: companyId, name })))
    .select("id, name");
  if (sErr) throw sErr;
  const skill = (name: string) => skills!.find((x) => x.name === name)!.id;

  // Employees (fictional people)
  const people = [
    { key: "sarah", full_name: "Sarah Chen", job_title: "Content Strategist", dept: "Marketing", hours: 40, skills: ["Copywriting", "SEO"] },
    { key: "james", full_name: "James Okafor", job_title: "Marketing Manager", dept: "Marketing", hours: 40, skills: ["Paid media", "Analytics", "Project management"] },
    { key: "priya", full_name: "Priya Patel", job_title: "SEO Specialist", dept: "Marketing", hours: 30, skills: ["SEO", "Analytics", "Copywriting"] },
    { key: "marcus", full_name: "Marcus Rivera", job_title: "Senior Designer", dept: "Creative", hours: 40, skills: ["Design", "Video"] },
    { key: "elena", full_name: "Elena Novak", job_title: "Designer", dept: "Creative", hours: 20, skills: ["Design"] },
    { key: "tom", full_name: "Tom Becker", job_title: "Video Producer", dept: "Creative", hours: 32, skills: ["Video", "Design"] },
    { key: "aisha", full_name: "Aisha Mohammed", job_title: "Account Manager", dept: "Client Services", hours: 40, skills: ["Client communication", "Project management"] },
    { key: "liam", full_name: "Liam O'Connor", job_title: "Account Coordinator", dept: "Client Services", hours: 40, skills: ["Client communication", "Copywriting"] },
    { key: "grace", full_name: "Grace Kim", job_title: "Operations Lead", dept: "Operations", hours: 40, skills: ["Project management", "Analytics"] },
    { key: "daniel", full_name: "Daniel Silva", job_title: "Finance Assistant", dept: "Operations", hours: 24, skills: ["Analytics"] },
  ];
  const { data: emps, error: eErr } = await supabase
    .from("employees")
    .insert(
      people.map((p) => ({
        company_id: companyId,
        full_name: p.full_name,
        email: `${p.key}@northwind.example`,
        job_title: p.job_title,
        department_id: dept(p.dept),
        weekly_hours: p.hours,
      })),
    )
    .select("id, full_name");
  if (eErr) throw eErr;
  const emp = (key: string) => emps!.find((x) => x.full_name === people.find((p) => p.key === key)!.full_name)!.id;

  const { error: esErr } = await supabase.from("employee_skills").insert(
    people.flatMap((p) => p.skills.map((s) => ({ company_id: companyId, employee_id: emp(p.key), skill_id: skill(s) }))),
  );
  if (esErr) throw esErr;

  await supabase.from("employee_time_off").insert([
    { company_id: companyId, employee_id: emp("elena"), start_date: d(2), end_date: d(3), note: "Training course" },
    { company_id: companyId, employee_id: emp("grace"), start_date: d(9), end_date: d(13), note: "Vacation" },
  ]);

  // Projects
  const { data: projs, error: pErr } = await supabase
    .from("projects")
    .insert([
      { company_id: companyId, name: "Spring Campaign Launch", description: "Multi-channel launch for a retail client's spring collection.", department_id: dept("Marketing"), color: "#257de0", start_date: d(-21), due_date: d(12), created_by: userId },
      { company_id: companyId, name: "Website Redesign", description: "Full redesign of the agency website and case studies.", department_id: dept("Creative"), color: "#f47230", start_date: d(-35), due_date: d(9), created_by: userId },
      { company_id: companyId, name: "Client Onboarding Q1", description: "Onboard three new retainer clients.", department_id: dept("Client Services"), color: "#00b894", start_date: d(-10), due_date: d(30), created_by: userId },
      { company_id: companyId, name: "Internal Ops Improvements", description: "Process and tooling improvements.", department_id: dept("Operations"), color: "#6a4ce2", start_date: d(-14), created_by: userId },
    ])
    .select("id, name");
  if (pErr) throw pErr;
  const proj = (name: string) => projs!.find((x) => x.name.startsWith(name))!.id;

  type T = {
    title: string;
    p: string | null;
    a: string[];
    est: number;
    due: number | null;
    status?: "not_started" | "in_progress" | "waiting" | "completed";
    priority?: "low" | "medium" | "high" | "urgent";
    progress?: number;
    actual?: number;
    doneAgo?: number;
    waitOn?: string;
    skills?: string[];
    start?: number;
  };
  const tasks: T[] = [
    // Spring Campaign Launch
    { title: "Campaign messaging framework", p: "Spring", a: ["sarah"], est: 10, due: -12, status: "completed", actual: 12, doneAgo: 13, skills: ["Copywriting"] },
    { title: "Landing page copy", p: "Spring", a: ["sarah"], est: 8, due: 2, status: "in_progress", progress: 40, priority: "high", skills: ["Copywriting"] },
    { title: "Email nurture sequence (5 emails)", p: "Spring", a: ["sarah"], est: 14, due: 6, priority: "medium", skills: ["Copywriting"] },
    { title: "Paid social media plan", p: "Spring", a: ["james"], est: 12, due: 1, status: "in_progress", progress: 50, priority: "high", skills: ["Paid media"] },
    { title: "Campaign budget allocation", p: "Spring", a: ["james"], est: 6, due: -2, status: "in_progress", progress: 60, priority: "urgent", skills: ["Analytics"] },
    { title: "Influencer outreach shortlist", p: "Spring", a: ["james"], est: 8, due: 4, priority: "low" },
    { title: "Weekly performance dashboard", p: "Spring", a: ["james"], est: 6, due: 3, priority: "medium", skills: ["Analytics"] },
    { title: "Competitor ad review", p: "Spring", a: ["james"], est: 5, due: 5, priority: "low", skills: ["Paid media"] },
    { title: "Keyword research for launch pages", p: "Spring", a: ["priya"], est: 6, due: -9, status: "completed", actual: 5, doneAgo: 9, skills: ["SEO"] },
    { title: "On-page SEO for collection pages", p: "Spring", a: ["priya"], est: 9, due: 7, status: "in_progress", progress: 20, skills: ["SEO"] },
    { title: "Campaign hero visuals", p: "Spring", a: ["marcus", "elena"], est: 16, due: 3, status: "in_progress", progress: 30, priority: "high", skills: ["Design"] },
    { title: "Launch teaser video", p: "Spring", a: ["tom"], est: 18, due: 8, status: "in_progress", progress: 25, priority: "high", skills: ["Video"] },
    { title: "Social ad creative set", p: "Spring", a: ["elena"], est: 10, due: 6, skills: ["Design"] },
    // Website Redesign (behind schedule)
    { title: "Sitemap and information architecture", p: "Website", a: ["marcus"], est: 8, due: -25, status: "completed", actual: 11, doneAgo: 22, skills: ["Design"] },
    { title: "Homepage design", p: "Website", a: ["marcus"], est: 16, due: -8, status: "completed", actual: 24, doneAgo: 5, skills: ["Design"] },
    { title: "Case study page template", p: "Website", a: ["marcus"], est: 10, due: -4, status: "in_progress", progress: 50, priority: "high", skills: ["Design"] },
    { title: "Services page design", p: "Website", a: ["marcus"], est: 10, due: -2, status: "in_progress", progress: 20, priority: "medium", skills: ["Design"] },
    { title: "Design system components", p: "Website", a: ["marcus"], est: 14, due: 5, priority: "medium", skills: ["Design"] },
    { title: "About page copy", p: "Website", a: ["sarah"], est: 5, due: -6, status: "waiting", progress: 80, waitOn: "marcus" },
    { title: "Case study write-ups (3)", p: "Website", a: ["liam"], est: 9, due: -3, status: "waiting", progress: 60, waitOn: "marcus", skills: ["Copywriting"] },
    { title: "Image selection for portfolio", p: "Website", a: ["elena"], est: 4, due: -1, status: "waiting", progress: 50, waitOn: "marcus", skills: ["Design"] },
    { title: "Showreel edit for homepage", p: "Website", a: ["tom"], est: 12, due: -20, status: "completed", actual: 15, doneAgo: 18, skills: ["Video"] },
    { title: "Website SEO migration plan", p: "Website", a: ["priya"], est: 6, due: -14, status: "completed", actual: 8, doneAgo: 12, skills: ["SEO"] },
    // Client Onboarding
    { title: "Kickoff deck for Bloom & Co.", p: "Client", a: ["aisha"], est: 6, due: -5, status: "completed", actual: 6, doneAgo: 6, skills: ["Client communication"] },
    { title: "Kickoff call notes and next steps", p: "Client", a: ["aisha"], est: 3, due: 1, status: "in_progress", progress: 70 },
    { title: "Onboarding questionnaire review", p: "Client", a: ["liam"], est: 4, due: 9 },
    { title: "Contract and SOW for Harbor Foods", p: "Client", a: ["aisha"], est: 5, due: 4, priority: "high", skills: ["Client communication"] },
    { title: "Brand asset collection", p: "Client", a: ["liam"], est: 3, due: 12 },
    { title: "Reporting template setup", p: "Client", a: ["grace"], est: 6, due: 15, skills: ["Analytics"] },
    // Ops
    { title: "Monthly invoicing run", p: "Internal", a: ["daniel"], est: 8, due: 2, status: "in_progress", progress: 30, priority: "high", skills: ["Analytics"] },
    { title: "Expense policy update", p: "Internal", a: ["grace"], est: 4, due: null, priority: "low" },
    { title: "Time-tracking tool evaluation", p: "Internal", a: ["grace"], est: 6, due: 10, priority: "medium" },
    { title: "Q4 utilisation report", p: "Internal", a: ["daniel"], est: 5, due: -16, status: "completed", actual: 4, doneAgo: 16, skills: ["Analytics"] },
    { title: "Vendor contract renewals", p: "Internal", a: ["grace", "daniel"], est: 6, due: 18 },
    { title: "Team offsite planning", p: null, a: [], est: 6, due: 20, priority: "low" },
    { title: "Refresh brand guidelines PDF", p: null, a: [], est: 8, due: 14, priority: "medium", skills: ["Design"] },
  ];

  const { data: inserted, error: tErr } = await supabase
    .from("tasks")
    .insert(
      tasks.map((t) => ({
        company_id: companyId,
        project_id: t.p ? proj(t.p) : null,
        title: t.title,
        status: t.status ?? "not_started",
        priority: t.priority ?? "medium",
        estimated_hours: t.est,
        actual_hours: t.actual ?? (t.status === "in_progress" ? Math.round(t.est * ((t.progress ?? 0) / 100) * 10) / 10 : null),
        progress: t.progress ?? 0,
        start_date: t.start !== undefined ? d(t.start) : null,
        due_date: t.due === null ? null : d(t.due),
        waiting_on_employee_id: t.waitOn ? emp(t.waitOn) : null,
        waiting_reason: t.waitOn ? "Waiting for design review" : null,
        created_by: userId,
      })),
    )
    .select("id, title");
  if (tErr) throw tErr;
  const taskId = (title: string) => inserted!.find((x) => x.title === title)!.id;

  const assignments = tasks.flatMap((t) =>
    t.a.map((k) => ({ company_id: companyId, task_id: taskId(t.title), employee_id: emp(k), assigned_by: userId })),
  );
  const { error: aErr } = await supabase.from("task_assignments").insert(assignments);
  if (aErr) throw aErr;

  const taskSkillRows = tasks.flatMap((t) => (t.skills ?? []).map((s) => ({ company_id: companyId, task_id: taskId(t.title), skill_id: skill(s) })));
  if (taskSkillRows.length) await supabase.from("task_skills").insert(taskSkillRows);

  // Backdate completion times for history-based analytics.
  for (const t of tasks.filter((x) => x.status === "completed" && x.doneAgo !== undefined)) {
    await supabase.from("tasks").update({ completed_at: `${d(-t.doneAgo!)}T16:00:00Z` }).eq("id", taskId(t.title));
  }

  await supabase.from("task_comments").insert([
    { company_id: companyId, task_id: taskId("About page copy"), author_id: userId, body: "Copy is ready — just needs Marcus to confirm it fits the new layout." },
    { company_id: companyId, task_id: taskId("Campaign budget allocation"), author_id: userId, body: "Client asked to shift 15% from search to social. Please factor that in." },
  ]);

  // Sample workload history for the last 14 days (demo only, labeled as such).
  const base: Record<string, number> = { sarah: 88, james: 125, priya: 45, marcus: 140, elena: 95, tom: 70, aisha: 55, liam: 30, grace: 35, daniel: 60 };
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const snapshots = people.flatMap((p) =>
    Array.from({ length: 14 }, (_, i) => {
      const pct = Math.max(5, Math.round(base[p.key] * (0.82 + i * 0.012) + (rand() - 0.5) * 14));
      const cap = p.hours;
      return {
        company_id: companyId,
        employee_id: emp(p.key),
        snapshot_date: d(-14 + i),
        capacity_hours: cap,
        demand_hours: Math.round(((pct / 100) * cap) * 10) / 10,
        remaining_hours: Math.round(((pct / 100) * cap * 1.6) * 10) / 10,
        workload_pct: pct,
        active_tasks: Math.max(1, Math.round(pct / 25)),
        overdue_tasks: pct > 110 ? 2 : 0,
      };
    }),
  );
  await supabase.from("workload_snapshots").insert(snapshots);
}
