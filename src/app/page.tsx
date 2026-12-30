"use client";

import React from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Compass,
  Database,
  FileSpreadsheet,
  FolderKanban,
  HelpCircle,
  Plus,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import { useResearch } from "@/lib/store/research-store";
import { computeProjectMetrics } from "@/lib/services/metrics";
import { PageHeader } from "@/components/layout/AppShell";
import { KpiCard } from "@/components/dashboard/KpiCard";
import {
  CityCoverageChart,
  FieldStatusChart,
} from "@/components/dashboard/DashboardCharts";
import {
  ActiveProjectsList,
  ActivityFeed,
} from "@/components/dashboard/DashboardPanels";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/States";

export default function OverviewPage() {
  const { state, activeProject, activeRecords, jobs, setActiveProject, backendConnected, backendStatus, backendHealth } = useResearch();

  if (!activeProject) {
    return (
      <EmptyState
        title="No research projects configured"
        description="Create your first project manually or upload an assignment PDF to configure categories, target geographies, and required verification fields."
        action={
          <Link href="/projects/new">
            <Button variant="primary" iconLeft={<Plus className="h-4 w-4" />}>
              Create Research Project
            </Button>
          </Link>
        }
      />
    );
  }

  const metrics = computeProjectMetrics(activeProject, activeRecords);
  const totalProjects = state.projects.length;
  const totalProfessionals = state.records.length;
  const reviewQueueRecords = metrics.needsReviewRecords + metrics.conflictingRecords;

  const completedJobs = jobs.filter((j) => j.status === "COMPLETED" || j.status === "COMPLETED_WITH_ERRORS").length;
  const latestJob = jobs[0];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`Overview · ${
          backendConnected
            ? `${(backendHealth?.databaseEngine || "sqlite").toUpperCase()} Live`
            : backendStatus === "waking_up"
              ? "Waking Up Backend"
              : backendStatus === "misconfigured"
                ? "Configuration Required"
                : "Backend Offline"
        }`}
        title={activeProject.name}
        description={
          activeRecords.length === 0
            ? "Database connected with 0 records. Run real web discovery from Research Workspace (with SEARCH_API_KEY) or add records manually."
            : `${completedJobs} completed research job(s) · ${metrics.demoRecords} demo fixture(s) strictly separated from real research exports.`
        }
        actions={
          <>
            <Link href="/verification">
              <Button
                variant="secondary"
                size="md"
                iconLeft={<ShieldCheck className="h-4 w-4 text-amber-400" />}
              >
                Review Queue ({reviewQueueRecords})
              </Button>
            </Link>
            <Link href="/projects/new">
              <Button
                variant="primary"
                size="md"
                iconLeft={<Plus className="h-4 w-4" />}
              >
                Create Research Project
              </Button>
            </Link>
          </>
        }
      />

      {/* 6 Primary KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <KpiCard
          label="Research Projects"
          value={totalProjects}
          sublabel={`${state.projects.filter((p) => p.status === "Active").length} active · ${state.projects.filter((p) => p.status === "Draft").length} draft`}
          icon={<FolderKanban className="h-3.5 w-3.5" />}
          accent="blue"
        />
        <KpiCard
          label="Discovered"
          value={totalProfessionals}
          sublabel={
            metrics.demoRecords > 0
              ? `${metrics.demoRecords} demo fixtures in active project`
              : `${metrics.totalRecords} in active project`
          }
          icon={<Database className="h-3.5 w-3.5" />}
          accent="cyan"
        />
        <KpiCard
          label="Verified Records"
          value={metrics.verifiedRecords}
          sublabel={
            metrics.liveVerifiedRecords === 0
              ? "0 live-verified · strict policy"
              : `${metrics.liveVerifiedRecords} live-verified`
          }
          icon={<ShieldCheck className="h-3.5 w-3.5" />}
          accent="emerald"
        />
        <KpiCard
          label="Requiring Review"
          value={reviewQueueRecords}
          sublabel={`${metrics.conflictingRecords} conflicting · ${metrics.needsReviewRecords} review`}
          icon={<AlertCircle className="h-3.5 w-3.5" />}
          accent="amber"
        />
        <KpiCard
          label="Missing Information"
          value={metrics.missingFieldsTotal}
          sublabel={`${metrics.whatsappUnknownCount} WhatsApp unconfirmed`}
          icon={<HelpCircle className="h-3.5 w-3.5" />}
          accent="rose"
        />
        <KpiCard
          label="Research Progress"
          value={`${latestJob ? latestJob.progressPercent : metrics.progressPercent}%`}
          sublabel={
            latestJob
              ? `${latestJob.completedTasks}/${latestJob.totalTasks} job queries · ${metrics.totalRecords}/${metrics.targetTotal} records`
              : `${metrics.totalRecords} of ${metrics.targetTotal} target quota`
          }
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          accent="cyan"
          progressPct={latestJob ? latestJob.progressPercent : metrics.progressPercent}
        />
      </div>

      {/* Charts */}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <CityCoverageChart metrics={metrics} />
        </div>
        <FieldStatusChart metrics={metrics} />
      </div>

      {/* Operational Quick Actions */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            href: "/database",
            icon: Database,
            title: "Professional Database",
            meta: `Filter, sort, edit, detect duplicates (${metrics.totalRecords} rows)`,
          },
          {
            href: "/verification",
            icon: ShieldCheck,
            title: "Verification Queue",
            meta: `${metrics.fieldStatusCounts["Conflicting Evidence"]} conflicts · ${metrics.fieldStatusCounts["Needs Review"]} pending fields`,
          },
          {
            href: "/discovery",
            icon: Compass,
            title: "Discovery Planner",
            meta: "Build structured jobs for Phase 2 FastAPI search workers",
          },
          {
            href: "/reports",
            icon: FileSpreadsheet,
            title: "Reports & Excel Export",
            meta: "Download multi-sheet .xlsx audit workbook or CSV",
          },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <Link key={item.href} href={item.href} className="group block focus-ring rounded-xl">
              <Card className="h-full transition-colors group-hover:border-blue-500/40 group-hover:bg-[#111b30]">
                <CardContent className="flex items-start gap-3 p-4">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-700/80 bg-[#09101d] text-cyan-400">
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-100">
                        {item.title}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 text-slate-500 transition-transform group-hover:translate-x-0.5 group-hover:text-cyan-400" />
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                      {item.meta}
                    </p>
                  </div>
                </CardContent>
              </Card>
            </Link>
          );
        })}
      </div>

      {/* Active Projects & Activity */}
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <ActiveProjectsList
            projects={state.projects}
            records={state.records}
            activeProjectId={activeProject.id}
            onSelect={setActiveProject}
          />
        </div>
        <ActivityFeed events={state.activities} />
      </div>
    </div>
  );
}
