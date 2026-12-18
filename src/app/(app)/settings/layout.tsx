import { requireContext, isAdminRole, isManagerRole } from "@/lib/data/context";
import { PageHeader } from "@/components/ui/page-header";
import { SettingsTabs } from "./tabs";

const ROLE_LABEL = { owner: "the owner", admin: "an administrator", manager: "a manager", employee: "a member" } as const;

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireContext();
  const tabs = [
    ...(ctx.role === "owner" ? [{ key: "/settings", label: "Company" }] : []),
    ...(isManagerRole(ctx.role) ? [{ key: "/settings/workload", label: "Workload rules" }] : []),
    ...(isManagerRole(ctx.role) ? [{ key: "/settings/departments", label: "Departments & skills" }] : []),
    ...(isAdminRole(ctx.role) ? [{ key: "/settings/members", label: "Members & invitations" }] : []),
    { key: "/settings/profile", label: "Profile & notifications" },
  ];
  return (
    <div>
      <PageHeader title="Settings" description={`${ctx.company.name} · You are ${ROLE_LABEL[ctx.role]} of this workspace`} />
      <SettingsTabs tabs={tabs} />
      {children}
    </div>
  );
}
