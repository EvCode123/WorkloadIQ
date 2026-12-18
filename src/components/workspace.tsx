"use client";
import { createContext, forwardRef, useContext, useMemo, type ComponentProps } from "react";
import NextLink from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { stripWorkspace, withWorkspace } from "@/lib/workspace-path";

const WorkspaceContext = createContext<string | null>(null);

export function WorkspaceProvider({ base, children }: { base: string; children: React.ReactNode }) {
  return <WorkspaceContext.Provider value={base}>{children}</WorkspaceContext.Provider>;
}

/** Returns a function that turns "/tasks" into this tab's "/w/<id>/tasks". */
export function useWs() {
  const base = useContext(WorkspaceContext);
  return useMemo(() => (href: string) => withWorkspace(base, href), [base]);
}

/** next/navigation's router, with push/replace kept inside this tab's workspace. */
export function useAppRouter() {
  const router = useRouter();
  const ws = useWs();
  return useMemo(
    () => ({
      ...router,
      push: (href: string, opts?: Parameters<typeof router.push>[1]) => router.push(ws(href), opts),
      replace: (href: string, opts?: Parameters<typeof router.replace>[1]) => router.replace(ws(href), opts),
      prefetch: (href: string) => router.prefetch(ws(href)),
    }),
    [router, ws],
  );
}

/** The current path without the workspace prefix ("/tasks/1"). */
export function useAppPathname() {
  return stripWorkspace(usePathname());
}

/** Drop-in replacement for next/link that keeps app links in this tab's workspace. */
export const Link = forwardRef<HTMLAnchorElement, ComponentProps<typeof NextLink>>(function Link({ href, ...props }, ref) {
  const ws = useWs();
  return <NextLink ref={ref} href={typeof href === "string" ? ws(href) : href} {...props} />;
});
export default Link;
