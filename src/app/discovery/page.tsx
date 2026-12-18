"use client";

import React from "react";
import Link from "next/link";
import { Compass } from "lucide-react";
import { useResearch } from "@/lib/store/research-store";
import { PageHeader } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/States";
import { ResearchExecutionPanel } from "@/components/research/ResearchExecutionPanel";

export default function DiscoveryPage() {
  const { activeProject } = useResearch();

  if (!activeProject) {
    return (
      <EmptyState
        icon={<Compass className="h-5 w-5" />}
        title="No active project"
        description="Create or select a research project to launch real public web discovery batches."
        action={
          <Link href="/projects/new">
            <Button variant="primary">Create Research Project</Button>
          </Link>
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Web Discovery Engine"
        title="Discovery"
        description="Generate targeted Category × City queries, run rate-limited public web discovery batches through FastAPI, track failed tasks, and pause/resume/retry jobs cleanly."
      />
      <ResearchExecutionPanel />
    </div>
  );
}
