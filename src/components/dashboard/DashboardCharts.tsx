"use client";

import React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  Cell,
} from "recharts";
import type { ProjectMetrics } from "@/lib/services/metrics";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";

export function CityCoverageChart({ metrics }: { metrics: ProjectMetrics }) {
  const data = metrics.cityBreakdown.map((c) => ({
    name: c.city,
    discovered: c.discovered,
    target: c.target,
    verified: c.verified,
    conflicts: c.conflicting,
  }));

  return (
    <Card className="h-full">
      <CardHeader
        title="Geographic Coverage vs. Target"
        subtitle="Priority-ordered target markets (discovered candidate records vs. planned quota)"
      />
      <CardContent className="h-[290px] pt-4">
        {data.length === 0 ? (
          <div className="flex h-full items-center justify-center text-xs text-slate-500">
            No target locations configured for this project.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 12, left: -16, bottom: 8 }}>
              <CartesianGrid
                stroke="rgba(148,163,184,0.09)"
                strokeDasharray="3 3"
                vertical={false}
              />
              <XAxis
                dataKey="name"
                tick={{ fill: "#94a3b8", fontSize: 11 }}
                axisLine={{ stroke: "rgba(148,163,184,0.18)" }}
                tickLine={false}
              />
              <YAxis
                tick={{ fill: "#64748b", fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                cursor={{ fill: "rgba(59,130,246,0.08)" }}
                contentStyle={{
                  backgroundColor: "#0b1222",
                  border: "1px solid rgba(148,163,184,0.22)",
                  borderRadius: "8px",
                  fontSize: "12px",
                  color: "#f1f5f9",
                }}
                labelStyle={{ color: "#e2e8f0", fontWeight: 600, marginBottom: 4 }}
              />
              <Bar
                dataKey="target"
                name="Target Quota"
                fill="rgba(51,65,85,0.65)"
                radius={[4, 4, 0, 0]}
                maxBarSize={22}
              />
              <Bar
                dataKey="discovered"
                name="Discovered (Demo)"
                fill="#3b82f6"
                radius={[4, 4, 0, 0]}
                maxBarSize={22}
              />
              <Bar
                dataKey="verified"
                name="Verified"
                fill="#22d3ee"
                radius={[4, 4, 0, 0]}
                maxBarSize={22}
              />
            </BarChart>
          </ResponsiveContainer>
        )}
      </CardContent>
    </Card>
  );
}

export function FieldStatusChart({ metrics }: { metrics: ProjectMetrics }) {
  const rows = [
    { name: "Verified", count: metrics.fieldStatusCounts.Verified, color: "#10b981" },
    { name: "Needs Review", count: metrics.fieldStatusCounts["Needs Review"], color: "#f59e0b" },
    {
      name: "Conflicting",
      count: metrics.fieldStatusCounts["Conflicting Evidence"],
      color: "#f43f5e",
    },
    { name: "Not Found", count: metrics.fieldStatusCounts["Not Found"], color: "#64748b" },
  ];

  const total = Math.max(1, metrics.totalFieldsEvaluated);

  return (
    <Card className="h-full">
      <CardHeader
        title="Field Verification Distribution"
        subtitle={`${metrics.totalFieldsEvaluated} evaluated field instances across active records`}
      />
      <CardContent className="space-y-5">
        <div className="h-[145px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={rows}
              layout="vertical"
              margin={{ top: 0, right: 16, left: 10, bottom: 0 }}
            >
              <XAxis type="number" hide />
              <YAxis
                type="category"
                dataKey="name"
                width={88}
                tick={{ fill: "#cbd5e1", fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                cursor={{ fill: "rgba(148,163,184,0.06)" }}
                contentStyle={{
                  backgroundColor: "#0b1222",
                  border: "1px solid rgba(148,163,184,0.22)",
                  borderRadius: "8px",
                  fontSize: "12px",
                  color: "#f1f5f9",
                }}
              />
              <Bar dataKey="count" name="Fields" radius={[0, 4, 4, 0]} barSize={16}>
                {rows.map((entry) => (
                  <Cell key={entry.name} fill={entry.color} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="grid grid-cols-2 gap-2.5 border-t border-slate-800/80 pt-4">
          {rows.map((r) => (
            <div
              key={r.name}
              className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-[#09101d] px-3 py-2"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: r.color }}
                />
                <span className="truncate text-[11px] text-slate-300">{r.name}</span>
              </div>
              <span className="font-mono text-xs font-medium text-white tabular-nums">
                {Math.round((r.count / total) * 100)}%
              </span>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
