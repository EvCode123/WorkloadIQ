"use client";
import { ArrowRight, CalendarOff, CircleCheckBig, Compass, Crown, Eye, ListPlus, Search, Shuffle, UserPlus, type LucideIcon } from "lucide-react";
import { useTour } from "@/components/tour/tour-provider";
import { Card } from "@/components/ui/card";

const ICONS: Record<string, LucideIcon> = {
  "invite-co-owner": Crown,
  "view-as-employee": Eye,
  "create-task": ListPlus,
  "add-employee": UserPlus,
  "time-off": CalendarOff,
  "update-progress": CircleCheckBig,
  "who-has-room": Search,
  "smart-distribution": Shuffle,
};

export function HelpGuides({ guides }: { guides: { id: string; title: string; summary: string; steps: number }[] }) {
  const { start } = useTour();
  return (
    <div className="space-y-6">
      <Card className="flex flex-col gap-4 bg-gradient-to-br from-primary-soft to-transparent p-5 sm:flex-row sm:items-center">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary text-white">
          <Compass className="h-5 w-5" />
        </span>
        <div className="flex-1">
          <h2 className="font-semibold text-fg">Take the welcome tour</h2>
          <p className="mt-0.5 text-sm text-muted">A one-minute tour of where everything is.</p>
        </div>
        <button onClick={() => start("welcome")} className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-medium text-white hover:bg-primary-hover">
          Start tour <ArrowRight className="h-4 w-4" />
        </button>
      </Card>

      <section>
        <h2 className="mb-3 text-base font-semibold text-fg">How do I…</h2>
        <ul className="grid gap-3 sm:grid-cols-2">
          {guides.map((g) => {
            const Icon = ICONS[g.id] ?? CircleCheckBig;
            return (
              <li key={g.id}>
                <button
                  onClick={() => start(g.id)}
                  className="group flex h-full w-full items-start gap-3 rounded-2xl border border-border bg-surface p-4 text-left shadow-card transition-colors hover:border-primary/50 hover:bg-primary-soft/40"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
                    <Icon className="h-[18px] w-[18px]" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-fg">{g.title}</span>
                    <span className="mt-0.5 block text-sm text-muted">{g.summary}</span>
                    <span className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary">
                      Show me · {g.steps} steps <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <p className="mt-4 text-xs text-subtle">More guides are on the way.</p>
      </section>
    </div>
  );
}
