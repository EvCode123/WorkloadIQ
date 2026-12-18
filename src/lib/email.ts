import "server-only";
import { env, features } from "@/lib/env";

/**
 * Sends a transactional email through Resend (https://resend.com) when
 * RESEND_API_KEY is configured. Returns false (and does nothing) otherwise, so
 * callers can fall back to in-app delivery. Swap this function to use another
 * provider (Postmark, SES, SendGrid…) without touching callers.
 */
export async function sendEmail({ to, subject, text, html }: { to: string; subject: string; text: string; html?: string }): Promise<boolean> {
  if (!features.email()) return false;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.resendKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: env.emailFrom, to, subject, text, html: html ?? undefined }),
    });
    if (!res.ok) console.error("Email send failed", res.status);
    return res.ok;
  } catch (e) {
    console.error("Email send error", e);
    return false;
  }
}

export function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export function emailLayout(title: string, body: string, cta?: { label: string; url: string }) {
  return `<!doctype html><html><body style="margin:0;background:#f5f7fb;font-family:Inter,Segoe UI,Arial,sans-serif;color:#0d1733">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table width="560" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:16px;border:1px solid #e3e8f0">
<tr><td style="padding:28px 32px 8px;font-size:18px;font-weight:600">WorkloadIQ</td></tr>
<tr><td style="padding:8px 32px;font-size:16px;font-weight:600">${escapeHtml(title)}</td></tr>
<tr><td style="padding:4px 32px 20px;font-size:14px;line-height:1.6;color:#55617a">${body}</td></tr>
${cta ? `<tr><td style="padding:0 32px 32px"><a href="${cta.url}" style="display:inline-block;background:#4f46e5;color:#fff;text-decoration:none;padding:10px 18px;border-radius:10px;font-size:14px;font-weight:600">${escapeHtml(cta.label)}</a></td></tr>` : ""}
</table></td></tr></table></body></html>`;
}
