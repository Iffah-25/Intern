"use client";

import React from "react";
import { cn } from "@/lib/services/utils";

export function KpiCard({
  label,
  value,
  sublabel,
  icon,
  accent = "default",
  progressPct,
}: {
  label: string;
  value: string | number;
  sublabel: string;
  icon: React.ReactNode;
  accent?: "default" | "blue" | "cyan" | "emerald" | "amber" | "rose";
  progressPct?: number;
}) {
  const iconStyles = {
    default: "border-slate-700/70 bg-slate-800/60 text-slate-300",
    blue: "border-blue-500/30 bg-blue-500/12 text-blue-300",
    cyan: "border-cyan-500/30 bg-cyan-500/10 text-cyan-300",
    emerald: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
    amber: "border-amber-500/30 bg-amber-500/10 text-amber-300",
    rose: "border-rose-500/30 bg-rose-500/10 text-rose-300",
  };

  return (
    <div className="flex flex-col justify-between rounded-xl border border-slate-800/90 bg-[#0d1525] p-4 transition-colors hover:border-slate-700/90">
      <div className="flex items-start justify-between gap-2">
        <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-slate-400">
          {label}
        </span>
        <div
          className={cn(
            "flex h-7 w-7 shrink-0 items-center justify-center rounded-md border",
            iconStyles[accent]
          )}
        >
          {icon}
        </div>
      </div>

      <div className="mt-3">
        <div className="font-mono text-2xl font-semibold tracking-tight text-white tabular-nums">
          {value}
        </div>
        <p className="mt-1 text-[11px] leading-snug text-slate-400">{sublabel}</p>
      </div>

      {typeof progressPct === "number" && (
        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
          <div
            className="h-full rounded-full bg-gradient-to-r from-blue-500 to-cyan-400 transition-all duration-500"
            style={{ width: `${Math.max(0, Math.min(100, progressPct))}%` }}
          />
        </div>
      )}
    </div>
  );
}
