import type { Metadata } from "next";
import Link from "next/link";
import { SignupForm } from "./signup-form";
import { safeNext } from "@/lib/validation";

export const metadata: Metadata = { title: "Create your account" };

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ next?: string; email?: string }> }) {
  const sp = await searchParams;
  const next = safeNext(sp.next, "/onboarding");
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Create your account</h1>
      <p className="mb-7 mt-1.5 text-sm text-muted">Start understanding your team&apos;s workload in minutes.</p>
      <SignupForm next={next} email={sp.email} />
      <p className="mt-6 text-center text-sm text-muted">
        Already have an account?{" "}
        <Link href={`/login${sp.next ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-medium text-primary hover:underline">
          Sign in
        </Link>
      </p>
    </>
  );
}
