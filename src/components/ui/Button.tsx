"use client";

import React from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/services/utils";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "subtle";
type ButtonSize = "xs" | "sm" | "md" | "lg";

const VARIANT_STYLES: Record<ButtonVariant, string> = {
  primary:
    "bg-blue-600 text-white hover:bg-blue-500 border border-blue-500/80 shadow-xs active:bg-blue-700",
  secondary:
    "bg-[#121c30] text-slate-100 hover:bg-[#192642] border border-slate-700/80 hover:border-slate-600",
  subtle:
    "bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/18 border border-cyan-500/30",
  ghost:
    "bg-transparent text-slate-300 hover:text-white hover:bg-slate-800/70 border border-transparent",
  danger:
    "bg-rose-500/12 text-rose-200 hover:bg-rose-500/20 border border-rose-500/35",
};

const SIZE_STYLES: Record<ButtonSize, string> = {
  xs: "h-7 px-2.5 text-[11px] gap-1.5 rounded-md",
  sm: "h-8 px-3 text-xs gap-1.5 rounded-md",
  md: "h-9 px-3.5 text-[13px] gap-2 rounded-lg",
  lg: "h-10 px-4.5 text-sm gap-2 rounded-lg",
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  iconLeft?: React.ReactNode;
  iconRight?: React.ReactNode;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = "secondary",
      size = "md",
      loading = false,
      disabled,
      iconLeft,
      iconRight,
      children,
      type = "button",
      ...props
    },
    ref
  ) => {
    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled || loading}
        className={cn(
          "inline-flex items-center justify-center font-medium transition-colors duration-150 focus-ring cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap",
          VARIANT_STYLES[variant],
          SIZE_STYLES[size],
          className
        )}
        {...props}
      >
        {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" /> : iconLeft}
        {children}
        {!loading && iconRight}
      </button>
    );
  }
);
Button.displayName = "Button";
