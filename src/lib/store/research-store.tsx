"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type {
  ActivityEvent,
  DiscoveryJobPlan,
  ExportHistoryEntry,
  FieldRecord,
  ProjectDocument,
  ResearchPilotState,
  ResearchProject,
  ResearchRecord,
  VerificationPolicy,
  VerificationStatus,
} from "@/lib/types/research";
import { DEFAULT_VERIFICATION_POLICY } from "@/lib/services/verification";
import { api, type BackendHealth, type ResearchJob } from "@/lib/services/api-client";
import { generateId } from "@/lib/services/utils";

const ACTIVE_PROJ_KEY = "researchpilot.activeProjectId.v2";
const EXPORT_HISTORY_KEY = "researchpilot.exportHistory.v2";

export type BackendConnectionStatus =
  | "checking"
  | "connected"
  | "waking_up"
  | "misconfigured"
  | "offline";

interface ToastItem {
  id: string;
  title: string;
  description?: string;
  variant: "info" | "success" | "warning" | "error";
}

interface ResearchContextValue {
  state: ResearchPilotState;
  activeProject: ResearchProject | undefined;
  activeRecords: ResearchRecord[];
  jobs: ResearchJob[];
  backendHealth: BackendHealth | null;
  backendConnected: boolean;
  backendStatus: BackendConnectionStatus;
  backendHint: string | null;
  isHydrated: boolean;
  refreshActiveProject: () => Promise<void>;
  refreshAll: () => Promise<void>;
  setActiveProject: (projectId: string) => void;
  createProject: (project: ResearchProject) => Promise<ResearchProject | undefined>;
  updateProject: (projectId: string, patch: Partial<ResearchProject>) => Promise<void>;
  deleteProject: (projectId: string) => Promise<void>;
  addDocument: (projectId: string, doc: ProjectDocument) => void;
  attachAndParsePdf: (projectId: string, file: File) => Promise<void>;
  addRecord: (record: ResearchRecord) => Promise<void>;
  updateField: (params: {
    recordId: string;
    fieldKey: string;
    value: string;
    sourceUrl: string;
    supportingEvidence: string;
    status: VerificationStatus;
    sourceConfirmedByReviewer: boolean;
    note?: string;
  }) => Promise<void>;
  deleteRecord: (recordId: string) => Promise<void>;
  mergeRecords: (
    keepId: string,
    removeId: string,
    mergedFields: Record<string, FieldRecord>,
    selectedFieldSources?: Record<string, "A" | "B">
  ) => Promise<void>;
  dismissDuplicate: (recordAId: string, recordBId: string) => Promise<void>;
  createResearchJob: (params: {
    title?: string;
    categories: string[];
    cities: string[];
    targetCount: number;
    batchSize: number;
    autoStart?: boolean;
  }) => Promise<ResearchJob | undefined>;
  runJobAction: (
    jobId: string,
    action: "start" | "pause" | "resume" | "retry" | "cancel"
  ) => Promise<void>;
  seedDemoRecords: () => Promise<void>;
  addDiscoveryJob: (job: DiscoveryJobPlan) => void;
  deleteDiscoveryJob: (jobId: string) => void;
  logExport: (entry: ExportHistoryEntry) => void;
  updatePolicy: (patch: Partial<VerificationPolicy>) => void;
  resetToDemoSeed: () => Promise<void>;
  clearAllRecords: () => Promise<void>;
  toasts: ToastItem[];
  pushToast: (toast: Omit<ToastItem, "id">) => void;
  dismissToast: (id: string) => void;
}

const ResearchContext = createContext<ResearchContextValue | null>(null);

const EMPTY_STATE: ResearchPilotState = {
  projects: [],
  records: [],
  activities: [],
  discoveryJobs: [],
  exportHistory: [],
  activeProjectId: "",
  policy: DEFAULT_VERIFICATION_POLICY,
};

export function ResearchProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<ResearchPilotState>(EMPTY_STATE);
  const [jobs, setJobs] = useState<ResearchJob[]>([]);
  const [backendHealth, setBackendHealth] = useState<BackendHealth | null>(null);
  const [backendConnected, setBackendConnected] = useState(false);
  const [backendStatus, setBackendStatus] = useState<BackendConnectionStatus>("checking");
  const [backendHint, setBackendHint] = useState<string | null>(null);
  const [isHydrated, setIsHydrated] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const activeProjectIdRef = useRef("");

  const pushToast = useCallback((toast: Omit<ToastItem, "id">) => {
    const id = generateId("toast");
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const loadProjectBundle = useCallback(async (projectId: string) => {
    if (!projectId) {
      setJobs([]);
      return;
    }
    const [records, activities, projectJobs] = await Promise.all([
      api.listRecords(projectId),
      api.listActivities(projectId),
      api.listJobs(projectId),
    ]);
    setState((prev) => ({
      ...prev,
      records: [
        ...prev.records.filter((r) => r.projectId !== projectId),
        ...records,
      ],
      activities,
    }));
    setJobs(projectJobs);
  }, []);

  const refreshAll = useCallback(async () => {
    let savedHistory: ExportHistoryEntry[] = [];
    let savedActiveId = "";
    if (typeof window !== "undefined") {
      try {
        savedHistory = JSON.parse(window.localStorage.getItem(EXPORT_HISTORY_KEY) || "[]");
        savedActiveId = window.localStorage.getItem(ACTIVE_PROJ_KEY) || "";
      } catch {
        savedHistory = [];
      }
    }

    try {
      const probe = await api.probeHealth();
      if (!probe.backendConnected) {
        setBackendConnected(false);
        setBackendHealth(null);
        setBackendHint(probe.setupHint ?? null);
        if (probe.status === "waking_up" || probe.backendWakingUp) {
          setBackendStatus("waking_up");
        } else if (probe.status === "misconfigured") {
          setBackendStatus("misconfigured");
        } else {
          setBackendStatus("offline");
        }
        setState((prev) => ({ ...prev, exportHistory: savedHistory }));
        return;
      }

      const [health, projects] = await Promise.all([api.health(), api.listProjects()]);
      setBackendHealth(health);
      setBackendConnected(true);
      setBackendStatus("connected");
      setBackendHint(health.setupHint ?? null);

      const chosenId =
        projects.some((p) => p.id === activeProjectIdRef.current)
          ? activeProjectIdRef.current
          : projects.some((p) => p.id === savedActiveId)
            ? savedActiveId
            : projects[0]?.id ?? "";

      activeProjectIdRef.current = chosenId;

      const allRecords: ResearchRecord[] = [];
      await Promise.all(
        projects.map(async (p) => {
          try {
            const recs = await api.listRecords(p.id);
            allRecords.push(...recs);
          } catch {
            // Preserve other projects even if a single project fetch errors transiently
          }
        })
      );

      let activities: ActivityEvent[] = [];
      let projectJobs: ResearchJob[] = [];
      if (chosenId) {
        [activities, projectJobs] = await Promise.all([
          api.listActivities(chosenId),
          api.listJobs(chosenId),
        ]);
      }

      setState({
        projects,
        records: allRecords,
        activities,
        discoveryJobs: [],
        exportHistory: savedHistory,
        activeProjectId: chosenId,
        policy: DEFAULT_VERIFICATION_POLICY,
      });
      setJobs(projectJobs);
    } catch (err) {
      setBackendConnected(false);
      setBackendHealth(null);
      setBackendStatus("offline");
      setBackendHint(
        err instanceof Error
          ? err.message
          : "Unable to communicate with the ResearchPilot API."
      );
      setState((prev) => ({ ...prev, exportHistory: savedHistory }));
    } finally {
      setIsHydrated(true);
    }
  }, []);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  // Automatically retry while Render backend is waking up from idle sleep
  useEffect(() => {
    if (backendStatus !== "waking_up") return;
    const timer = setTimeout(() => {
      refreshAll();
    }, 4500);
    return () => clearTimeout(timer);
  }, [backendStatus, refreshAll]);

  // Poll automatically while any background research job is RUNNING or QUEUED
  useEffect(() => {
    if (!backendConnected || !state.activeProjectId) return;
    const hasActive = jobs.some((j) => j.status === "RUNNING" || j.status === "QUEUED");
    if (!hasActive) return;

    const timer = setInterval(() => {
      loadProjectBundle(state.activeProjectId).catch(() => {});
    }, 2200);
    return () => clearInterval(timer);
  }, [backendConnected, jobs, state.activeProjectId, loadProjectBundle]);

  const setActiveProject = useCallback(
    (projectId: string) => {
      activeProjectIdRef.current = projectId;
      if (typeof window !== "undefined") {
        window.localStorage.setItem(ACTIVE_PROJ_KEY, projectId);
      }
      setState((prev) => ({ ...prev, activeProjectId: projectId }));
      if (backendConnected) {
        loadProjectBundle(projectId).catch(() => {});
      }
    },
    [backendConnected, loadProjectBundle]
  );

  const activeProject = useMemo(
    () => state.projects.find((p) => p.id === state.activeProjectId) ?? state.projects[0],
    [state.projects, state.activeProjectId]
  );

  const activeRecords = useMemo(
    () => (activeProject ? state.records.filter((r) => r.projectId === activeProject.id) : []),
    [state.records, activeProject]
  );

  const createProject = useCallback(
    async (project: ResearchProject) => {
      const created = await api.createProject(project);
      activeProjectIdRef.current = created.id;
      if (typeof window !== "undefined") {
        window.localStorage.setItem(ACTIVE_PROJ_KEY, created.id);
      }
      setState((prev) => ({
        ...prev,
        projects: [created, ...prev.projects],
        activeProjectId: created.id,
      }));
      await loadProjectBundle(created.id);
      return created;
    },
    [loadProjectBundle]
  );

  const updateProject = useCallback(
    async (projectId: string, patch: Partial<ResearchProject>) => {
      const updated = await api.updateProject(projectId, patch);
      setState((prev) => ({
        ...prev,
        projects: prev.projects.map((p) => (p.id === projectId ? updated : p)),
      }));
    },
    []
  );

  const deleteProject = useCallback(
    async (projectId: string) => {
      await api.deleteProject(projectId);
      setState((prev) => {
        const remaining = prev.projects.filter((p) => p.id !== projectId);
        const nextActive =
          prev.activeProjectId === projectId ? remaining[0]?.id ?? "" : prev.activeProjectId;
        activeProjectIdRef.current = nextActive;
        return {
          ...prev,
          projects: remaining,
          records: prev.records.filter((r) => r.projectId !== projectId),
          activeProjectId: nextActive,
        };
      });
    },
    []
  );

  const attachAndParsePdf = useCallback(
    async (projectId: string, file: File) => {
      const res = await api.attachAndParsePdf(projectId, file);
      setState((prev) => ({
        ...prev,
        projects: prev.projects.map((p) =>
          p.id === projectId ? { ...p, documents: [res.document, ...p.documents] } : p
        ),
      }));
      await loadProjectBundle(projectId);
    },
    [loadProjectBundle]
  );

  const addRecord = useCallback(
    async (record: ResearchRecord) => {
      const created = await api.createRecord(record.projectId, {
        isDemo: record.isDemo,
        notes: record.notes,
        tags: record.tags,
        fields: record.fields,
      });
      setState((prev) => ({ ...prev, records: [created, ...prev.records] }));
      const activities = await api.listActivities(record.projectId);
      setState((prev) => ({ ...prev, activities }));
    },
    []
  );

  const updateField = useCallback(
    async (params: {
      recordId: string;
      fieldKey: string;
      value: string;
      sourceUrl: string;
      supportingEvidence: string;
      status: VerificationStatus;
      sourceConfirmedByReviewer: boolean;
      note?: string;
    }) => {
      const target = state.records.find((r) => r.id === params.recordId);
      if (!target) return;
      const updated = await api.updateField(target.projectId, params.recordId, params.fieldKey, {
        value: params.value,
        sourceUrl: params.sourceUrl,
        supportingEvidence: params.supportingEvidence,
        status: params.status,
        sourceConfirmedByReviewer: params.sourceConfirmedByReviewer,
        note: params.note,
      });
      setState((prev) => ({
        ...prev,
        records: prev.records.map((r) => (r.id === updated.id ? updated : r)),
      }));
      const activities = await api.listActivities(target.projectId);
      setState((prev) => ({ ...prev, activities }));
    },
    [state.records]
  );

  const deleteRecord = useCallback(
    async (recordId: string) => {
      const target = state.records.find((r) => r.id === recordId);
      if (!target) return;
      await api.deleteRecord(target.projectId, recordId);
      setState((prev) => ({
        ...prev,
        records: prev.records.filter((r) => r.id !== recordId),
      }));
      const activities = await api.listActivities(target.projectId);
      setState((prev) => ({ ...prev, activities }));
    },
    [state.records]
  );

  const mergeRecords = useCallback(
    async (
      keepId: string,
      removeId: string,
      mergedFields: Record<string, FieldRecord>,
      selectedFieldSources?: Record<string, "A" | "B">
    ) => {
      const keep = state.records.find((r) => r.id === keepId);
      if (!keep) return;
      const choices: Record<string, "A" | "B"> = selectedFieldSources ?? {};
      if (!selectedFieldSources) {
        const rem = state.records.find((r) => r.id === removeId);
        for (const [k, f] of Object.entries(mergedFields)) {
          choices[k] = rem && rem.fields[k]?.value === f.value && keep.fields[k]?.value !== f.value ? "B" : "A";
        }
      }
      const updated = await api.mergeDuplicates(keep.projectId, keepId, removeId, choices);
      setState((prev) => ({
        ...prev,
        records: prev.records
          .filter((r) => r.id !== removeId)
          .map((r) => (r.id === keepId ? updated : r)),
      }));
      const activities = await api.listActivities(keep.projectId);
      setState((prev) => ({ ...prev, activities }));
    },
    [state.records]
  );

  const dismissDuplicate = useCallback(
    async (recordAId: string, recordBId: string) => {
      const a = state.records.find((r) => r.id === recordAId);
      if (!a) return;
      await api.dismissDuplicate(a.projectId, recordAId, recordBId);
      setState((prev) => ({
        ...prev,
        records: prev.records.map((r) => {
          if (r.id === recordAId) {
            return { ...r, duplicateDismissedWith: [...(r.duplicateDismissedWith ?? []), recordBId] };
          }
          if (r.id === recordBId) {
            return { ...r, duplicateDismissedWith: [...(r.duplicateDismissedWith ?? []), recordAId] };
          }
          return r;
        }),
      }));
    },
    [state.records]
  );

  const createResearchJob = useCallback(
    async (params: {
      title?: string;
      categories: string[];
      cities: string[];
      targetCount: number;
      batchSize: number;
      autoStart?: boolean;
    }) => {
      if (!activeProject) return undefined;
      const job = await api.createJob(activeProject.id, params);
      setJobs((prev) => [job, ...prev]);
      const activities = await api.listActivities(activeProject.id);
      setState((prev) => ({ ...prev, activities }));
      return job;
    },
    [activeProject]
  );

  const runJobAction = useCallback(
    async (jobId: string, action: "start" | "pause" | "resume" | "retry" | "cancel") => {
      const updated = await api.jobAction(jobId, action);
      setJobs((prev) => prev.map((j) => (j.id === jobId ? updated : j)));
      if (activeProject) {
        loadProjectBundle(activeProject.id).catch(() => {});
      }
    },
    [activeProject, loadProjectBundle]
  );

  const seedDemoRecords = useCallback(async () => {
    if (!activeProject) return;
    const res = await api.seedDemoRecords(activeProject.id);
    await loadProjectBundle(activeProject.id);
    pushToast({
      title: `Loaded ${res.created} synthetic demo record(s)`,
      description: "Marked is_demo=true and excluded from real Excel/CSV exports by default.",
      variant: "info",
    });
  }, [activeProject, loadProjectBundle, pushToast]);

  const logExport = useCallback((entry: ExportHistoryEntry) => {
    setState((prev) => {
      const nextHistory = [entry, ...prev.exportHistory].slice(0, 30);
      if (typeof window !== "undefined") {
        window.localStorage.setItem(EXPORT_HISTORY_KEY, JSON.stringify(nextHistory));
      }
      return { ...prev, exportHistory: nextHistory };
    });
  }, []);

  const clearAllRecords = useCallback(async () => {
    if (!activeProject) return;
    const toDelete = state.records.filter((r) => r.projectId === activeProject.id);
    await Promise.all(toDelete.map((r) => api.deleteRecord(activeProject.id, r.id)));
    await loadProjectBundle(activeProject.id);
  }, [activeProject, state.records, loadProjectBundle]);

  const value = useMemo<ResearchContextValue>(
    () => ({
      state,
      activeProject,
      activeRecords,
      jobs,
      backendHealth,
      backendConnected,
      backendStatus,
      backendHint,
      isHydrated,
      refreshActiveProject: () =>
        activeProject ? loadProjectBundle(activeProject.id) : Promise.resolve(),
      refreshAll,
      setActiveProject,
      createProject,
      updateProject,
      deleteProject,
      addDocument: (projectId, document) =>
        setState((prev) => ({
          ...prev,
          projects: prev.projects.map((p) =>
            p.id === projectId ? { ...p, documents: [document, ...p.documents] } : p
          ),
        })),
      attachAndParsePdf,
      addRecord,
      updateField,
      deleteRecord,
      mergeRecords,
      dismissDuplicate,
      createResearchJob,
      runJobAction,
      seedDemoRecords,
      addDiscoveryJob: () => {},
      deleteDiscoveryJob: () => {},
      logExport,
      updatePolicy: (patch) =>
        setState((prev) => ({
          ...prev,
          policy: { ...prev.policy, ...patch, strictWhatsAppNoInference: true },
        })),
      resetToDemoSeed: seedDemoRecords,
      clearAllRecords,
      toasts,
      pushToast,
      dismissToast,
    }),
    [
      state,
      activeProject,
      activeRecords,
      jobs,
      backendHealth,
      backendConnected,
      backendStatus,
      backendHint,
      isHydrated,
      loadProjectBundle,
      refreshAll,
      setActiveProject,
      createProject,
      updateProject,
      deleteProject,
      attachAndParsePdf,
      addRecord,
      updateField,
      deleteRecord,
      mergeRecords,
      dismissDuplicate,
      createResearchJob,
      runJobAction,
      seedDemoRecords,
      logExport,
      clearAllRecords,
      toasts,
      pushToast,
      dismissToast,
    ]
  );

  return <ResearchContext.Provider value={value}>{children}</ResearchContext.Provider>;
}

export function useResearch() {
  const ctx = useContext(ResearchContext);
  if (!ctx) throw new Error("useResearch must be used within a ResearchProvider");
  return ctx;
}
