"use client";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MousePointerClick, X } from "lucide-react";
import { useAppPathname, useAppRouter } from "@/components/workspace";
import { markTourSeen } from "@/lib/actions/tour";
import { cn } from "@/lib/utils";
import { GUIDES, welcomeTour, type Role, type TourStep } from "./guides";

interface Running {
  id: string; // "welcome" or a guide id
  title: string;
  steps: TourStep[];
  index: number;
}

const TourContext = createContext<{ start: (id: string) => void } | null>(null);

export function useTour() {
  const ctx = useContext(TourContext);
  if (!ctx) throw new Error("useTour must be used inside TourProvider");
  return ctx;
}

/** Find the first visible element for a selector. */
function findVisible(selector: string): HTMLElement | null {
  let list: NodeListOf<HTMLElement>;
  try {
    list = document.querySelectorAll<HTMLElement>(selector);
  } catch {
    return null;
  }
  for (const el of list) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden") return el;
  }
  return null;
}

export function TourProvider({ role, autoStart, children }: { role: Role; autoStart: boolean; children: React.ReactNode }) {
  const [run, setRun] = useState<Running | null>(null);
  const started = useRef(false);

  const start = useCallback(
    (id: string) => {
      if (id === "welcome") {
        setRun({ id, title: "Welcome tour", steps: welcomeTour(role), index: 0 });
        return;
      }
      const g = GUIDES.find((x) => x.id === id && x.roles.includes(role));
      if (g) setRun({ id, title: g.title, steps: g.steps, index: 0 });
    },
    [role],
  );

  useEffect(() => {
    if (!autoStart || started.current) return;
    // Let the page render first so the first highlighted items exist.
    const timer = setTimeout(() => {
      started.current = true;
      start("welcome");
    }, 600);
    return () => clearTimeout(timer);
  }, [autoStart, start]);

  const finish = useCallback(() => {
    if (run?.id === "welcome") void markTourSeen();
    setRun(null);
  }, [run?.id]);

  const value = useMemo(() => ({ start }), [start]);
  return (
    <TourContext.Provider value={value}>
      {children}
      {run && (
        <TourOverlay
          key={`${run.id}-${run.index}`}
          run={run}
          onNext={() => setRun((r) => (r && r.index < r.steps.length - 1 ? { ...r, index: r.index + 1 } : r))}
          onBack={() => setRun((r) => (r && r.index > 0 ? { ...r, index: r.index - 1 } : r))}
          onClose={finish}
        />
      )}
    </TourContext.Provider>
  );
}

function TourOverlay({ run, onNext: next, onBack, onClose }: { run: Running; onNext: () => void; onBack: () => void; onClose: () => void }) {
  // Move on at most once per step (clicks and page changes can fire more than once).
  const moved = useRef(false);
  const nextRef = useRef(next);
  useEffect(() => {
    nextRef.current = next;
  });
  const onNext = useCallback(() => {
    if (moved.current) return;
    moved.current = true;
    nextRef.current();
  }, []);
  const step = run.steps[run.index];
  const last = run.index === run.steps.length - 1;
  const pathname = useAppPathname();
  const router = useAppRouter();
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [gaveUp, setGaveUp] = useState(!step.target);
  const [vw, setVw] = useState(() => (typeof window === "undefined" ? 1280 : window.innerWidth));
  const [vh, setVh] = useState(() => (typeof window === "undefined" ? 800 : window.innerHeight));
  const scrolled = useRef(false);
  const navigated = useRef(false);

  // Open the step's page if we're not on it yet.
  useEffect(() => {
    if (step.path && pathname !== step.path && !navigated.current) {
      navigated.current = true;
      router.push(step.path);
    }
  }, [step.path, pathname, router]);

  // Track the target element (pages and dialogs render asynchronously).
  useEffect(() => {
    if (!step.target) return;
    const began = Date.now();
    const tick = () => {
      const found = findVisible(step.target!);
      setEl((prev) => (prev === found ? prev : found));
      if (found) {
        setRect(found.getBoundingClientRect());
        if (!scrolled.current) {
          scrolled.current = true;
          const r = found.getBoundingClientRect();
          if (r.top < 70 || r.bottom > window.innerHeight - 20) found.scrollIntoView({ block: "center", behavior: "smooth" });
        }
      } else if (Date.now() - began > 3000) {
        setGaveUp(true);
      }
      setVw(window.innerWidth);
      setVh(window.innerHeight);
    };
    tick();
    const id = setInterval(tick, 200);
    window.addEventListener("scroll", tick, true);
    window.addEventListener("resize", tick);
    return () => {
      clearInterval(id);
      window.removeEventListener("scroll", tick, true);
      window.removeEventListener("resize", tick);
    };
  }, [step.target]);

  // "click" steps move on when the highlighted element is clicked.
  useEffect(() => {
    if (step.advance !== "click" || !el) return;
    const handler = () => setTimeout(onNext, 350);
    el.addEventListener("click", handler);
    return () => el.removeEventListener("click", handler);
  }, [el, step.advance, onNext]);

  // Path steps move on when the person reaches the right page.
  const advance = step.advance;
  useEffect(() => {
    if (advance && typeof advance === "object" && advance.path.test(pathname)) onNext();
  }, [advance, pathname, onNext]);

  // Inside an open dialog: outline the element (dialogs sit above everything else).
  const dialog = el?.closest("dialog[open]") as HTMLDialogElement | null;
  useLayoutEffect(() => {
    if (!el || !dialog) return;
    el.classList.add("tour-target");
    return () => el.classList.remove("tour-target");
  }, [el, dialog]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) onClose();
    };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  const waitingForClick = step.advance === "click" && el && !gaveUp;
  const pathAdvance = typeof step.advance === "object" ? step.advance : null;
  const showTarget = Boolean(el && rect);
  // While the target is loading, wait briefly before falling back to a centered card.
  if (step.target && !showTarget && !gaveUp) return null;

  const card = (
    <div
      role="dialog"
      aria-modal="false"
      aria-labelledby="tour-title"
      className={cn(
        "pointer-events-auto w-[min(340px,calc(100vw-24px))] rounded-2xl border border-border bg-surface p-4 text-fg shadow-pop",
        !dialog && "animate-scale-in",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-wide text-subtle">
            {run.title} · {run.index + 1} of {run.steps.length}
          </p>
          <h2 id="tour-title" className="mt-1 text-[15px] font-semibold">{step.title}</h2>
        </div>
        <button onClick={onClose} className="-mr-1 -mt-1 rounded-lg p-1 text-subtle hover:bg-surface-3 hover:text-fg" aria-label="Close tour">
          <X className="h-4 w-4" />
        </button>
      </div>
      <p className="mt-1.5 text-sm leading-relaxed text-muted">{step.body}</p>
      {(waitingForClick || pathAdvance) && (
        <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-primary">
          <MousePointerClick className="h-3.5 w-3.5" /> {pathAdvance ? pathAdvance.hint : "Click the highlighted button to continue"}
        </p>
      )}
      <div className="mt-4 flex items-center justify-between gap-2">
        <div className="flex gap-1" aria-hidden="true">
          {run.steps.length <= 20 &&
            run.steps.map((_, i) => <span key={i} className={cn("h-1.5 rounded-full", i === run.index ? "w-4 bg-primary" : "w-1.5 bg-border-strong")} />)}
        </div>
        <div className="flex shrink-0 gap-2">
          {run.index > 0 && (
            <button onClick={onBack} className="h-8 rounded-lg px-3 text-sm font-medium text-muted hover:bg-surface-3 hover:text-fg">Back</button>
          )}
          {!waitingForClick && !pathAdvance && (
            <button onClick={last ? onClose : onNext} className="h-8 rounded-lg bg-primary px-3.5 text-sm font-medium text-white hover:bg-primary-hover">
              {last ? "Finish" : "Next"}
            </button>
          )}
          {(waitingForClick || pathAdvance) && (
            <button onClick={onNext} className="h-8 rounded-lg px-3 text-sm font-medium text-muted hover:bg-surface-3 hover:text-fg">Skip step</button>
          )}
        </div>
      </div>
    </div>
  );

  // In a dialog: beside it when the screen has room, otherwise inside it (bottom-left).
  if (dialog) {
    return createPortal(<DialogCard dialog={dialog}>{card}</DialogCard>, dialog);
  }

  const pad = 6;
  const spot = showTarget && rect ? { top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 } : null;
  let pos: React.CSSProperties;
  if (!spot || vw < 640) {
    pos = spot ? { left: 12, right: 12, bottom: 12, margin: "0 auto", width: "fit-content" } : { left: "50%", top: "50%", transform: "translate(-50%, -50%)" };
  } else {
    const cw = 340;
    const ch = 210;
    if (spot.left + spot.width + cw + 16 < vw && spot.width < 300) {
      pos = { left: spot.left + spot.width + 12, top: Math.min(Math.max(12, spot.top - 8), vh - ch - 12) };
    } else if (spot.top + spot.height + ch + 16 < vh) {
      pos = { top: spot.top + spot.height + 12, left: Math.min(Math.max(12, spot.left), vw - cw - 12) };
    } else {
      pos = { top: Math.max(12, spot.top - ch - 12), left: Math.min(Math.max(12, spot.left), vw - cw - 12) };
    }
  }

  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-[95]" aria-live="polite">
      {spot ? (
        <div
          className="absolute rounded-xl transition-all duration-200"
          style={{ ...spot, outline: "2px solid var(--primary)", outlineOffset: 0, boxShadow: "0 0 0 9999px rgb(10 14 30 / 0.55)" }}
        />
      ) : (
        <div className="absolute inset-0 bg-navy/55" />
      )}
      <div className="absolute" style={pos}>{card}</div>
    </div>,
    document.body,
  );
}

const CARD_W = 340;
const GAP = 12;

/**
 * Places the tour card next to an open dialog so it doesn't cover the dialog's
 * contents. It is a popover inside the dialog: that puts it in the top layer
 * (above the dialog and not clipped by it) while staying clickable.
 */
function DialogCard({ dialog, children }: { dialog: HTMLDialogElement; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const place = () => {
      const r = dialog.getBoundingClientRect();
      const vw = window.innerWidth;
      const top = Math.max(GAP, Math.min(r.top, window.innerHeight - 320));
      if (r.left >= CARD_W + GAP * 2) setPos({ left: r.left - CARD_W - GAP, top });
      else if (vw - r.right >= CARD_W + GAP * 2) setPos({ left: r.right + GAP, top });
      else setPos(null);
    };
    place();
    window.addEventListener("resize", place);
    // The dialog animates in; measure again once it has settled.
    const t = setTimeout(place, 250);
    return () => {
      window.removeEventListener("resize", place);
      clearTimeout(t);
    };
  }, [dialog]);

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || !pos || typeof node.showPopover !== "function") return;
    if (!node.matches(":popover-open")) node.showPopover();
    return () => {
      if (node.matches(":popover-open")) node.hidePopover();
    };
  }, [pos]);

  if (!pos) return <div className="pointer-events-none absolute bottom-16 left-3 z-[60]">{children}</div>;
  return (
    <div
      ref={ref}
      popover="manual"
      className="pointer-events-none m-0 overflow-visible border-0 bg-transparent p-0"
      style={{ position: "fixed", inset: "auto", left: pos.left, top: pos.top }}
    >
      {children}
    </div>
  );
}
