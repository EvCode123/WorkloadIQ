import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isWorkspacePath, parseWorkspacePath, WORKSPACE_HEADER, WORKSPACE_PATH_HEADER } from "@/lib/workspace-path";

const PUBLIC_PREFIXES = ["/login", "/signup", "/forgot-password", "/auth", "/invite", "/api/stripe/webhook", "/api/cron", "/pricing"];

/** Refreshes the Supabase session cookie and redirects anonymous users away from app pages. */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  // Do not add logic between createServerClient and getUser(): it refreshes the session.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const fullPath = request.nextUrl.pathname;
  const ws = parseWorkspacePath(fullPath);
  // The app route this request is for ("/w/<id>/tasks" → "/tasks").
  const path = ws ? ws.rest : fullPath;
  const isPublic = path === "/" || PUBLIC_PREFIXES.some((p) => path === p || path.startsWith(p + "/"));

  if (!user && !isPublic) {
    if (path.startsWith("/api/")) {
      return withCookies(NextResponse.json({ error: "Not authenticated" }, { status: 401 }), response);
    }
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    url.searchParams.set("next", fullPath + request.nextUrl.search);
    return withCookies(NextResponse.redirect(url), response);
  }

  if (user && (path === "/login" || path === "/signup")) {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    url.search = "";
    return withCookies(NextResponse.redirect(url), response);
  }

  // Never trust a workspace header sent by the browser; only the URL sets it.
  const headers = new Headers(request.headers);
  headers.delete(WORKSPACE_HEADER);
  headers.delete(WORKSPACE_PATH_HEADER);

  if (ws) {
    // /w/<id>/tasks → serve /tasks for workspace <id>.
    const url = request.nextUrl.clone();
    url.pathname = ws.rest;
    headers.set(WORKSPACE_HEADER, ws.companyId);
    headers.set(WORKSPACE_PATH_HEADER, ws.rest + request.nextUrl.search);
    return withCookies(NextResponse.rewrite(url, { request: { headers } }), response);
  }

  if (user && isWorkspacePath(path)) {
    // A link without a workspace: keep it in the workspace of the tab it came from.
    const fromTab = refererWorkspace(request);
    if (fromTab && !path.startsWith("/api/")) {
      const url = request.nextUrl.clone();
      url.pathname = `/w/${fromTab}${path}`;
      return withCookies(NextResponse.redirect(url, 307), response);
    }
    if (fromTab) headers.set(WORKSPACE_HEADER, fromTab);
    // Pages with no workspace in the URL are redirected by the app layout to the default one.
    headers.set(WORKSPACE_PATH_HEADER, path + request.nextUrl.search);
    return withCookies(NextResponse.next({ request: { headers } }), response);
  }

  return response;
}

/** The workspace in the URL of the page that made this request (same site only). */
function refererWorkspace(request: NextRequest): string | null {
  const ref = request.headers.get("referer");
  if (!ref) return null;
  try {
    const u = new URL(ref);
    if (u.host !== request.nextUrl.host) return null;
    return parseWorkspacePath(u.pathname)?.companyId ?? null;
  } catch {
    return null;
  }
}

/** Carry refreshed Supabase session cookies over to a new response. */
function withCookies(target: NextResponse, source: NextResponse) {
  source.cookies.getAll().forEach((c) => target.cookies.set(c));
  return target;
}
