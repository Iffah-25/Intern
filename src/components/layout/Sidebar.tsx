"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import {
  Compass,
  Database,
  FileBarChart2,
  FolderKanban,
  Layers,
  LayoutDashboard,
  Settings,
  ShieldCheck,
  X,
} from "lucide-react";
import { cn } from "@/lib/services/utils";
import { useResearch } from "@/lib/store/research-store";

export const NAV_ITEMS = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/projects", label: "Research Projects", icon: FolderKanban },
  { href: "/workspace", label: "Research Workspace", icon: Layers },
  { href: "/database", label: "Professional Database", icon: Database },
  { href: "/discovery", label: "Discovery", icon: Compass },
  { href: "/verification", label: "Verification Queue", icon: ShieldCheck },
  { href: "/reports", label: "Reports & Exports", icon: FileBarChart2 },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function BrandMark() {
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-cyan-400/35 bg-[#0c1a30]">
        <svg
          width="16"
          height="16"
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
          className="text-cyan-400"
        >
          <path
            d="M3 15.5L8.2 4.5L11.5 11L14.2 6.8L17 15.5"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="8.2" cy="4.5" r="1.5" fill="#3B82F6" />
          <circle cx="14.2" cy="6.8" r="1.5" fill="#22D3EE" />
        </svg>
      </div>
      <div className="leading-tight">
        <div className="text-[14px] font-semibold tracking-tight text-slate-100">
          ResearchPilot
        </div>
        <div className="text-[10px] font-medium uppercase tracking-[0.14em] text-slate-400">
          Data Intelligence
        </div>
      </div>
    </div>
  );
}

export function Sidebar({
  mobileOpen,
  onCloseMobile,
}: {
  mobileOpen: boolean;
  onCloseMobile: () => void;
}) {
  const pathname = usePathname();
  const {
    activeProject,
    activeRecords,
    backendConnected,
    backendStatus,
    backendHealth,
  } = useResearch();

  const queueCount = React.useMemo(() => {
    if (!activeProject) return 0;
    let count = 0;
    for (const rec of activeRecords) {
      for (const f of activeProject.fields) {
        const st = rec.fields[f.key]?.status ?? "Not Found";
        if (st === "Conflicting Evidence" || st === "Needs Review") {
          count += 1;
        }
      }
    }
    return count;
  }, [activeProject, activeRecords]);

  const navContent = (
    <div className="flex h-full flex-col bg-[#0a101d] border-r border-slate-800/80">
      <div className="flex h-15 items-center justify-between border-b border-slate-800/75 px-4">
        <Link href="/" onClick={onCloseMobile} className="focus-ring rounded-md">
          <BrandMark />
        </Link>
        <button
          type="button"
          onClick={onCloseMobile}
          className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100 lg:hidden cursor-pointer"
          aria-label="Close navigation menu"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-4">
        <div className="mb-2 px-2.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
          Platform
        </div>
        <nav aria-label="Primary navigation" className="space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive =
              item.href === "/"
                ? pathname === "/"
                : pathname === item.href || pathname.startsWith(`${item.href}/`);

            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onCloseMobile}
                className={cn(
                  "group relative flex items-center justify-between rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors focus-ring",
                  isActive
                    ? "text-white"
                    : "text-slate-400 hover:bg-slate-800/55 hover:text-slate-100"
                )}
              >
                {isActive && (
                  <motion.span
                    layoutId="sidebar-active-indicator"
                    transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                    className="absolute inset-0 rounded-lg border border-blue-500/30 bg-blue-500/12"
                  />
                )}
                <span className="relative z-10 flex items-center gap-2.5 min-w-0">
                  <Icon
                    className={cn(
                      "h-4 w-4 shrink-0 transition-colors",
                      isActive
                        ? "text-cyan-400"
                        : "text-slate-500 group-hover:text-slate-300"
                    )}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.href === "/verification" && queueCount > 0 && (
                  <span className="relative z-10 ml-2 rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-300 tabular-nums">
                    {queueCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-slate-800/80 p-3.5">
        <div className="rounded-lg border border-slate-800 bg-[#0d1525] p-3">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">
              Backend Status
            </span>
            <span
              className={cn(
                "inline-flex items-center gap-1.5 text-[10px] font-medium",
                backendConnected
                  ? "text-emerald-300"
                  : backendStatus === "waking_up" || backendStatus === "checking"
                    ? "text-cyan-300"
                    : "text-amber-300"
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  backendConnected
                    ? "bg-emerald-400"
                    : backendStatus === "waking_up" || backendStatus === "checking"
                      ? "bg-cyan-400 animate-pulse"
                      : "bg-amber-400"
                )}
              />
              {backendConnected
                ? `${(backendHealth?.databaseEngine || "sqlite").toUpperCase()} Live`
                : backendStatus === "waking_up"
                  ? "Waking Up"
                  : backendStatus === "checking"
                    ? "Connecting"
                    : backendStatus === "misconfigured"
                      ? "Unconfigured"
                      : "Offline"}
            </span>
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">
            {backendConnected
              ? backendHealth?.searchProviderConfigured
                ? `Search active: ${backendHealth.searchProvider}${backendHealth.llmProviderConfigured ? ` · LLM: ${backendHealth.llmProvider}` : " · Rule extractor"}`
                : "Database live. Configure SEARCH_API_KEY in backend environment for live web research."
              : backendStatus === "waking_up"
                ? "Render backend is waking from idle sleep; reconnecting automatically."
                : backendStatus === "misconfigured"
                  ? "Set RESEARCHPILOT_FASTAPI_URL on the server."
                  : "FastAPI backend unreachable. Click Retry to reconnect."}
          </p>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop rail */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block lg:w-64">
        {navContent}
      </aside>

      {/* Mobile overlay drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="fixed inset-0 bg-[#02050c]/80 backdrop-blur-[2px]"
            onClick={onCloseMobile}
          />
          <aside className="fixed inset-y-0 left-0 z-10 w-68 max-w-[85vw] shadow-2xl">
            {navContent}
          </aside>
        </div>
      )}
    </>
  );
}
