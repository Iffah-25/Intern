"use client";

import React from "react";
import Link from "next/link";
import { Menu, Plus, ShieldAlert } from "lucide-react";
import { useResearch } from "@/lib/store/research-store";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";

export function TopBar({ onOpenMobileMenu }: { onOpenMobileMenu: () => void }) {
  const {
    state,
    activeProject,
    activeRecords,
    setActiveProject,
    backendConnected,
    backendStatus,
    backendHint,
    refreshAll,
  } = useResearch();
  const demoCount = activeRecords.filter((r) => r.isDemo).length;

  return (
    <header className="sticky top-0 z-20 border-b border-slate-800/80 bg-[#080d18]/92 backdrop-blur-md">
      <div className="flex h-15 items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="rounded-md p-2 text-slate-300 hover:bg-slate-800 hover:text-white lg:hidden focus-ring cursor-pointer"
            aria-label="Open navigation menu"
          >
            <Menu className="h-4.5 w-4.5" />
          </button>

          <div className="flex min-w-0 items-center gap-2.5">
            <label htmlFor="active-project-select" className="sr-only">
              Active research project
            </label>
            <span className="hidden text-[11px] font-medium uppercase tracking-[0.12em] text-slate-500 sm:inline">
              Workspace
            </span>
            <select
              id="active-project-select"
              value={activeProject?.id ?? ""}
              onChange={(e) => setActiveProject(e.target.value)}
              className="h-8 max-w-[210px] sm:max-w-[320px] truncate rounded-md border border-slate-700/80 bg-[#0e1627] px-2.5 text-xs font-medium text-slate-100 focus:border-blue-500 focus:outline-none cursor-pointer"
            >
              {state.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.isDemoWorkspace ? " (Demo)" : ""}
                </option>
              ))}
            </select>
            {activeProject?.isDemoWorkspace && (
              <Badge variant="demo" className="hidden md:inline-flex">
                Demo Workspace
              </Badge>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2.5">
          <Link href="/projects/new">
            <Button variant="primary" size="sm" iconLeft={<Plus className="h-3.5 w-3.5" />}>
              <span className="hidden sm:inline">Create Research Project</span>
              <span className="sm:hidden">New Project</span>
            </Button>
          </Link>
        </div>
      </div>

      {!backendConnected && backendStatus !== "checking" && (
        <div
          className={`flex items-center justify-between gap-3 border-t px-4 py-1.5 text-[11px] sm:px-6 lg:px-8 ${
            backendStatus === "waking_up"
              ? "border-cyan-500/25 bg-[#0b172a] text-cyan-100"
              : "border-amber-500/25 bg-[#1c160c] text-amber-100"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <ShieldAlert
              className={`h-3.5 w-3.5 shrink-0 ${
                backendStatus === "waking_up" ? "text-cyan-400" : "text-amber-400"
              }`}
            />
            <span className="truncate">
              <span className="font-semibold">
                {backendStatus === "waking_up"
                  ? "Waking Up Render Backend:"
                  : backendStatus === "misconfigured"
                    ? "Backend Configuration Required:"
                    : "FastAPI Backend Unreachable:"}
              </span>{" "}
              {backendHint ||
                "Unable to connect to the FastAPI backend. Check service status and retry."}
            </span>
          </div>
          <button
            type="button"
            onClick={() => refreshAll()}
            className={`shrink-0 font-medium cursor-pointer ${
              backendStatus === "waking_up"
                ? "text-cyan-300 hover:text-cyan-100"
                : "text-amber-300 hover:text-amber-100"
            }`}
          >
            {backendStatus === "waking_up" ? "Check Now" : "Retry"}
          </button>
        </div>
      )}

      {backendConnected && demoCount > 0 && (
        <div className="flex items-center justify-between gap-3 border-t border-cyan-500/18 bg-[#0b1526] px-4 py-1.5 text-[11px] text-slate-300 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
            <span className="truncate">
              <span className="font-medium text-cyan-200">Demo Fixtures Present ({demoCount}):</span>{" "}
              Clearly flagged synthetic records are excluded from real Excel/CSV exports by default.
            </span>
          </div>
          <Link
            href="/reports"
            className="hidden shrink-0 font-medium text-cyan-300 hover:text-cyan-200 sm:inline"
          >
            Export Settings
          </Link>
        </div>
      )}
    </header>
  );
}
