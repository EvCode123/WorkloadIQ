import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { getAppContext, hasFeature, isManagerRole } from "@/lib/data/context";
import { loadCompanyData } from "@/lib/data/company-data";
import { createClient } from "@/lib/supabase/server";
import { addDays } from "@/lib/workload/dates";
import { buildAiContext, SYSTEM_PROMPT } from "@/lib/ai/context";
import { env, features } from "@/lib/env";

export const runtime = "nodejs";
export const maxDuration = 120;

const bodySchema = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().trim().min(1).max(4000) }))
    .min(1)
    .max(30)
    .refine((m) => m[m.length - 1].role === "user", "The last message must be from the user."),
});

// Server-side refusal fallbacks are supported on these models.
const FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-opus-5", "claude-fable-5-2", "claude-fable-5-1", "claude-sonnet-5-5"]);

// Simple per-user limiter (per server instance) to protect the API budget.
const hits = new Map<string, number[]>();
function rateLimited(userId: string, max = 20, windowMs = 60 * 60 * 1000) {
  const now = Date.now();
  const list = (hits.get(userId) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= max) return true;
  list.push(now);
  hits.set(userId, list);
  return false;
}

function json(status: number, error: string, code?: string) {
  return Response.json({ error, code }, { status });
}

export async function POST(req: Request) {
  const ctx = await getAppContext();
  if (!ctx) return json(401, "Please sign in again.");
  if (!isManagerRole(ctx.role)) return json(403, "WorkloadIQ Intelligence is available to managers and administrators.");
  if (!hasFeature(ctx, "ai_assistant")) return json(402, "WorkloadIQ Intelligence is available on the Growth plan and above.", "upgrade");
  if (!features.ai()) return json(503, "The AI assistant isn't configured on this server yet.", "not_configured");
  if (rateLimited(ctx.user.id)) return json(429, "You've reached the hourly question limit. Please try again later.");

  let parsed;
  try {
    parsed = bodySchema.safeParse(await req.json());
  } catch {
    return json(400, "Invalid request.");
  }
  if (!parsed.success) return json(400, parsed.error.issues[0].message);

  // Data is loaded through the user's own RLS-scoped session: the model can only
  // see what this manager is allowed to see in the active company.
  const data = await loadCompanyData(ctx);
  const supabase = await createClient();
  const { data: snaps } = await supabase
    .from("workload_snapshots")
    .select("employee_id, snapshot_date, workload_pct")
    .eq("company_id", ctx.company.id)
    .gte("snapshot_date", addDays(data.today, -21))
    .limit(10000);
  const workspace = buildAiContext(
    ctx,
    data,
    (snaps ?? []).map((s) => ({ employeeId: s.employee_id, snapshotDate: s.snapshot_date, workloadPct: Number(s.workload_pct) })),
  );

  const history = parsed.data.messages;
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    {
      role: "user",
      content: [
        {
          type: "text",
          text: `<workspace_data generated_at="${new Date().toISOString()}">\n${JSON.stringify(workspace)}\n</workspace_data>\n\n${history[0].role === "user" ? history[0].content : ""}`,
        },
      ],
    },
    ...history.slice(history[0].role === "user" ? 1 : 0).map((m) => ({ role: m.role, content: m.content })),
  ];

  const client = new Anthropic({ apiKey: env.anthropicKey });
  const model = env.aiModel;
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (s: string) => controller.enqueue(encoder.encode(s));
      try {
        const s = client.beta.messages.stream(
          {
            model,
            max_tokens: 16000,
            system: SYSTEM_PROMPT,
            messages,
            output_config: { effort: "medium" },
            cache_control: { type: "ephemeral" },
            ...(FALLBACK_MODELS.has(model) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
          },
          { signal: req.signal },
        );
        s.on("text", (delta) => send(delta));
        const final = await s.finalMessage();
        if (final.stop_reason === "refusal") {
          send("\n\n*I can't help with that request. Try asking about workload, capacity, deadlines or how work is distributed.*");
        } else if (final.stop_reason === "max_tokens") {
          send("\n\n*(Answer truncated — try a narrower question.)*");
        }
      } catch (err) {
        if (req.signal.aborted) return controller.close();
        let msg = "The AI service is unavailable right now. Please try again.";
        if (err instanceof Anthropic.AuthenticationError) msg = "The AI service rejected the server's API key. An administrator needs to check `ANTHROPIC_API_KEY`.";
        else if (err instanceof Anthropic.RateLimitError) msg = "The AI service is busy. Please try again in a minute.";
        else if (err instanceof Anthropic.APIError && err.status === 400) msg = "The AI service couldn't process this question. Check the `AI_MODEL` setting or try a shorter conversation.";
        console.error("AI chat error:", err instanceof Error ? err.message : err);
        send(`\n\n*${msg}*`);
      }
      controller.close();
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}
