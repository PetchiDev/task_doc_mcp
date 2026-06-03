import fs from "node:fs/promises";
import {
  extractFileChangesFromLines,
  parseTranscriptLines,
} from "./file-activity.js";
import type { FileChange } from "./types.js";

type TranscriptLine = {
  role?: string;
  message?: {
    content?: Array<{ type?: string; text?: string }>;
  };
};

export function extractUserQuery(raw: string): string {
  const match = raw.match(/<user_query>\s*([\s\S]*?)\s*<\/user_query>/i);
  if (match?.[1]) return match[1].trim();
  return raw.trim();
}

function textFromLine(line: TranscriptLine): string {
  const parts = line.message?.content ?? [];
  return parts
    .filter((p) => p.type === "text" && typeof p.text === "string")
    .map((p) => p.text as string)
    .join("\n")
    .trim();
}

export function extractLastTurn(
  lines: TranscriptLine[],
  workspace?: string,
): { prompt: string; response: string; fileChanges: FileChange[] } | null {
  let lastUserIdx = -1;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (lines[i]?.role === "user") {
      lastUserIdx = i;
      break;
    }
  }
  if (lastUserIdx < 0) return null;

  const prompt = extractUserQuery(textFromLine(lines[lastUserIdx]!));
  if (!prompt) return null;

  const responseParts: string[] = [];
  for (let i = lastUserIdx + 1; i < lines.length; i += 1) {
    if (lines[i]?.role !== "assistant") continue;
    const text = textFromLine(lines[i]!);
    if (text) responseParts.push(text);
  }

  const response = responseParts.join("\n\n").trim();
  if (!response) return null;

  const fileChanges = extractFileChangesFromLines(
    lines as Parameters<typeof extractFileChangesFromLines>[0],
    lastUserIdx,
    workspace,
  );

  return { prompt, response, fileChanges };
}

export async function parseTranscriptFile(
  transcriptPath: string,
  workspace?: string,
): Promise<{
  prompt: string;
  response: string;
  fileChanges: FileChange[];
} | null> {
  const lines = await parseTranscriptLines(transcriptPath);
  return extractLastTurn(lines, workspace);
}
