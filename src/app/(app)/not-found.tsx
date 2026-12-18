import Link from "@/components/workspace";
import { SearchX } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { buttonClasses } from "@/components/ui/button";

export default function NotFound() {
  return (
    <EmptyState
      icon={SearchX}
      title="Not found"
      description="This item doesn't exist or you don't have access to it."
      action={<Link href="/dashboard" className={buttonClasses("primary")}>Back to dashboard</Link>}
    />
  );
}
