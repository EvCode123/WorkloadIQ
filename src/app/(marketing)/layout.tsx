import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { buttonClasses } from "@/components/ui/button";
import { getUser } from "@/lib/data/context";

export default async function MarketingLayout({ children }: { children: React.ReactNode }) {
  const user = await getUser();
  return (
    <div className="min-h-screen bg-bg">
      <header className="sticky top-0 z-30 border-b border-border/70 bg-bg/80 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5">
          <Link href="/" aria-label="WorkloadIQ home"><Logo /></Link>
          <nav className="flex items-center gap-1 sm:gap-2">
            <Link href="/#features" className="hidden rounded-lg px-3 py-2 text-sm text-muted hover:text-fg sm:block">Features</Link>
            <Link href="/#how" className="hidden rounded-lg px-3 py-2 text-sm text-muted hover:text-fg sm:block">How it works</Link>
            <Link href="/pricing" className="rounded-lg px-3 py-2 text-sm text-muted hover:text-fg">Pricing</Link>
            <ThemeToggle />
            {user ? (
              <Link href="/dashboard" className={buttonClasses("primary", "sm")}>Open dashboard</Link>
            ) : (
              <>
                <Link href="/login" className="hidden rounded-lg px-3 py-2 text-sm font-medium text-fg hover:bg-surface-2 sm:block">Sign in</Link>
                <Link href="/signup" className={buttonClasses("primary", "sm")}>Get started</Link>
              </>
            )}
          </nav>
        </div>
      </header>
      <main>{children}</main>
      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-5 py-8 text-sm text-muted sm:flex-row">
          <Logo className="opacity-80" />
          <p>© {new Date().getFullYear()} WorkloadIQ. Each workspace&apos;s data is private to that company.</p>
          <div className="flex gap-4">
            <Link href="/pricing" className="hover:text-fg">Pricing</Link>
            <Link href="/login" className="hover:text-fg">Sign in</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
