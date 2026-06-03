import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";

/** Find agent transcript when Cursor sends null transcript_path (common on Windows). */
export async function resolveTranscriptPath(
  explicitPath: string | null | undefined,
  conversationId: string | null | undefined,
): Promise<string | null> {
  const trimmed = explicitPath?.trim();
  if (trimmed) {
    try {
      await fs.access(trimmed);
      return trimmed;
    } catch {
      // fall through to search
    }
  }

  if (!conversationId?.trim()) return null;

  const id = conversationId.trim();
  const projectsDir = path.join(
    os.homedir(),
    ".cursor",
    "projects",
  );

  let entries: string[];
  try {
    entries = await fs.readdir(projectsDir);
  } catch {
    return null;
  }

  for (const folder of entries) {
    const nested = path.join(
      projectsDir,
      folder,
      "agent-transcripts",
      id,
      `${id}.jsonl`,
    );
    try {
      await fs.access(nested);
      return nested;
    } catch {
      // continue
    }

    const flat = path.join(projectsDir, folder, "agent-transcripts", `${id}.jsonl`);
    try {
      await fs.access(flat);
      return flat;
    } catch {
      // continue
    }
  }

  return null;
}
