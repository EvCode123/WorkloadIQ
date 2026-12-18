import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getMemberships, getUser } from "@/lib/data/context";
import { Logo } from "@/components/brand/logo";
import { OnboardingWizard } from "./wizard";

export const metadata: Metadata = { title: "Set up your workspace" };

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ new?: string; next?: string }> }) {
  const user = await getUser();
  if (!user) redirect("/login?next=/onboarding");
  const memberships = await getMemberships();
  const sp = await searchParams;
  if (memberships.length > 0 && !sp.new) redirect("/dashboard");
  const hasDemo = memberships.some((m) => m.isDemo);

  return (
    <div className="min-h-screen bg-bg">
      <header className="flex items-center justify-between px-6 py-5 sm:px-10">
        <Logo />
        <form action="/auth/signout" method="post">
          <button className="text-sm text-muted hover:text-fg">Sign out</button>
        </form>
      </header>
      <main className="mx-auto max-w-3xl px-6 pb-16 pt-4">
        <OnboardingWizard
          defaultName={(user.user_metadata?.full_name as string | undefined) ?? ""}
          hasDemo={hasDemo}
          isAdditional={memberships.length > 0}
          next={sp.next === "/billing" ? "/billing" : undefined}
        />
      </main>
    </div>
  );
}
