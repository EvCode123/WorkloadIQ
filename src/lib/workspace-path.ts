/**
 * Each browser tab carries its workspace in the URL: /w/<companyId>/tasks.
 * The proxy rewrites that to the real route (/tasks) and passes the workspace
 * to the server in a request header, so two tabs on two workspaces never
 * affect each other. Safe to import from server and client code.
 */
export const APP_ROOTS = [
  "dashboard",
  "my-work",
  "employees",
  "tasks",
  "projects",
  "workload",
  "capacity",
  "distribution",
  "bottlenecks",
  "intelligence",
  "reports",
  "notifications",
  "settings",
  "billing",
  "help",
] as const;

/** API routes that act on the active workspace. */
export const WORKSPACE_APIS = ["/api/ai/", "/api/reports/", "/api/search"] as const;

export const WORKSPACE_HEADER = "x-wiq-company";
export const WORKSPACE_PATH_HEADER = "x-wiq-path";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const workspaceBase = (companyId: string) => `/w/${companyId}`;

function pathOnly(href: string) {
  const i = href.search(/[?#]/);
  return i === -1 ? href : href.slice(0, i);
}

/** True for app pages and workspace APIs, given a path like "/tasks/123?x=1". */
export function isWorkspacePath(href: string): boolean {
  if (!href.startsWith("/") || href.startsWith("//")) return false;
  const p = pathOnly(href);
  if (WORKSPACE_APIS.some((a) => p === a.replace(/\/$/, "") || p.startsWith(a))) return true;
  const first = p.split("/")[1] ?? "";
  return (APP_ROOTS as readonly string[]).includes(first);
}

/** "/tasks/1" → "/w/<id>/tasks/1". Leaves other links (and already-prefixed ones) alone. */
export function withWorkspace(base: string | null | undefined, href: string): string {
  if (!base || !isWorkspacePath(href)) return href;
  return base + href;
}

/** "/w/<id>/tasks/1" → { companyId, rest: "/tasks/1" }. */
export function parseWorkspacePath(path: string): { companyId: string; rest: string } | null {
  const m = /^\/w\/([^/]+)(\/.*)?$/.exec(path);
  if (!m || !UUID.test(m[1])) return null;
  return { companyId: m[1].toLowerCase(), rest: m[2] && m[2] !== "/" ? m[2] : "/dashboard" };
}

/** The app-relative path for the current URL: "/w/<id>/tasks" → "/tasks". */
export function stripWorkspace(path: string): string {
  return parseWorkspacePath(path)?.rest ?? path;
}
