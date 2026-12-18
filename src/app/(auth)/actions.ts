"use server";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { resolveAppPath } from "@/lib/data/context";
import { fieldErrors, formToObject, passwordSchema, safeNext, signInSchema, signUpSchema, emailSchema } from "@/lib/validation";

export type AuthState = { error?: string; fieldErrors?: Record<string, string>; message?: string } | undefined;

async function origin() {
  const env = process.env.NEXT_PUBLIC_APP_URL;
  if (env) return env.replace(/\/$/, "");
  const h = await headers();
  return `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
}

/**
 * Errors that aren't the user's fault (wrong server settings, Supabase unreachable).
 * Details go to the server log (Vercel → Logs); the user gets a clear, safe message.
 */
function serviceError(action: string, error: { message: string; status?: number; code?: string }): string {
  console.error(`[auth] ${action} failed`, { status: error.status, code: error.code, message: error.message });
  if (error.status === 401 || /api key|apikey|jwt/i.test(error.message)) {
    return "Sign-in isn't configured correctly on this server (the Supabase key was rejected). The site owner needs to check the Supabase environment variables.";
  }
  if (!error.status || error.status >= 500 || /fetch|network|timeout/i.test(error.message)) {
    return "We couldn't reach the sign-in service. Please try again in a moment. If it keeps happening, the site owner should check the Supabase URL setting.";
  }
  return "Something went wrong. Please try again.";
}

export async function signIn(_: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = signInSchema.safeParse(formToObject(formData));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };
  const supabase = await createClient();
  const { data: signedIn, error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    if (error.code === "email_not_confirmed" || /confirm/i.test(error.message)) {
      return { error: "Please confirm your email address first — check your inbox (and spam folder)." };
    }
    if (error.code === "invalid_credentials" || /invalid login credentials/i.test(error.message)) {
      return { error: "Incorrect email or password. New here? Create an account first." };
    }
    return { error: serviceError("sign-in", error) };
  }
  redirect(await resolveAppPath(supabase, signedIn.user.id, safeNext(formData.get("next"))));
}

export async function signUp(_: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = signUpSchema.safeParse(formToObject(formData));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };
  const next = safeNext(formData.get("next"), "/onboarding");
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: { full_name: parsed.data.fullName },
      emailRedirectTo: `${await origin()}/auth/callback?next=${encodeURIComponent(next)}`,
    },
  });
  if (error) {
    if (/already registered|exists/i.test(error.message)) return { error: "An account with this email already exists. Try signing in." };
    if (/password/i.test(error.message)) return { fieldErrors: { password: error.message } };
    if (error.code === "over_email_send_rate_limit" || /rate limit/i.test(error.message)) {
      return { error: "Too many sign-up emails were sent recently. Please wait a few minutes and try again." };
    }
    return { error: serviceError("sign-up", error) };
  }
  if (!data.session) {
    return { message: `We sent a confirmation link to ${parsed.data.email}. Open it to activate your account.` };
  }
  redirect(await resolveAppPath(supabase, data.session.user.id, next));
}

export async function requestPasswordReset(_: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = emailSchema.safeParse(formData.get("email"));
  if (!parsed.success) return { fieldErrors: { email: "Enter a valid email address" } };
  const supabase = await createClient();
  await supabase.auth.resetPasswordForEmail(parsed.data, {
    redirectTo: `${await origin()}/auth/callback?next=/reset-password`,
  });
  // Same response whether or not the account exists (prevents email enumeration).
  return { message: "If an account exists for that email, a reset link is on its way." };
}

export async function updatePassword(_: AuthState, formData: FormData): Promise<AuthState> {
  const password = passwordSchema.safeParse(formData.get("password"));
  if (!password.success) return { fieldErrors: { password: password.error.issues[0].message } };
  if (formData.get("password") !== formData.get("confirm")) return { fieldErrors: { confirm: "Passwords don't match" } };
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return { error: "Your reset link has expired. Request a new one." };
  const { error } = await supabase.auth.updateUser({ password: password.data });
  if (error) return { error: /different|same/i.test(error.message) ? "Choose a password you haven't used before." : "Could not update your password." };
  redirect(await resolveAppPath(supabase, data.user.id, "/dashboard?password=updated"));
}
