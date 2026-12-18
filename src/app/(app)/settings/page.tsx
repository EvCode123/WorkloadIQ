import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireContext, isManagerRole } from "@/lib/data/context";
import { COMPANY_SIZES } from "@/lib/validation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { CompanyForm, DangerZone } from "./forms";

export const metadata: Metadata = { title: "Settings" };

export default async function CompanySettingsPage() {
  const ctx = await requireContext();
  if (ctx.role !== "owner") redirect(isManagerRole(ctx.role) ? "/settings/workload" : "/settings/profile");
  return (
    <div className="max-w-3xl space-y-5">
      <Card>
        <CardHeader title="Company" description="Basic details about your organization." />
        <CardBody className="pt-0">
          <CompanyForm company={ctx.company} sizes={COMPANY_SIZES} />
        </CardBody>
      </Card>
      <Card className="border-st-over/30">
        <CardHeader title="Danger zone" />
        <CardBody className="pt-0">
          {ctx.company.created_by === ctx.user.id || !ctx.company.created_by ? (
            <DangerZone companyName={ctx.company.name} isDemo={ctx.company.is_demo} />
          ) : (
            <p className="text-sm text-muted">Only the person who created this workspace can delete it. As a co-owner you can leave it from your Profile settings.</p>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
