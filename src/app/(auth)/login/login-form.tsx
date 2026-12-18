"use client";
import { useActionState } from "react";
import Link from "next/link";
import { signIn } from "../actions";
import { Field, Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { FormAlert, GoogleButton } from "../auth-form-bits";

export function LoginForm({ next, notice }: { next: string; notice?: string }) {
  const [state, action] = useActionState(signIn, undefined);
  return (
    <div className="space-y-4">
      <GoogleButton next={next} />
      <form action={action} className="space-y-4" noValidate>
        <input type="hidden" name="next" value={next} />
        <FormAlert error={state?.error} message={!state ? notice : undefined} />
        <Field label="Work email" htmlFor="email" error={state?.fieldErrors?.email}>
          <Input id="email" name="email" type="email" autoComplete="email" required placeholder="you@company.com" aria-invalid={!!state?.fieldErrors?.email} />
        </Field>
        <Field label="Password" htmlFor="password" error={state?.fieldErrors?.password}>
          <Input id="password" name="password" type="password" autoComplete="current-password" required aria-invalid={!!state?.fieldErrors?.password} />
        </Field>
        <div className="flex justify-end">
          <Link href="/forgot-password" className="text-[13px] font-medium text-primary hover:underline">
            Forgot password?
          </Link>
        </div>
        <SubmitButton size="lg" className="w-full" pendingText="Signing in…">
          Sign in
        </SubmitButton>
      </form>
    </div>
  );
}
