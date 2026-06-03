import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/** Map Cursor project slug (from transcript path) to an existing workspace folder. */
export async function workspaceFromTranscriptPath(
  transcriptPath: string,
): Promise<string | null> {
  const normalized = transcriptPath.replace(/\\/g, "/");
  const match = normalized.match(/\/projects\/([^/]+)\/agent-transcripts\//i);
  if (!match?.[1]) return null;

  const slug = match[1];
  const home = os.homedir();
  const prefix = "c-Users-petchiappan-p-";
  if (!slug.toLowerCase().startsWith(prefix)) return null;

  const rest = slug.slice(prefix.length);
  const candidates = [
    rest,
    `${rest}#`,
    rest.toUpperCase(),
    `${rest.toUpperCase()}#`,
    rest.replace(/-/g, ""),
    `${rest.replace(/-/g, "")}#`,
  ];

  for (const name of [...new Set(candidates)]) {
    const dir = path.join(home, name);
    try {
      const stat = await fs.stat(dir);
      if (stat.isDirectory()) return dir;
    } catch {
      // try next
    }
  }

  return null;
}
