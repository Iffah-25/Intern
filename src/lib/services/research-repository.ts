import type { ResearchPilotState } from "../types/research";
import {
  DEMO_PROJECT_ID,
  INITIAL_ACTIVITIES,
  INITIAL_DEMO_RECORDS,
  INITIAL_DISCOVERY_JOBS,
  INITIAL_PROJECTS,
} from "@/data/demo/sample-data";
import { DEFAULT_VERIFICATION_POLICY } from "./verification";

const STORAGE_KEY = "researchpilot.state.v1";

/**
 * Repository abstraction designed so Phase 2 can replace LocalStorageRepository
 * with FastApiRepository backed by PostgreSQL / Supabase without rewriting UI state.
 */
export interface ResearchRepository {
  loadState(): Promise<ResearchPilotState>;
  saveState(state: ResearchPilotState): Promise<void>;
  resetState(): Promise<ResearchPilotState>;
}

export function createInitialSeedState(): ResearchPilotState {
  return {
    projects: INITIAL_PROJECTS,
    records: INITIAL_DEMO_RECORDS,
    activities: INITIAL_ACTIVITIES,
    discoveryJobs: INITIAL_DISCOVERY_JOBS,
    exportHistory: [],
    activeProjectId: DEMO_PROJECT_ID,
    policy: DEFAULT_VERIFICATION_POLICY,
  };
}

export class LocalStorageRepository implements ResearchRepository {
  async loadState(): Promise<ResearchPilotState> {
    if (typeof window === "undefined") {
      return createInitialSeedState();
    }
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return createInitialSeedState();
      }
      const parsed = JSON.parse(raw) as Partial<ResearchPilotState>;
      if (!parsed || !Array.isArray(parsed.projects) || parsed.projects.length === 0) {
        return createInitialSeedState();
      }
      return {
        projects: parsed.projects,
        records: Array.isArray(parsed.records) ? parsed.records : [],
        activities: Array.isArray(parsed.activities) ? parsed.activities : [],
        discoveryJobs: Array.isArray(parsed.discoveryJobs) ? parsed.discoveryJobs : [],
        exportHistory: Array.isArray(parsed.exportHistory) ? parsed.exportHistory : [],
        activeProjectId:
          parsed.activeProjectId &&
          parsed.projects.some((p) => p.id === parsed.activeProjectId)
            ? parsed.activeProjectId
            : parsed.projects[0].id,
        policy: {
          ...DEFAULT_VERIFICATION_POLICY,
          ...(parsed.policy ?? {}),
          // Security invariant: never permit auto-inferring WhatsApp or AI-only verification
          strictWhatsAppNoInference: true,
        },
      };
    } catch {
      return createInitialSeedState();
    }
  }

  async saveState(state: ResearchPilotState): Promise<void> {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors in Phase 1 browser storage; Phase 2 persists to PostgreSQL.
    }
  }

  async resetState(): Promise<ResearchPilotState> {
    const fresh = createInitialSeedState();
    if (typeof window !== "undefined") {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
    }
    return fresh;
  }
}

export const defaultRepository: ResearchRepository = new LocalStorageRepository();
