import type { Metadata } from "next";
import { requireManager, isAdminRole } from "@/lib/data/context";
import { createClient } from "@/lib/supabase/server";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { DepartmentsManager, SkillsManager } from "../forms";

export const metadata: Metadata = { title: "Departments & skills" };

export default async function DepartmentsPage() {
  const ctx = await requireManager();
  const supabase = await createClient();
  const [{ data: departments }, { data: skills }, { data: emps }] = await Promise.all([
    supabase.from("departments").select("id, name, color").eq("company_id", ctx.company.id).order("name"),
    supabase.from("skills").select("id, name").eq("company_id", ctx.company.id).order("name"),
    supabase.from("employees").select("id, department_id, employee_departments(department_id)").eq("company_id", ctx.company.id).eq("status", "active"),
  ]);
  // People count in every department they belong to.
  const counts: Record<string, number> = {};
  for (const e of emps ?? []) {
    const ids = new Set([e.department_id, ...(e.employee_departments ?? []).map((d) => d.department_id)]);
    for (const id of ids) if (id) counts[id] = (counts[id] ?? 0) + 1;
  }
  return (
    <div className="grid max-w-5xl gap-5 lg:grid-cols-2">
      <Card>
        <CardHeader title="Departments" description={isAdminRole(ctx.role) ? "Group people to compare workload across teams." : "Only administrators can change departments."} />
        <CardBody className="pt-0">
          <DepartmentsManager departments={departments ?? []} counts={counts} canEdit={isAdminRole(ctx.role)} />
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Skills" description="Tag employees and tasks with skills so Smart Distribution can match them." />
        <CardBody className="pt-0">
          <SkillsManager skills={skills ?? []} />
        </CardBody>
      </Card>
    </div>
  );
}
