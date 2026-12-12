// Applies one item of the shell stream to the rows held for a machine.

import type { ProjectShell, ShellStreamItem, ThreadShell } from "./wire.ts";

export interface ShellRows {
  readonly threads: Map<string, ThreadShell>;
  readonly projects: Map<string, ProjectShell>;
}

export function applyShellItem({ threads, projects }: ShellRows, item: ShellStreamItem): void {
  switch (item.kind) {
    case "snapshot":
      // The server follows the full snapshot with partial ones that refresh a few projects
      // and carry no threads. Treating one of those as the whole picture empties the list.
      if (item.resolvedRepositoryIdentityRoots === undefined) {
        threads.clear();
        projects.clear();
      }
      for (const thread of item.snapshot.threads) threads.set(thread.id, thread);
      for (const project of item.snapshot.projects) projects.set(project.id, project);
      return;
    case "thread.updated":
      if (item.location === "active") threads.set(item.thread.id, item.thread);
      else threads.delete(item.thread.id);
      return;
    case "thread.patched": {
      // Not requested (`acceptShellDeltas` is off), handled in case a server sends it anyway.
      const current = threads.get(item.threadId);
      if (current && item.location === "active") {
        threads.set(item.threadId, { ...current, ...item.patch });
      }
      return;
    }
    case "thread.removed":
      if (item.location === "active") threads.delete(item.threadId);
      return;
    case "project.updated":
      projects.set(item.project.id, item.project);
      return;
    case "project.removed":
      projects.delete(item.projectId);
      return;
    default:
      return;
  }
}
