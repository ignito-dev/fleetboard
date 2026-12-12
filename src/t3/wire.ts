// The parts of T3 Code's wire format this hub reads, as of server 0.1.15 (orchestration
// protocol 2). Only fields the hub uses are listed; everything else on the wire is ignored.
// Source of truth: packages/contracts/src/orchestrationV2.ts in the T3 Code repository.

export const ORCHESTRATION_PROTOCOL_VERSION = 2;

export type RunStatus =
  | "preparing"
  | "queued"
  | "starting"
  | "running"
  | "waiting"
  | "completed"
  | "interrupted"
  | "failed"
  | "cancelled"
  | "rolled_back";

export interface PendingRuntimeRequest {
  readonly kind: string;
  readonly createdAt: string;
}

export interface PendingBackgroundTask {
  readonly taskId?: string;
  readonly childThreadId?: string | null;
  readonly kind: string;
  readonly awaited?: true;
}

export interface ThreadShell {
  readonly id: string;
  readonly projectId: string;
  readonly title: string;
  readonly providerInstanceId: string;
  readonly delegatedFrom?: {
    readonly environmentId: string;
    readonly threadId: string;
    readonly title: string;
  } | null;
  readonly modelSelection?: { readonly model?: string };
  readonly branch: string | null;
  readonly lineage: {
    readonly parentThreadId: string | null;
    readonly relationshipToParent: "fork" | "subagent" | null;
    readonly rootThreadId: string;
    readonly sideChat?: boolean;
    readonly workflowStep?: boolean;
  };
  readonly status: "idle" | RunStatus;
  readonly latestRunId: string | null;
  readonly latestRunCompletedAt?: string | null;
  readonly activityRunStatus?: "preparing" | "starting" | "running" | "waiting" | null;
  readonly activityRunStartedAt?: string | null;
  readonly blockedOnThreadWait?: boolean;
  readonly lastError?: string | null;
  readonly lastErrorClass?: string | null;
  readonly pendingRuntimeRequest: PendingRuntimeRequest | null;
  readonly pendingGuestMessageCount?: number;
  readonly pendingBackgroundTasks?: ReadonlyArray<PendingBackgroundTask>;
  readonly runningSubagentCount?: number;
  readonly updatedAt: string;
  readonly archivedAt: string | null;
  readonly deletedAt: string | null;
  readonly settledOverride: "settled" | "active" | null;
  readonly settledAt: string | null;
  readonly snoozedUntil?: string | null;
  readonly lastVisitedAt?: string | null;
}

export interface ProjectShell {
  readonly id: string;
  readonly title: string;
}

export type ShellStreamItem =
  | {
      readonly kind: "snapshot";
      readonly snapshot: {
        readonly threads: ReadonlyArray<ThreadShell>;
        readonly projects: ReadonlyArray<ProjectShell>;
      };
      /**
       * Present on a follow-up that only refreshes the listed projects. Its `threads` is
       * empty by construction and says nothing about which threads exist.
       */
      readonly resolvedRepositoryIdentityRoots?: ReadonlyArray<string>;
    }
  | { readonly kind: "thread.updated"; readonly location: "active" | "archive"; readonly thread: ThreadShell }
  | {
      readonly kind: "thread.patched";
      readonly location: "active" | "archive";
      readonly threadId: string;
      readonly patch: Partial<ThreadShell>;
    }
  | { readonly kind: "thread.removed"; readonly location: "active" | "archive"; readonly threadId: string }
  | { readonly kind: "project.updated"; readonly project: ProjectShell }
  | { readonly kind: "project.removed"; readonly projectId: string }
  | { readonly kind: "snapshot-required" }
  | { readonly kind: "synchronized" }
  | { readonly kind: "cursor" };

export interface HostResources {
  readonly sampledAt: number;
  readonly cpuUtilization: number;
  readonly cpuCount: number;
  readonly availableMemoryBytes: number;
  readonly totalMemoryBytes: number;
  readonly disks?: ReadonlyArray<{
    readonly mount: string;
    readonly label?: string;
    readonly freeBytes: number;
    readonly totalBytes: number;
  }>;
}

export interface EnvironmentDescriptor {
  readonly environmentId?: string;
  readonly label: string;
  readonly serverVersion: string;
  readonly orchestrationProtocolVersion?: number;
}
