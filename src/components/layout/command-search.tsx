"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CornerDownLeft, FolderKanban, ListChecks, Loader2, Search, UserRound, Compass } from "lucide-react";
import { useAppRouter, useWs } from "@/components/workspace";
import type { NavSection } from "./nav";
import { cn } from "@/lib/utils";

interface Result {
  type: "task" | "person" | "project" | "page";
  id: string;
  title: string;
  subtitle: string | null;
  href: string;
}

const TYPE_ICON = { task: ListChecks, person: UserRound, project: FolderKanban, page: Compass } as const;
const TYPE_LABEL = { page: "Pages", person: "People", project: "Projects", task: "Tasks" } as const;

/** Ctrl/⌘+K quick search over pages, people, projects and tasks in the current workspace. */
export function CommandSearch({ sections }: { sections: NavSection[] }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [remote, setRemote] = useState<Result[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abort = useRef<AbortController | null>(null);
  const router = useAppRouter();
  const ws = useWs();

  const close = useCallback(() => {
    setOpen(false);
    setQ("");
    setRemote([]);
    setError(null);
    setCursor(0);
    abort.current?.abort();
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (open) requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  const pages: Result[] = useMemo(() => {
    const term = q.trim().toLowerCase();
    const all = sections.flatMap((s) => s.items).filter((i) => !i.locked);
    return all
      .filter((i) => !term || i.label.toLowerCase().includes(term))
      .slice(0, term ? 4 : 6)
      .map((i) => ({ type: "page", id: i.href, title: i.label, subtitle: null, href: i.href }));
  }, [q, sections]);

  const results = useMemo(() => [...pages, ...remote], [pages, remote]);

  function search(value: string) {
    setQ(value);
    setCursor(0);
    if (timer.current) clearTimeout(timer.current);
    abort.current?.abort();
    const term = value.trim();
    if (term.length < 2) {
      setRemote([]);
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    timer.current = setTimeout(async () => {
      const ctrl = new AbortController();
      abort.current = ctrl;
      try {
        const res = await fetch(ws(`/api/search?q=${encodeURIComponent(term)}`), { signal: ctrl.signal });
        const body = await res.json();
        if (!res.ok) throw new Error(body.error ?? "Search failed.");
        setRemote(body.results);
        setError(null);
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        setRemote([]);
        setError((e as Error).message || "Search failed.");
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, 180);
  }

  function go(r: Result) {
    close();
    router.push(r.href);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setCursor((c) => Math.min(c + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setCursor((c) => Math.max(c - 1, 0));
    } else if (e.key === "Enter" && results[cursor]) {
      e.preventDefault();
      go(results[cursor]);
    }
  }

  const trigger = (
    <button
      onClick={() => setOpen(true)}
      className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-surface px-2.5 text-sm text-muted hover:bg-surface-3 hover:text-fg sm:w-56"
      aria-label="Search (Ctrl+K)"
    >
      <Search className="h-4 w-4 shrink-0" />
      <span className="hidden flex-1 text-left sm:inline">Search…</span>
      <kbd className="hidden rounded border border-border bg-surface-2 px-1.5 text-[10px] font-medium sm:inline">Ctrl K</kbd>
    </button>
  );

  let lastType: Result["type"] | null = null;
  const term = q.trim();

  return (
    <>
      {trigger}
      {open &&
        createPortal(
          <div className="fixed inset-0 z-[60] flex items-start justify-center bg-black/40 px-4 pt-[12vh] backdrop-blur-sm" onMouseDown={close}>
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Search"
              className="w-full max-w-xl animate-scale-in overflow-hidden rounded-xl border border-border bg-surface shadow-pop"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-2 border-b border-border px-4">
                <Search className="h-4 w-4 text-muted" aria-hidden="true" />
                <input
                  ref={inputRef}
                  value={q}
                  onChange={(e) => search(e.target.value)}
                  onKeyDown={onKeyDown}
                  placeholder="Search tasks, people, projects or pages"
                  className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-subtle"
                  role="combobox"
                  aria-expanded="true"
                  aria-controls="cmd-results"
                  aria-activedescendant={results[cursor] ? `cmd-${cursor}` : undefined}
                />
                {loading && <Loader2 className="h-4 w-4 animate-spin text-muted" aria-label="Searching" />}
              </div>
              <ul id="cmd-results" role="listbox" className="max-h-[50vh] overflow-y-auto p-1.5 scrollbar-thin">
                {results.map((r, i) => {
                  const Icon = TYPE_ICON[r.type];
                  const heading = r.type !== lastType ? TYPE_LABEL[r.type] : null;
                  lastType = r.type;
                  return (
                    <li key={`${r.type}-${r.id}`} role="presentation">
                      {heading && <p className="px-2.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-subtle">{heading}</p>}
                      <button
                        id={`cmd-${i}`}
                        role="option"
                        aria-selected={i === cursor}
                        onMouseEnter={() => setCursor(i)}
                        onClick={() => go(r)}
                        className={cn("flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-sm", i === cursor && "bg-surface-3")}
                      >
                        <Icon className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium text-fg">{r.title}</span>
                          {r.subtitle && <span className="block truncate text-xs capitalize text-muted">{r.subtitle}</span>}
                        </span>
                        {i === cursor && <CornerDownLeft className="h-3.5 w-3.5 text-subtle" aria-hidden="true" />}
                      </button>
                    </li>
                  );
                })}
                {term.length >= 2 && !loading && !error && remote.length === 0 && (
                  <li className="px-3 py-6 text-center text-sm text-muted">No tasks, people or projects match &ldquo;{term}&rdquo;.</li>
                )}
                {error && <li className="px-3 py-6 text-center text-sm text-st-over-ink">{error}</li>}
              </ul>
              <div className="flex items-center gap-3 border-t border-border bg-surface-2 px-4 py-2 text-[11px] text-subtle">
                <span>↑↓ to move</span>
                <span>Enter to open</span>
                <span>Esc to close</span>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
