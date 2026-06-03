import fs from "node:fs/promises";
import path from "node:path";
import { getDataDir } from "./config.js";
import type { FileChange, FileChangeAction } from "./types.js";

type TranscriptPart = {
  type?: string;
  name?: string;
  input?: Record<string, unknown>;
  text?: string;
};

type TranscriptLine = {
  role?: string;
  message?: { content?: TranscriptPart[] };
};

type SessionActivityStore = {
  byGeneration: Record<
    string,
    { workspace?: string; files: FileChange[]; updatedAt: string }
  >;
};

const sessionFile = () => path.join(getDataDir(), "session-activity.json");

async function loadStore(): Promise<SessionActivityStore> {
  try {
    const raw = await fs.readFile(sessionFile(), "utf8");
    return JSON.parse(raw) as SessionActivityStore;
  } catch {
    return { byGeneration: {} };
  }
}

async function saveStore(store: SessionActivityStore): Promise<void> {
  await fs.mkdir(path.dirname(sessionFile()), { recursive: true });
  const keys = Object.keys(store.byGeneration);
  if (keys.length > 200) {
    const sorted = keys.sort(
      (a, b) =>
        store.byGeneration[b]!.updatedAt.localeCompare(
          store.byGeneration[a]!.updatedAt,
        ),
    );
    for (const k of sorted.slice(200)) delete store.byGeneration[k];
  }
  await fs.writeFile(sessionFile(), `${JSON.stringify(store, null, 2)}\n`, "utf8");
}

export function toRelativePath(filePath: string, workspace?: string): string {
  const normalized = filePath.replace(/\\/g, "/");
  if (!workspace) return normalized;
  const root = workspace.replace(/\\/g, "/").replace(/\/$/, "");
  const lower = normalized.toLowerCase();
  const rootLower = root.toLowerCase();
  if (lower.startsWith(rootLower)) {
    return normalized.slice(root.length).replace(/^\//, "") || normalized;
  }
  return normalized;
}

function actionFromTool(
  toolName: string,
  input: Record<string, unknown>,
): FileChangeAction | null {
  const name = toolName.toLowerCase();
  if (name === "delete") return "delete";
  if (name === "read" || name === "glob" || name === "grep") return "read";
  if (name === "write" || name === "strreplace" || name === "editnotebook") {
    return input.is_new_cell || input.is_new_file ? "create" : "update";
  }
  if (name === "applypatch" || name === "searchreplace") return "update";
  if (name === "shell") return null;
  return "update";
}

function pathFromToolInput(
  toolName: string,
  input: Record<string, unknown>,
): string | null {
  const candidates = [
    input.path,
    input.file_path,
    input.target_file,
    input.target_notebook,
    input.filePath,
  ];
  for (const c of candidates) {
    if (typeof c === "string" && c.trim()) return c.trim();
  }
  if (toolName === "Glob" && typeof input.target_directory === "string") {
    return `${input.target_directory}/${input.glob_pattern ?? "*"}`;
  }
  return null;
}

export function fileChangeFromTool(
  toolName: string,
  input: Record<string, unknown>,
  workspace?: string,
): FileChange | null {
  const action = actionFromTool(toolName, input);
  if (!action) return null;
  const rawPath = pathFromToolInput(toolName, input);
  if (!rawPath) return null;
  return {
    path: toRelativePath(rawPath, workspace),
    action,
    tool: toolName,
  };
}

export function mergeFileChanges(changes: FileChange[]): FileChange[] {
  const map = new Map<string, FileChange>();
  const rank: Record<FileChangeAction, number> = {
    read: 1,
    create: 2,
    update: 3,
    delete: 4,
  };
  for (const c of changes) {
    const key = `${c.path}|${c.action}`;
    const existing = map.get(c.path);
    if (!existing || rank[c.action] >= rank[existing.action]) {
      map.set(c.path, c);
    }
  }
  return [...map.values()].sort((a, b) => a.path.localeCompare(b.path));
}

export async function recordHookFileActivity(opts: {
  generationId: string;
  workspace?: string;
  change: FileChange;
}): Promise<void> {
  const store = await loadStore();
  const bucket = store.byGeneration[opts.generationId] ?? {
    workspace: opts.workspace,
    files: [],
    updatedAt: new Date().toISOString(),
  };
  bucket.workspace = opts.workspace ?? bucket.workspace;
  bucket.files.push(opts.change);
  bucket.updatedAt = new Date().toISOString();
  store.byGeneration[opts.generationId] = bucket;
  await saveStore(store);
}

export async function takeHookFileActivity(
  generationId: string,
): Promise<FileChange[]> {
  const store = await loadStore();
  const bucket = store.byGeneration[generationId];
  if (!bucket) return [];
  delete store.byGeneration[generationId];
  await saveStore(store);
  return bucket.files;
}

export function extractFileChangesFromLines(
  lines: TranscriptLine[],
  lastUserIdx: number,
  workspace?: string,
): FileChange[] {
  const changes: FileChange[] = [];
  for (let i = lastUserIdx + 1; i < lines.length; i += 1) {
    const parts = lines[i]?.message?.content ?? [];
    for (const part of parts) {
      if (part.type !== "tool_use" || !part.name) continue;
      const input = (part.input ?? {}) as Record<string, unknown>;
      const change = fileChangeFromTool(part.name, input, workspace);
      if (change) changes.push(change);
    }
  }
  return mergeFileChanges(changes);
}

export async function parseTranscriptLines(
  transcriptPath: string,
): Promise<TranscriptLine[]> {
  const raw = await fs.readFile(transcriptPath, "utf8");
  const lines: TranscriptLine[] = [];
  for (const row of raw.split("\n")) {
    const trimmed = row.trim();
    if (!trimmed) continue;
    try {
      lines.push(JSON.parse(trimmed) as TranscriptLine);
    } catch {
      // skip
    }
  }
  return lines;
}
