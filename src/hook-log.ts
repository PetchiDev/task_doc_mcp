#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import { getDataDir } from "./config.js";
import {
  fileChangeFromTool,
  mergeFileChanges,
  recordHookFileActivity,
  takeHookFileActivity,
  toRelativePath,
} from "./file-activity.js";
import { DocMcpService } from "./service.js";
import { parseTranscriptFile } from "./transcript.js";
import { resolveTranscriptPath } from "./transcript-path.js";
import { workspaceFromTranscriptPath } from "./workspace-infer.js";
import type { FileChange } from "./types.js";
import { generateWorkSummary } from "./work-summary.js";

type HookInput = {
  hook_event_name?: string;
  status?: string;
  reason?: string;
  generation_id?: string;
  conversation_id?: string;
  session_id?: string;
  transcript_path?: string | null;
  workspace_roots?: string[];
  user_email?: string | null;
  text?: string;
  tool_name?: string;
  tool_input?: Record<string, unknown>;
  file_path?: string;
};

type HookState = {
  loggedGenerationIds: string[];
  loggedResponseHashes: string[];
};

const LOG_EVENTS = new Set(["stop", "afterAgentResponse", "sessionEnd"]);
const TRACK_EVENTS = new Set(["postToolUse", "afterFileEdit"]);

const MAX_DEDUP = 500;

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function appendDebug(line: string): Promise<void> {
  const file = path.join(getDataDir(), "hook-debug.log");
  await fs.mkdir(path.dirname(file), { recursive: true });
  const stamp = new Date().toISOString();
  await fs.appendFile(file, `${stamp} ${line}\n`, "utf8");
}

async function loadHookState(file: string): Promise<HookState> {
  try {
    const raw = await fs.readFile(file, "utf8");
    const parsed = JSON.parse(raw) as HookState;
    return {
      loggedGenerationIds: parsed.loggedGenerationIds ?? [],
      loggedResponseHashes: parsed.loggedResponseHashes ?? [],
    };
  } catch {
    return { loggedGenerationIds: [], loggedResponseHashes: [] };
  }
}

async function saveHookState(file: string, state: HookState): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(
    file,
    `${JSON.stringify(
      {
        loggedGenerationIds: state.loggedGenerationIds.slice(-MAX_DEDUP),
        loggedResponseHashes: state.loggedResponseHashes.slice(-MAX_DEDUP),
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
}

async function resolveWorkspace(input: HookInput): Promise<string | undefined> {
  const direct = input.workspace_roots?.[0]?.trim();
  if (direct) return direct;

  const transcriptPath = await resolveTranscriptPath(
    input.transcript_path,
    input.conversation_id ?? input.session_id,
  );
  if (transcriptPath) {
    return (await workspaceFromTranscriptPath(transcriptPath)) ?? undefined;
  }
  return undefined;
}

async function resolveIdentity(
  input: HookInput,
  service: DocMcpService,
): Promise<{ user: string; project: string; email?: string }> {
  const workspace = await resolveWorkspace(input);
  let project =
    process.env.DOC_MCP_PROJECT?.trim() ||
    (workspace ? path.basename(workspace) : "unknown-project");

  const user =
    process.env.DOC_MCP_USER?.trim() ||
    (input.user_email ? input.user_email.split("@")[0] : "developer");
  const email =
    process.env.GOOGLE_SHARE_EMAIL?.trim() ||
    input.user_email?.trim() ||
    undefined;

  const binding = await service.storage.getBinding(user, project);
  if (binding) project = binding.project;

  return { user, project, email };
}

function responseHash(text: string): string {
  return `${text.length}:${text.slice(0, 120)}`;
}

async function handleTrackEvent(input: HookInput): Promise<void> {
  const generationId =
    input.generation_id?.trim() ||
    input.conversation_id?.trim() ||
    input.session_id?.trim();
  if (!generationId) {
    await appendDebug("track: no generation/conversation id");
    return;
  }

  const workspace = await resolveWorkspace(input);
  let change: FileChange | null = null;

  if (input.hook_event_name === "afterFileEdit" && input.file_path) {
    change = {
      path: toRelativePath(input.file_path, workspace),
      action: "update",
      tool: "afterFileEdit",
    };
  } else if (input.hook_event_name === "postToolUse" && input.tool_name) {
    change = fileChangeFromTool(
      input.tool_name,
      input.tool_input ?? {},
      workspace,
    );
  }

  if (!change) {
    await appendDebug(`track: ignored ${input.hook_event_name}`);
    return;
  }

  await recordHookFileActivity({ generationId, workspace, change });
  await appendDebug(`track: ${change.action} ${change.path}`);
}

async function extractTurn(
  input: HookInput,
  workspace?: string,
): Promise<{
  prompt: string;
  response: string;
  fileChanges: FileChange[];
} | null> {
  const event = input.hook_event_name ?? "stop";
  const conversationId = input.conversation_id ?? input.session_id;
  const generationId = input.generation_id?.trim();

  let prompt = "";
  let response = "";
  let fileChanges: FileChange[] = [];

  const transcriptPath = await resolveTranscriptPath(
    input.transcript_path,
    conversationId,
  );

  if (event === "afterAgentResponse" && input.text?.trim()) {
    response = input.text.trim();
    if (transcriptPath) {
      const fromFile = await parseTranscriptFile(transcriptPath, workspace);
      if (fromFile) {
        prompt = fromFile.prompt;
        fileChanges = fromFile.fileChanges;
      }
    }
    if (!prompt) prompt = "(prompt unavailable — afterAgentResponse)";
  } else {
    if (event === "stop" && input.status && input.status !== "completed") {
      return null;
    }
    if (event === "sessionEnd" && input.reason === "error") {
      return null;
    }
    if (!transcriptPath) return null;
    const fromFile = await parseTranscriptFile(transcriptPath, workspace);
    if (!fromFile) return null;
    prompt = fromFile.prompt;
    response = fromFile.response;
    fileChanges = fromFile.fileChanges;
  }

  if (generationId) {
    const hookFiles = await takeHookFileActivity(generationId);
    fileChanges = mergeFileChanges([...fileChanges, ...hookFiles]);
  }

  return { prompt, response, fileChanges };
}

async function main(): Promise<void> {
  const raw = await readStdin();
  if (!raw.trim()) {
    await appendDebug("exit: empty stdin");
    process.exit(0);
  }

  let input: HookInput;
  try {
    input = JSON.parse(raw) as HookInput;
  } catch {
    await appendDebug("exit: invalid JSON stdin");
    console.error("[doc-mcp-hook] Invalid hook JSON on stdin");
    process.exit(0);
  }

  const event = input.hook_event_name ?? "stop";
  await appendDebug(
    `event=${event} status=${input.status ?? input.reason ?? "-"} tool=${input.tool_name ?? "-"}`,
  );

  if (TRACK_EVENTS.has(event)) {
    await handleTrackEvent(input);
    process.exit(0);
  }

  if (!LOG_EVENTS.has(event)) {
    await appendDebug(`exit: ignored event ${event}`);
    process.exit(0);
  }

  const stateFile = path.join(getDataDir(), "hook-state.json");
  const generationId = input.generation_id?.trim();

  if (generationId && (event === "stop" || event === "sessionEnd")) {
    const state = await loadHookState(stateFile);
    if (state.loggedGenerationIds.includes(generationId)) {
      await appendDebug(`exit: duplicate generation ${generationId}`);
      process.exit(0);
    }
  }

  const workspace = await resolveWorkspace(input);
  const turn = await extractTurn(input, workspace);
  if (!turn) {
    await appendDebug(
      `exit: no turn (event=${event}, status=${input.status ?? input.reason ?? "-"})`,
    );
    process.exit(0);
  }

  if (event === "afterAgentResponse") {
    const state = await loadHookState(stateFile);
    const hash = responseHash(turn.response);
    if (state.loggedResponseHashes.includes(hash)) {
      await appendDebug("exit: duplicate afterAgentResponse hash");
      process.exit(0);
    }
  }

  const service = new DocMcpService();
  await service.init();
  const { user, project, email } = await resolveIdentity(input, service);

  const { text: workSummary, source: workSummarySource } =
    await generateWorkSummary(turn.fileChanges, turn.prompt, turn.response);

  const result = await service.logInteraction({
    user,
    project,
    email,
    prompt: turn.prompt,
    response: turn.response,
    fileChanges: turn.fileChanges,
    workSummary,
    workSummarySource,
  });

  const state = await loadHookState(stateFile);
  if (generationId && (event === "stop" || event === "sessionEnd")) {
    state.loggedGenerationIds.push(generationId);
  }
  if (event === "afterAgentResponse") {
    state.loggedResponseHashes.push(responseHash(turn.response));
  }
  await saveHookState(stateFile, state);

  await appendDebug(
    result.docAppended
      ? `ok: logged ${result.id} ${user}/${project} files=${turn.fileChanges.length} doc=${result.docId ?? "none"} appended=true`
      : `ok: logged ${result.id} ${user}/${project} files=${turn.fileChanges.length} doc=${result.docId ?? "none"} appended=false err=${result.docAppendError ?? "unknown"}`,
  );
  console.error(
    `[doc-mcp-hook] Logged ${result.id} for ${user}/${project} (${turn.fileChanges.length} file ops, doc: ${result.docId ?? "none"})`,
  );
}

main().catch(async (err) => {
  await appendDebug(`error: ${err instanceof Error ? err.message : String(err)}`);
  console.error("[doc-mcp-hook] Failed:", err);
  process.exit(0);
});
