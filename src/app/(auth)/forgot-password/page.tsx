"use client";
import { useActionState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requestPasswordReset } from "../actions";
import { Field, Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { FormAlert } from "../auth-form-bits";

export default function ForgotPasswordPage() {
  const [state, action] = useActionState(requestPasswordReset, undefined);
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Reset your password</h1>
      <p className="mb-7 mt-1.5 text-sm text-muted">Enter your email and we&apos;ll send you a secure reset link.</p>
      <form action={action} className="space-y-4" noValidate>
        <FormAlert error={state?.error} message={state?.message} />
        <Field label="Email" htmlFor="email" error={state?.fieldErrors?.email}>
          <Input id="email" name="email" type="email" autoComplete="email" required />
        </Field>
        <SubmitButton size="lg" className="w-full" pendingText="Sending…">
          Send reset link
        </SubmitButton>
      </form>
      <Link href="/login" className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-fg">
        <ArrowLeft className="h-4 w-4" /> Back to sign in
      </Link>
    </>
  );
}
