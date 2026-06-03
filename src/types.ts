export type FileChangeAction = "create" | "update" | "delete" | "read";

export interface FileChange {
  path: string;
  action: FileChangeAction;
  tool: string;
}

export interface InteractionEntry {
  id: string;
  user: string;
  project: string;
  email?: string;
  prompt: string;
  response: string;
  timestamp: string; // ISO
  fileChanges?: FileChange[];
  workSummary?: string;
  workSummarySource?: string;
  /** Set when successfully appended to Google Doc */
  docSynced?: boolean;
}

export interface DocBinding {
  user: string;
  project: string;
  docId: string;
  email?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RecapState {
  /** user|project -> YYYY-MM-DD in DEFAULT_TZ when last recap was written */
  lastRecapByKey: Record<string, string>;
}

export function normalizeProject(project: string): string {
  return project.trim().toLowerCase();
}

export function bindingKey(user: string, project: string): string {
  return `${user}|${normalizeProject(project)}`;
}

export function projectsMatch(a: string, b: string): boolean {
  return normalizeProject(a) === normalizeProject(b);
}
