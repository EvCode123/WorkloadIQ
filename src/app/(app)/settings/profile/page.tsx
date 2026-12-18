import type { Metadata } from "next";
import { requireContext } from "@/lib/data/context";
import { features } from "@/lib/env";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { NotificationPrefsForm, ProfileForm } from "../forms";
import { LeaveWorkspace } from "./leave";

export const metadata: Metadata = { title: "Profile & notifications" };

export default async function ProfilePage() {
  const ctx = await requireContext();
  return (
    <div className="max-w-3xl space-y-5">
      <Card>
        <CardHeader title="Your profile" />
        <CardBody className="pt-0">
          <ProfileForm fullName={ctx.profile?.full_name ?? ""} email={ctx.user.email} />
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Notifications" description="Choose what you're notified about. Changes save automatically." />
        <CardBody className="pt-0">
          <NotificationPrefsForm prefs={(ctx.profile?.notification_prefs ?? {}) as Record<string, boolean>} emailAvailable={features.email()} />
        </CardBody>
      </Card>
      {/* Everyone can leave except the founder (they delete the workspace instead). */}
      {ctx.company.created_by !== ctx.user.id && (
        <Card>
          <CardHeader title="Leave workspace" description={`Stop being a member of ${ctx.company.name}. Your task history stays with the company.`} />
          <CardBody className="pt-0">
            <LeaveWorkspace />
          </CardBody>
        </Card>
      )}
    </div>
  );
}
