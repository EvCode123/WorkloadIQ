"use client";
import { useEffect, useRef, useState } from "react";
import { useWs } from "@/components/workspace";
import { ArrowUp, Sparkles, Square, Trash2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Markdown } from "@/components/ui/markdown";
import { cn } from "@/lib/utils";

type Msg = { role: "user" | "assistant"; content: string };

const SUGGESTIONS = [
  "Who is overloaded this week, and why?",
  "Who has capacity to take on a 10-hour task due Friday?",
  "Which projects are at risk of missing their deadline?",
  "How could we rebalance work to bring everyone under 90%?",
  "Are our estimates accurate? Where do tasks overrun most?",
  "Do we have enough people for the work scheduled next month?",
];

export function Chat({ companyName }: { companyName: string }) {
  const ws = useWs();
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [messages]);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    setError(null);
    setInput("");
    const next: Msg[] = [...messages, { role: "user", content: q }];
    setMessages([...next, { role: "assistant", content: "" }]);
    setBusy(true);
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      const res = await fetch(ws("/api/ai/chat"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: next.slice(-20) }),
        signal: ac.signal,
      });
      if (!res.ok || !res.body) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || "Something went wrong.");
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let acc = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        acc += dec.decode(value, { stream: true });
        setMessages([...next, { role: "assistant", content: acc }]);
      }
      if (!acc.trim()) setMessages([...next, { role: "assistant", content: "*No answer was returned. Please try again.*" }]);
    } catch (e) {
      if ((e as Error).name === "AbortError") {
        setMessages((m) => (m[m.length - 1]?.content ? m : m.slice(0, -1)));
      } else {
        setError((e as Error).message);
        setMessages(next.slice(0, -1));
        setInput(q);
      }
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  }

  return (
    <Card className="flex h-[calc(100vh-15rem)] min-h-[480px] flex-col overflow-hidden">
      <div className="flex-1 overflow-y-auto px-5 py-5 scrollbar-thin" aria-live="polite">
        {messages.length === 0 ? (
          <div className="mx-auto flex max-w-xl flex-col items-center py-8 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-[#6d5dfc] to-[#3b82f6] text-white shadow-sm">
              <Sparkles className="h-5 w-5" />
            </span>
            <h2 className="mt-4 font-semibold">Ask about {companyName}</h2>
            <p className="mt-1 text-sm text-muted">Answers use this workspace&apos;s live workload data and show the numbers behind them.</p>
            <div className="mt-6 grid w-full gap-2 sm:grid-cols-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  onClick={() => ask(s)}
                  className="rounded-xl border border-border bg-surface px-3.5 py-2.5 text-left text-sm text-fg transition-colors hover:border-border-strong hover:bg-surface-2"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {messages.map((m, i) => (
              <div key={i} className={cn("flex", m.role === "user" ? "justify-end" : "justify-start")}>
                {m.role === "user" ? (
                  <div className="max-w-[85%] rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-sm text-primary-fg">{m.content}</div>
                ) : (
                  <div className="flex max-w-full gap-3">
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
                      <Sparkles className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0 pt-0.5">
                      {m.content ? (
                        <Markdown text={m.content} />
                      ) : (
                        <span className="flex items-center gap-1.5 py-1.5 text-sm text-muted">
                          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />
                          Analysing your workspace…
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))}
            <div ref={endRef} />
          </div>
        )}
      </div>
      {error && <p className="border-t border-border bg-st-over-soft px-5 py-2 text-sm text-st-over-ink" role="alert">{error}</p>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(input);
        }}
        className="flex items-end gap-2 border-t border-border p-3"
      >
        {messages.length > 0 && !busy && (
          <Button type="button" variant="ghost" size="icon" aria-label="Clear conversation" onClick={() => setMessages([])}>
            <Trash2 className="h-4 w-4" />
          </Button>
        )}
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              ask(input);
            }
          }}
          rows={1}
          maxLength={4000}
          placeholder="Ask about workload, capacity, deadlines…"
          aria-label="Your question"
          className="max-h-40 min-h-[40px] flex-1 resize-none rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm text-fg placeholder:text-subtle focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
        />
        {busy ? (
          <Button type="button" variant="secondary" size="icon" aria-label="Stop" onClick={() => abortRef.current?.abort()}>
            <Square className="h-4 w-4" />
          </Button>
        ) : (
          <Button type="submit" size="icon" aria-label="Send" disabled={!input.trim()}>
            <ArrowUp className="h-4 w-4" />
          </Button>
        )}
      </form>
    </Card>
  );
}
