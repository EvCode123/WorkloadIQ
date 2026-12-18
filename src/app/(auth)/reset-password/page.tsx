"use client";
import { useActionState } from "react";
import { updatePassword } from "../actions";
import { Field, Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { FormAlert } from "../auth-form-bits";

export default function ResetPasswordPage() {
  const [state, action] = useActionState(updatePassword, undefined);
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Choose a new password</h1>
      <p className="mb-7 mt-1.5 text-sm text-muted">You&apos;ll stay signed in after updating it.</p>
      <form action={action} className="space-y-4" noValidate>
        <FormAlert error={state?.error} />
        <Field label="New password" htmlFor="password" error={state?.fieldErrors?.password} hint="At least 8 characters, with a letter and a number.">
          <Input id="password" name="password" type="password" autoComplete="new-password" required />
        </Field>
        <Field label="Confirm password" htmlFor="confirm" error={state?.fieldErrors?.confirm}>
          <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required />
        </Field>
        <SubmitButton size="lg" className="w-full" pendingText="Updating…">
          Update password
        </SubmitButton>
      </form>
    </>
  );
}
