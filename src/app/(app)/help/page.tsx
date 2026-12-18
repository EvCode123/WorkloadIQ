import type { Metadata } from "next";
import { requireContext } from "@/lib/data/context";
import { guidesFor } from "@/components/tour/guides";
import { PageHeader } from "@/components/ui/page-header";
import { HelpGuides } from "./help-guides";

export const metadata: Metadata = { title: "Help" };

export default async function HelpPage() {
  const ctx = await requireContext();
  // In employee view, list the employee guides: that's what this person would see.
  const guides = guidesFor(ctx.role).map((g) => ({ id: g.id, title: g.title, summary: g.summary, steps: g.steps.length }));
  return (
    <div className="max-w-4xl">
      <PageHeader title="Help" description="Short, step-by-step walkthroughs. Pick one and WorkloadIQ shows you exactly where to click." />
      <HelpGuides guides={guides} />
    </div>
  );
}
