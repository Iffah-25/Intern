"use client";

import React from "react";
import { cn } from "@/lib/services/utils";
import type { VerificationStatus } from "@/lib/types/research";

type BadgeVariant =
  | "neutral"
  | "info"
  | "cyan"
  | "success"
  | "warning"
  | "danger"
  | "demo";

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  neutral: "bg-slate-800/80 text-slate-300 border-slate-700/70",
  info: "bg-blue-500/12 text-blue-300 border-blue-500/30",
  cyan: "bg-cyan-500/10 text-cyan-300 border-cyan-500/30",
  success: "bg-emerald-500/12 text-emerald-300 border-emerald-500/30",
  warning: "bg-amber-500/12 text-amber-300 border-amber-500/30",
  danger: "bg-rose-500/12 text-rose-300 border-rose-500/30",
  demo: "bg-slate-900 text-cyan-200 border-cyan-500/35 border-dashed",
};

export function Badge({
  children,
  variant = "neutral",
  className,
  dot = false,
}: {
  children: React.ReactNode;
  variant?: BadgeVariant;
  className?: string;
  dot?: boolean;
}) {
  const dotColor: Record<BadgeVariant, string> = {
    neutral: "bg-slate-400",
    info: "bg-blue-400",
    cyan: "bg-cyan-400",
    success: "bg-emerald-400",
    warning: "bg-amber-400",
    danger: "bg-rose-400",
    demo: "bg-cyan-300",
  };

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium tracking-wide whitespace-nowrap",
        VARIANT_CLASSES[variant],
        className
      )}
    >
      {dot && <span className={cn("h-1.5 w-1.5 rounded-full shrink-0", dotColor[variant])} />}
      {children}
    </span>
  );
}

export function StatusBadge({ status }: { status: VerificationStatus }) {
  const map: Record<VerificationStatus, BadgeVariant> = {
    Verified: "success",
    "Needs Review": "warning",
    "Not Found": "neutral",
    "Conflicting Evidence": "danger",
  };
  return (
    <Badge variant={map[status]} dot>
      {status}
    </Badge>
  );
}
