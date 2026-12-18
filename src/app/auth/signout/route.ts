import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ACTIVE_COMPANY_COOKIE } from "@/lib/data/context";
import { safeNext } from "@/lib/validation";

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  await supabase.auth.signOut();
  let next = "/login";
  try {
    const fd = await request.formData();
    next = safeNext(fd.get("next"), "/login");
  } catch {
    // no body
  }
  const res = NextResponse.redirect(new URL(next, request.nextUrl.origin), { status: 303 });
  res.cookies.delete(ACTIVE_COMPANY_COOKIE);
  return res;
}
