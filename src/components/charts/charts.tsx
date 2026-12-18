"use client";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ReactNode } from "react";
import type { WorkloadStatus } from "@/lib/workload/engine";
import { STATUS_META } from "@/components/workload/workload-badge";
import { CHART_SERIES, cn } from "@/lib/utils";

const STATUS_COLOR: Record<WorkloadStatus, string> = {
  low: "var(--status-low)",
  healthy: "var(--status-healthy)",
  high: "var(--status-high)",
  overloaded: "var(--status-over)",
};

const axisProps = {
  tick: { fill: "var(--muted)", fontSize: 12 },
  axisLine: false,
  tickLine: false,
} as const;

function TooltipBox({ title, rows }: { title: ReactNode; rows: { label: string; value: ReactNode; color?: string }[] }) {
  return (
    <div className="min-w-[180px] rounded-xl border border-border bg-surface px-3 py-2.5 text-xs shadow-pop">
      <p className="mb-1.5 font-semibold text-fg">{title}</p>
      <div className="space-y-1">
        {rows.map((r) => (
          <div key={r.label} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-muted">
              {r.color && <span className="h-2 w-2 rounded-full" style={{ background: r.color }} />}
              {r.label}
            </span>
            <span className="font-medium text-fg tabular">{r.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Workload distribution: one horizontal bar per employee, colored by status.
// ---------------------------------------------------------------------------
/** Legend labels use text ink, never the series colour (identity is carried by the marker). */
function legendText(value: string) {
  return <span style={{ color: "var(--muted)" }}>{value}</span>;
}

export interface DistributionDatum {
  name: string;
  pct: number;
  status: WorkloadStatus;
  demand: number;
  capacity: number;
  activeTasks: number;
}

export function WorkloadDistributionChart({ data, overloadAt }: { data: DistributionDatum[]; overloadAt: number }) {
  const height = Math.max(160, data.length * 34 + 40);
  const max = Math.max(overloadAt * 1.3, ...data.map((d) => Math.min(d.pct, 300)));
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer>
        <BarChart data={data.map((d) => ({ ...d, shown: Math.min(d.pct, 300) }))} layout="vertical" margin={{ top: 4, right: 40, bottom: 4, left: 0 }} barCategoryGap={8}>
          <CartesianGrid horizontal={false} stroke="var(--grid)" />
          <XAxis type="number" domain={[0, Math.ceil(max / 25) * 25]} tickFormatter={(v) => `${v}%`} {...axisProps} />
          <YAxis type="category" dataKey="name" width={124} {...axisProps} tick={{ fill: "var(--fg)", fontSize: 12.5 }} />
          <ReferenceLine x={overloadAt} stroke="var(--status-over)" strokeDasharray="4 4" strokeOpacity={0.7} label={{ value: "Capacity", position: "top", fill: "var(--muted)", fontSize: 11 }} />
          <Tooltip
            cursor={{ fill: "var(--surface-3)", opacity: 0.6 }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const d = payload[0].payload as DistributionDatum;
              return (
                <TooltipBox
                  title={d.name}
                  rows={[
                    { label: "Workload", value: `${d.pct}% · ${STATUS_META[d.status].label}`, color: STATUS_COLOR[d.status] },
                    { label: "Scheduled (7 days)", value: `${d.demand}h` },
                    { label: "Available hours", value: `${d.capacity}h` },
                    { label: "Active tasks", value: d.activeTasks },
                  ]}
                />
              );
            }}
          />
          <Bar dataKey="shown" radius={[0, 4, 4, 0]} maxBarSize={18} isAnimationActive animationDuration={700}>
            {data.map((d) => (
              <Cell key={d.name} fill={STATUS_COLOR[d.status]} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Horizontal bars for any named percentage (departments, projects).
// ---------------------------------------------------------------------------
export function PercentBars({
  data,
  overloadAt,
}: {
  data: { name: string; pct: number; status: WorkloadStatus; detail: string }[];
  overloadAt: number;
}) {
  const height = Math.max(140, data.length * 40 + 36);
  const max = Math.max(overloadAt * 1.25, ...data.map((d) => Math.min(d.pct, 300)));
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer>
        <BarChart data={data.map((d) => ({ ...d, shown: Math.min(d.pct, 300) }))} layout="vertical" margin={{ top: 4, right: 32, bottom: 4, left: 0 }} barCategoryGap={10}>
          <CartesianGrid horizontal={false} stroke="var(--grid)" />
          <XAxis type="number" domain={[0, Math.ceil(max / 25) * 25]} tickFormatter={(v) => `${v}%`} {...axisProps} />
          <YAxis type="category" dataKey="name" width={130} {...axisProps} tick={{ fill: "var(--fg)", fontSize: 12.5 }} />
          <ReferenceLine x={overloadAt} stroke="var(--status-over)" strokeDasharray="4 4" strokeOpacity={0.7} />
          <Tooltip
            cursor={{ fill: "var(--surface-3)", opacity: 0.6 }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const d = payload[0].payload as { name: string; pct: number; status: WorkloadStatus; detail: string };
              return (
                <TooltipBox
                  title={d.name}
                  rows={[
                    { label: "Workload", value: `${d.pct}% · ${STATUS_META[d.status].label}`, color: STATUS_COLOR[d.status] },
                    { label: "Detail", value: d.detail },
                  ]}
                />
              );
            }}
          />
          <Bar dataKey="shown" radius={[0, 4, 4, 0]} maxBarSize={20}>
            {data.map((d) => (
              <Cell key={d.name} fill={STATUS_COLOR[d.status]} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Line chart over dates (workload trend). Series colors follow the entity's
// fixed slot, so filters never repaint survivors.
// ---------------------------------------------------------------------------
export interface Series {
  key: string;
  label: string;
  colorIndex: number;
}

export function TrendChart({
  data,
  series,
  unit = "%",
  referenceY,
  height = 280,
  xKey = "label",
}: {
  data: Record<string, string | number | null>[];
  series: Series[];
  unit?: string;
  referenceY?: { value: number; label: string };
  height?: number;
  xKey?: string;
}) {
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 10, right: 16, bottom: 0, left: -8 }}>
          <CartesianGrid vertical={false} stroke="var(--grid)" />
          <XAxis dataKey={xKey} {...axisProps} minTickGap={24} />
          <YAxis {...axisProps} tickFormatter={(v) => `${v}${unit}`} width={52} />
          {referenceY && (
            <ReferenceLine y={referenceY.value} stroke="var(--status-over)" strokeDasharray="4 4" strokeOpacity={0.6} label={{ value: referenceY.label, position: "insideTopRight", fill: "var(--muted)", fontSize: 11 }} />
          )}
          <Tooltip
            cursor={{ stroke: "var(--border-strong)", strokeWidth: 1 }}
            content={({ active, payload, label }) => {
              if (!active || !payload?.length) return null;
              return (
                <TooltipBox
                  title={label}
                  rows={payload.map((p) => ({
                    label: series.find((s) => s.key === p.dataKey)?.label ?? String(p.dataKey),
                    value: p.value === null || p.value === undefined ? "—" : `${p.value}${unit}`,
                    color: p.color,
                  }))}
                />
              );
            }}
          />
          {series.length > 1 && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, paddingTop: 8 }} formatter={legendText} />}
          {series.map((s) => (
            <Line
              key={s.key}
              type="monotone"
              dataKey={s.key}
              name={s.label}
              stroke={CHART_SERIES[s.colorIndex % CHART_SERIES.length]}
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--surface)" }}
              connectNulls
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Grouped vertical bars (e.g. estimated vs actual hours; created vs completed).
// ---------------------------------------------------------------------------
export function GroupedBars({
  data,
  series,
  unit = "",
  height = 280,
  xKey = "label",
}: {
  data: Record<string, string | number>[];
  series: Series[];
  unit?: string;
  height?: number;
  xKey?: string;
}) {
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 10, right: 8, bottom: 0, left: -8 }} barGap={2} barCategoryGap="22%">
          <CartesianGrid vertical={false} stroke="var(--grid)" />
          <XAxis dataKey={xKey} {...axisProps} interval={0} tick={{ fill: "var(--muted)", fontSize: 11.5 }} tickFormatter={(v: string) => (v.length > 16 ? v.slice(0, 15) + "…" : v)} />
          <YAxis {...axisProps} tickFormatter={(v) => `${v}${unit}`} width={48} allowDecimals={false} />
          <Tooltip
            cursor={{ fill: "var(--surface-3)", opacity: 0.6 }}
            content={({ active, payload, label }) => {
              if (!active || !payload?.length) return null;
              return (
                <TooltipBox
                  title={label}
                  rows={payload.map((p) => ({
                    label: series.find((s) => s.key === p.dataKey)?.label ?? String(p.dataKey),
                    value: `${p.value}${unit}`,
                    color: p.color,
                  }))}
                />
              );
            }}
          />
          {series.length > 1 && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, paddingTop: 8 }} formatter={legendText} />}
          {series.map((s) => (
            <Bar key={s.key} dataKey={s.key} name={s.label} fill={CHART_SERIES[s.colorIndex % CHART_SERIES.length]} radius={[4, 4, 0, 0]} maxBarSize={28} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Capacity forecast: scheduled hours (bars) vs available hours (line), same axis.
// ---------------------------------------------------------------------------
export function ForecastChart({ data, height = 260 }: { data: { label: string; demand: number; capacity: number }[]; height?: number }) {
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer>
        <ComposedChart data={data} margin={{ top: 10, right: 8, bottom: 0, left: -8 }}>
          <CartesianGrid vertical={false} stroke="var(--grid)" />
          <XAxis dataKey="label" {...axisProps} />
          <YAxis {...axisProps} tickFormatter={(v) => `${v}h`} width={48} />
          <Tooltip
            cursor={{ fill: "var(--surface-3)", opacity: 0.6 }}
            content={({ active, payload, label }) => {
              if (!active || !payload?.length) return null;
              const d = payload[0].payload as { demand: number; capacity: number };
              const pct = d.capacity > 0 ? Math.round((d.demand / d.capacity) * 100) : null;
              return (
                <TooltipBox
                  title={String(label)}
                  rows={[
                    { label: "Scheduled work", value: `${d.demand}h`, color: CHART_SERIES[0] },
                    { label: "Available hours", value: `${d.capacity}h`, color: "var(--fg)" },
                    { label: "Workload", value: pct === null ? "No capacity" : `${pct}%` },
                  ]}
                />
              );
            }}
          />
          <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, paddingTop: 8 }} formatter={legendText} />
          <Bar dataKey="demand" name="Scheduled work" fill={CHART_SERIES[0]} radius={[4, 4, 0, 0]} maxBarSize={36} />
          <Line dataKey="capacity" name="Available hours" stroke="var(--fg)" strokeWidth={2} strokeDasharray="6 4" dot={{ r: 4, fill: "var(--surface)", stroke: "var(--fg)", strokeWidth: 2, strokeDasharray: "0" }} type="linear" animationDuration={600} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Segmented bar (task status breakdown) — plain HTML, labeled.
// ---------------------------------------------------------------------------
export function SegmentBar({ segments, className }: { segments: { label: string; value: number; color: string }[]; className?: string }) {
  const total = segments.reduce((s, x) => s + x.value, 0);
  return (
    <div className={cn("space-y-3", className)}>
      <div className="flex h-2.5 gap-[2px] overflow-hidden rounded-full bg-surface-3">
        {total > 0 &&
          segments
            .filter((s) => s.value > 0)
            .map((s) => <div key={s.label} title={`${s.label}: ${s.value}`} style={{ width: `${(s.value / total) * 100}%`, background: s.color }} className="h-full first:rounded-l-full last:rounded-r-full" />)}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
        {segments.map((s) => (
          <span key={s.label} className="inline-flex items-center gap-1.5 text-muted">
            <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
            {s.label} <span className="font-semibold text-fg tabular">{s.value}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
