"use client";

import React from "react";
import { cn } from "@/lib/services/utils";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, label, error, hint, id, ...props }, ref) => {
    const generatedId = React.useId();
    const fieldId = id ?? generatedId;
    return (
      <div className="w-full space-y-1.5">
        {label && (
          <label
            htmlFor={fieldId}
            className="block text-xs font-medium text-slate-300"
          >
            {label}
          </label>
        )}
        <input
          id={fieldId}
          ref={ref}
          className={cn(
            "h-9 w-full rounded-lg border bg-[#090f1d] px-3 text-[13px] text-slate-100 placeholder:text-slate-500 transition-colors focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500/40 disabled:opacity-50",
            error ? "border-rose-500/70" : "border-slate-700/80 hover:border-slate-600",
            className
          )}
          {...props}
        />
        {error ? (
          <p className="text-[11px] text-rose-400">{error}</p>
        ) : (
          hint && <p className="text-[11px] text-slate-500">{hint}</p>
        )}
      </div>
    );
  }
);
Input.displayName = "Input";

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, label, error, hint, id, ...props }, ref) => {
    const generatedId = React.useId();
    const fieldId = id ?? generatedId;
    return (
      <div className="w-full space-y-1.5">
        {label && (
          <label
            htmlFor={fieldId}
            className="block text-xs font-medium text-slate-300"
          >
            {label}
          </label>
        )}
        <textarea
          id={fieldId}
          ref={ref}
          className={cn(
            "w-full rounded-lg border bg-[#090f1d] px-3 py-2 text-[13px] text-slate-100 placeholder:text-slate-500 transition-colors focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500/40 disabled:opacity-50",
            error ? "border-rose-500/70" : "border-slate-700/80 hover:border-slate-600",
            className
          )}
          {...props}
        />
        {error ? (
          <p className="text-[11px] text-rose-400">{error}</p>
        ) : (
          hint && <p className="text-[11px] text-slate-500">{hint}</p>
        )}
      </div>
    );
  }
);
Textarea.displayName = "Textarea";

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ className, label, error, hint, id, children, ...props }, ref) => {
    const generatedId = React.useId();
    const fieldId = id ?? generatedId;
    return (
      <div className="w-full space-y-1.5">
        {label && (
          <label
            htmlFor={fieldId}
            className="block text-xs font-medium text-slate-300"
          >
            {label}
          </label>
        )}
        <select
          id={fieldId}
          ref={ref}
          className={cn(
            "h-9 w-full rounded-lg border bg-[#090f1d] px-3 text-[13px] text-slate-100 transition-colors focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500/40 disabled:opacity-50",
            error ? "border-rose-500/70" : "border-slate-700/80 hover:border-slate-600",
            className
          )}
          {...props}
        >
          {children}
        </select>
        {error ? (
          <p className="text-[11px] text-rose-400">{error}</p>
        ) : (
          hint && <p className="text-[11px] text-slate-500">{hint}</p>
        )}
      </div>
    );
  }
);
Select.displayName = "Select";
