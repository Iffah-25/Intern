"use client";

import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";
import { useResearch } from "@/lib/store/research-store";
import { cn } from "@/lib/services/utils";

const ICONS = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  error: XCircle,
};

const STYLES = {
  info: "border-blue-500/35 bg-[#0f1a31] text-slate-100",
  success: "border-emerald-500/35 bg-[#0d1f1d] text-emerald-50",
  warning: "border-amber-500/35 bg-[#1e1912] text-amber-50",
  error: "border-rose-500/40 bg-[#221218] text-rose-50",
};

const ICON_COLOR = {
  info: "text-cyan-400",
  success: "text-emerald-400",
  warning: "text-amber-400",
  error: "text-rose-400",
};

export function ToastViewport() {
  const { toasts, dismissToast } = useResearch();

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed right-4 bottom-4 z-[60] flex w-full max-w-sm flex-col gap-2"
    >
      <AnimatePresence initial={false}>
        {toasts.map((toast) => {
          const Icon = ICONS[toast.variant];
          return (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, x: 24, scale: 0.96 }}
              transition={{ duration: 0.18 }}
              className={cn(
                "pointer-events-auto flex items-start gap-3 rounded-lg border p-3.5 shadow-xl",
                STYLES[toast.variant]
              )}
            >
              <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", ICON_COLOR[toast.variant])} />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold">{toast.title}</p>
                {toast.description && (
                  <p className="mt-0.5 text-[11px] leading-relaxed text-slate-300">
                    {toast.description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                className="rounded p-0.5 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
                aria-label="Dismiss notification"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
