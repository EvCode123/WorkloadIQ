"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ACTIVE_COMPANY_COOKIE, getMemberships } from "@/lib/data/context";
import { createClient } from "@/lib/supabase/server";

export async function switchCompany(companyId: string) {
  const memberships = await getMemberships();
  // Only allow switching into a workspace the user actually belongs to.
  const target = memberships.find((m) => m.companyId === companyId);
  if (!target) return;
  (await cookies()).set(ACTIVE_COMPANY_COOKIE, companyId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  // Go straight to the right homepage: employees start on their own task list.
  redirect(`/w/${companyId}/${target.role === "employee" ? "my-work" : "dashboard"}`);
}

const TOKEN_RE = /^[A-Za-z0-9_-]{20,100}$/;

/** Accept an invitation for the signed-in user. The database checks the token, expiry and email. */
export async function acceptInvitation(token: string): Promise<{ error: string } | void> {
  if (!TOKEN_RE.test(token)) return { error: "This invitation link is not valid." };
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) redirect(`/login?next=${encodeURIComponent(`/invite/${token}`)}`);
  const { data: companyId, error } = await supabase.rpc("accept_invitation", { p_token: token });
  if (error || !companyId) return { error: error?.code === "P0001" || error?.code === "42501" ? error.message : "We couldn't accept this invitation. Please try again." };
  (await cookies()).set(ACTIVE_COMPANY_COOKIE, companyId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  const { data: m } = await supabase.from("company_memberships").select("role").eq("company_id", companyId).eq("user_id", userData.user.id).maybeSingle();
  redirect(`/w/${companyId}/${m?.role === "employee" ? "my-work" : "dashboard"}`);
}
