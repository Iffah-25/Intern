"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Copy,
  FileText,
  FolderKanban,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { useResearch } from "@/lib/store/research-store";
import { PROJECT_TEMPLATES } from "@/data/templates/nbric-healthcare";
import { computeProjectMetrics } from "@/lib/services/metrics";
import { formatDateTime, generateId } from "@/lib/services/utils";
import { PageHeader } from "@/components/layout/AppShell";
import { Card, CardContent } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/Input";
import { EmptyState } from "@/components/ui/States";
import type { ProjectStatus, ResearchProject } from "@/lib/types/research";

export default function ProjectsPage() {
  const router = useRouter();
  const {
    state,
    activeProject,
    setActiveProject,
    createProject,
    deleteProject,
    pushToast,
  } = useResearch();

  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("All");

  const filteredProjects = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.projects.filter((p) => {
      if (statusFilter !== "All" && p.status !== statusFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.client.toLowerCase().includes(q) ||
        p.sector.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q)
      );
    });
  }, [state.projects, query, statusFilter]);

  async function handleCloneTemplate(templateId: string) {
    const match = PROJECT_TEMPLATES.find((t) => t.id === templateId);
    if (!match) return;
    const now = new Date().toISOString();
    const next: ResearchProject = {
      ...structuredClone(match.template),
      id: generateId("proj"),
      name: `${match.template.name} — Copy`,
      status: "Draft",
      isDemoWorkspace: false,
      createdAt: now,
      updatedAt: now,
    };
    try {
      await createProject(next);
      pushToast({
        title: "Project created from template",
        description: `${next.name} is ready for record entry or live discovery.`,
        variant: "success",
      });
      router.push("/workspace");
    } catch (err) {
      pushToast({
        title: "Could not create project",
        description: err instanceof Error ? err.message : "Backend request failed.",
        variant: "error",
      });
    }
  }

  async function handleDuplicate(project: ResearchProject) {
    const now = new Date().toISOString();
    const next: ResearchProject = {
      ...structuredClone(project),
      id: generateId("proj"),
      name: `${project.name} (Copy)`,
      status: "Draft" as ProjectStatus,
      isDemoWorkspace: false,
      createdAt: now,
      updatedAt: now,
    };
    try {
      await createProject(next);
      pushToast({
        title: "Project duplicated",
        description: `Schema and locations copied into "${next.name}".`,
        variant: "info",
      });
    } catch (err) {
      pushToast({
        title: "Could not duplicate project",
        description: err instanceof Error ? err.message : "Backend request failed.",
        variant: "error",
      });
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Research Portfolio"
        title="Research Projects"
        description="Manage domain-agnostic research assignments across any sector, geography, or required verification schema."
        actions={
          <Link href="/projects/new">
            <Button variant="primary" iconLeft={<Plus className="h-4 w-4" />}>
              Create Research Project
            </Button>
          </Link>
        }
      />

      {/* Quick Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
          <Input
            placeholder="Search projects by name, client, or sector..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="pl-9"
          />
        </div>
        <div className="w-full sm:w-44">
          <Select
            aria-label="Filter projects by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="All">All Statuses</option>
            <option value="Active">Active</option>
            <option value="Draft">Draft</option>
            <option value="Completed">Completed</option>
            <option value="Archived">Archived</option>
          </Select>
        </div>
      </div>

      {/* Project Grid */}
      {filteredProjects.length === 0 ? (
        <EmptyState
          icon={<FolderKanban className="h-5 w-5" />}
          title="No matching research projects"
          description="Try clearing your filters or create a new custom project with any categories and target fields."
          action={
            <Link href="/projects/new">
              <Button variant="primary" size="sm" iconLeft={<Plus className="h-4 w-4" />}>
                Create Research Project
              </Button>
            </Link>
          }
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {filteredProjects.map((project) => {
            const metrics = computeProjectMetrics(project, state.records);
            const isSelected = activeProject?.id === project.id;
            return (
              <Card
                key={project.id}
                className={
                  isSelected
                    ? "border-blue-500/45 bg-[#0f192d]"
                    : "hover:border-slate-700/90 transition-colors"
                }
              >
                <CardContent className="flex h-full flex-col gap-4 p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={project.status === "Active" ? "info" : "neutral"}>
                          {project.status}
                        </Badge>
                        {project.isDemoWorkspace && <Badge variant="demo">Demo Workspace</Badge>}
                        {isSelected && <Badge variant="cyan">Selected</Badge>}
                      </div>
                      <h2 className="mt-2.5 text-base font-semibold tracking-tight text-white">
                        {project.name}
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-400">
                        {project.client} · {project.sector}
                      </p>
                    </div>
                  </div>

                  <p className="text-xs leading-relaxed text-slate-400 line-clamp-2">
                    {project.description}
                  </p>

                  <div className="grid grid-cols-4 gap-2 rounded-lg border border-slate-800/80 bg-[#09101d] p-3">
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-slate-500">
                        Categories
                      </div>
                      <div className="mt-0.5 font-mono text-sm font-semibold text-slate-100 tabular-nums">
                        {project.categories.length}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-slate-500">
                        Cities
                      </div>
                      <div className="mt-0.5 font-mono text-sm font-semibold text-slate-100 tabular-nums">
                        {project.locations.length}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-slate-500">
                        Fields
                      </div>
                      <div className="mt-0.5 font-mono text-sm font-semibold text-slate-100 tabular-nums">
                        {project.fields.length}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-slate-500">
                        Records
                      </div>
                      <div className="mt-0.5 font-mono text-sm font-semibold text-cyan-300 tabular-nums">
                        {metrics.totalRecords}/{metrics.targetTotal}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>Completion vs. target</span>
                      <span className="font-mono tabular-nums text-slate-200">
                        {metrics.progressPercent}%
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-blue-500 to-cyan-400"
                        style={{ width: `${metrics.progressPercent}%` }}
                      />
                    </div>
                  </div>

                  <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3.5">
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                      <FileText className="h-3.5 w-3.5" />
                      <span>Updated {formatDateTime(project.updatedAt)}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => handleDuplicate(project)}
                        title="Duplicate project schema"
                        iconLeft={<Copy className="h-3.5 w-3.5" />}
                      >
                        Clone
                      </Button>
                      {state.projects.length > 1 && (
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={async () => {
                            try {
                              await deleteProject(project.id);
                              pushToast({
                                title: "Project removed",
                                description: `Removed "${project.name}" from database.`,
                                variant: "info",
                              });
                            } catch (err) {
                              pushToast({
                                title: "Could not delete project",
                                description: err instanceof Error ? err.message : "Backend error.",
                                variant: "error",
                              });
                            }
                          }}
                          title="Delete project"
                          className="text-slate-400 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={() => {
                          setActiveProject(project.id);
                          router.push("/database");
                        }}
                        iconRight={<ArrowRight className="h-3 w-3" />}
                      >
                        Open Database
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Reusable Templates */}
      <div className="space-y-3 pt-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">
            Starter Project Templates
          </h2>
          <p className="text-xs text-slate-400">
            Spin up a structured workspace in seconds. ResearchPilot schemas are completely configurable for any domain.
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {PROJECT_TEMPLATES.map((tpl) => (
            <Card key={tpl.id}>
              <CardContent className="flex h-full flex-col justify-between gap-4 p-5">
                <div>
                  <div className="text-[11px] font-medium uppercase tracking-wider text-cyan-400">
                    {tpl.sector}
                  </div>
                  <h3 className="mt-1 text-sm font-semibold text-slate-100">
                    {tpl.label}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">
                    {tpl.summary}
                  </p>
                </div>
                <div className="flex items-center justify-between border-t border-slate-800/80 pt-3">
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    {tpl.template.categories.length} cat · {tpl.template.locations.length} cities · {tpl.template.fields.length} fields
                  </span>
                  <Button
                    variant="subtle"
                    size="xs"
                    onClick={() => handleCloneTemplate(tpl.id)}
                  >
                    Use Template
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </div>
  );
}
