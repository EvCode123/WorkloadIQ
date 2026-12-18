import type { Metadata } from "next";
import Link from "next/link";
import { LoginForm } from "./login-form";
import { safeNext } from "@/lib/validation";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const sp = await searchParams;
  const next = safeNext(sp.next);
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Welcome back</h1>
      <p className="mb-7 mt-1.5 text-sm text-muted">Sign in to your WorkloadIQ workspace.</p>
      <LoginForm next={next} notice={sp.error === "link" ? "That sign-in link is invalid or has expired. Please sign in again." : undefined} />
      <p className="mt-6 text-center text-sm text-muted">
        New to WorkloadIQ?{" "}
        <Link href={`/signup${sp.next ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-medium text-primary hover:underline">
          Create an account
        </Link>
      </p>
    </>
  );
}
