"use client";
import { useActionState } from "react";
import { signUp } from "../actions";
import { Field, Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { FormAlert, GoogleButton } from "../auth-form-bits";

export function SignupForm({ next, email }: { next: string; email?: string }) {
  const [state, action] = useActionState(signUp, undefined);
  if (state?.message) return <FormAlert message={state.message} />;
  return (
    <div className="space-y-4">
      <GoogleButton next={next} />
      <form action={action} className="space-y-4" noValidate>
        <input type="hidden" name="next" value={next} />
        <FormAlert error={state?.error} />
        <Field label="Full name" htmlFor="fullName" error={state?.fieldErrors?.fullName}>
          <Input id="fullName" name="fullName" autoComplete="name" required placeholder="Jordan Lee" />
        </Field>
        <Field label="Work email" htmlFor="email" error={state?.fieldErrors?.email}>
          <Input id="email" name="email" type="email" autoComplete="email" required defaultValue={email} placeholder="you@company.com" />
        </Field>
        <Field label="Password" htmlFor="password" error={state?.fieldErrors?.password} hint="At least 8 characters, with a letter and a number.">
          <Input id="password" name="password" type="password" autoComplete="new-password" required />
        </Field>
        <SubmitButton size="lg" className="w-full" pendingText="Creating account…">
          Create account
        </SubmitButton>
        <p className="text-center text-xs text-subtle">Free plan includes up to 3 employees. No credit card required.</p>
      </form>
    </div>
  );
}
