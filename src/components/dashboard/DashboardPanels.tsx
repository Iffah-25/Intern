"use client";

import React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Database,
  FileDown,
  FileText,
  FolderPlus,
  GitMerge,
  ShieldCheck,
} from "lucide-react";
import type { ActivityEvent, ResearchProject, ResearchRecord } from "@/lib/types/research";
import { computeProjectMetrics } from "@/lib/services/metrics";
import { formatRelativeTime } from "@/lib/services/utils";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";

export function ActiveProjectsList({
  projects,
  records,
  activeProjectId,
  onSelect,
}: {
  projects: ResearchProject[];
  records: ResearchRecord[];
  activeProjectId: string;
  onSelect: (id: string) => void;
}) {
  return (
    <Card>
      <CardHeader
        title="Active Projects"
        subtitle="Switch workspace context or jump directly to structured records"
        action={
          <Link
            href="/projects"
            className="inline-flex items-center gap-1 text-xs font-medium text-cyan-400 hover:text-cyan-300"
          >
            View all
            <ArrowRight className="h-3 w-3" />
          </Link>
        }
      />
      <CardContent className="divide-y divide-slate-800/75 p-0">
        {projects.map((project) => {
          const metrics = computeProjectMetrics(project, records);
          const isCurrent = project.id === activeProjectId;
          return (
            <div
              key={project.id}
              className="flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-slate-800/25 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onSelect(project.id)}
                    className="truncate text-left text-[13px] font-semibold text-slate-100 hover:text-cyan-300 cursor-pointer"
                  >
                    {project.name}
                  </button>
                  {isCurrent && <Badge variant="cyan">Active View</Badge>}
                  {project.isDemoWorkspace && <Badge variant="demo">Demo</Badge>}
                  <Badge variant={project.status === "Active" ? "info" : "neutral"}>
                    {project.status}
                  </Badge>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
                  <span>{project.client || "Internal"}</span>
                  <span>{project.sector}</span>
                  <span>{project.categories.length} categories</span>
                  <span>{project.locations.length} cities</span>
                  <span className="font-mono text-slate-300 tabular-nums">
                    {metrics.totalRecords} / {metrics.targetTotal} records
                  </span>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-4">
                <div className="w-28">
                  <div className="mb-1 flex justify-between font-mono text-[10px] text-slate-400 tabular-nums">
                    <span>Progress</span>
                    <span>{metrics.progressPercent}%</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full bg-blue-500"
                      style={{ width: `${metrics.progressPercent}%` }}
                    />
                  </div>
                </div>
                <Link
                  href="/database"
                  onClick={() => onSelect(project.id)}
                  className="rounded-md border border-slate-700/80 bg-[#121c30] px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-blue-500/50 hover:text-white"
                >
                  Open DB
                </Link>
              </div>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

const ACTIVITY_ICON = {
  project_created: FolderPlus,
  record_added: Database,
  record_updated: FileText,
  field_verified: ShieldCheck,
  conflict_flagged: AlertTriangle,
  duplicate_merged: GitMerge,
  export_completed: FileDown,
  document_attached: FileText,
  discovery_queued: ArrowRight,
};

export function ActivityFeed({ events }: { events: ActivityEvent[] }) {
  return (
    <Card className="h-full">
      <CardHeader
        title="Recent Research Activity"
        subtitle="Audit trail of record updates, conflicts, and exports"
      />
      <CardContent className="p-0">
        {events.length === 0 ? (
          <div className="px-5 py-10 text-center text-xs text-slate-500">
            No workspace activity recorded yet.
          </div>
        ) : (
          <ul className="divide-y divide-slate-800/70">
            {events.slice(0, 7).map((event) => {
              const Icon = ACTIVITY_ICON[event.type] ?? FileText;
              const isConflict = event.type === "conflict_flagged";
              const isVerified = event.type === "field_verified";
              return (
                <li key={event.id} className="flex gap-3 px-5 py-3.5">
                  <div
                    className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border ${
                      isConflict
                        ? "border-rose-500/35 bg-rose-500/10 text-rose-300"
                        : isVerified
                          ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                          : "border-slate-700/70 bg-slate-900 text-slate-300"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-medium text-slate-200 leading-snug">
                        {event.title}
                      </p>
                      <span className="shrink-0 font-mono text-[10px] text-slate-500 tabular-nums">
                        {formatRelativeTime(event.timestamp)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                      {event.detail}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
