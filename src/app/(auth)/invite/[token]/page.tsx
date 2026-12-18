import type { Metadata } from "next";
import Link from "next/link";
import { MailCheck, XCircle } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getUser } from "@/lib/data/context";
import { buttonClasses } from "@/components/ui/button";
import { ROLE_LABEL } from "@/lib/utils";
import { AcceptInvite } from "./accept";

export const metadata: Metadata = { title: "Join workspace" };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const valid = /^[A-Za-z0-9_-]{20,100}$/.test(token);
  const supabase = await createClient();
  const { data } = valid ? await supabase.rpc("get_invitation_preview", { p_token: token }) : { data: null };
  const invite = data?.[0];
  const user = await getUser();
  const next = encodeURIComponent(`/invite/${token}`);

  if (!invite || invite.expired || invite.accepted) {
    const msg = !invite
      ? "This invitation link isn't valid. Check that you copied the whole link."
      : invite.accepted
        ? "This invitation has already been used."
        : "This invitation has expired. Ask your administrator to send a new one.";
    return (
      <div className="text-center">
        <XCircle className="mx-auto h-10 w-10 text-st-over" />
        <h1 className="mt-4 text-xl font-semibold text-fg">Invitation unavailable</h1>
        <p className="mt-2 text-sm text-muted">{msg}</p>
        <Link href={user ? "/dashboard" : "/login"} className={buttonClasses("secondary", "md", "mt-6")}>
          {user ? "Go to dashboard" : "Sign in"}
        </Link>
      </div>
    );
  }

  const emailMatches = user?.email?.toLowerCase() === invite.email.toLowerCase();
  return (
    <div>
      <MailCheck className="h-10 w-10 text-primary" />
      <h1 className="mt-4 text-2xl font-semibold tracking-tight text-fg">Join {invite.company_name}</h1>
      <p className="mt-2 text-sm text-muted">
        You&apos;ve been invited as <b className="text-fg">{invite.role === "owner" ? "a co-owner" : ROLE_LABEL[invite.role]}</b> using <b className="text-fg">{invite.email}</b>.
      </p>
      {!user ? (
        <div className="mt-6 space-y-3">
          <Link href={`/signup?next=${next}&email=${encodeURIComponent(invite.email)}`} className={buttonClasses("primary", "md", "w-full")}>
            Create an account to join
          </Link>
          <Link href={`/login?next=${next}`} className={buttonClasses("secondary", "md", "w-full")}>
            I already have an account
          </Link>
        </div>
      ) : emailMatches ? (
        <AcceptInvite token={token} />
      ) : (
        <div className="mt-6 rounded-xl border border-st-high/30 bg-st-high-soft p-4 text-sm text-st-high-ink">
          You&apos;re signed in as <b>{user.email}</b>, but this invitation is for <b>{invite.email}</b>. Sign out and sign in with the invited email to accept it.
          <form action="/auth/signout" method="post" className="mt-3">
            <input type="hidden" name="next" value={`/login?next=${next}`} />
            <button className={buttonClasses("secondary", "sm")}>Sign out</button>
          </form>
        </div>
      )}
    </div>
  );
}
