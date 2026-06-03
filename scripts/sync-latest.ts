/**
 * Push the latest agent transcript turn to Google Doc.
 * Usage: npm run sync-latest -- "C:\Users\petchiappan.p\LEARNC#"
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DocMcpService } from "../src/service.js";
import { parseTranscriptFile } from "../src/transcript.js";

async function findLatestTranscript(
  workspaceRoot: string,
): Promise<string | null> {
  const projectsDir = path.join(os.homedir(), ".cursor", "projects");
  const folderName = path.basename(workspaceRoot).toLowerCase();
  const entries = await fs.readdir(projectsDir, { withFileTypes: true });

  let best: { file: string; mtime: number } | null = null;

  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    if (!ent.name.toLowerCase().includes(folderName.replace(/#/g, ""))) {
      continue;
    }
    const transcriptsDir = path.join(
      projectsDir,
      ent.name,
      "agent-transcripts",
    );
    try {
      const convs = await fs.readdir(transcriptsDir, { withFileTypes: true });
      for (const conv of convs) {
        const files: string[] = [];
        if (conv.isDirectory()) {
          const nested = path.join(
            transcriptsDir,
            conv.name,
            `${conv.name}.jsonl`,
          );
          files.push(nested);
        } else if (conv.name.endsWith(".jsonl")) {
          files.push(path.join(transcriptsDir, conv.name));
        }
        for (const file of files) {
          try {
            const stat = await fs.stat(file);
            if (!best || stat.mtimeMs > best.mtime) {
              best = { file, mtime: stat.mtimeMs };
            }
          } catch {
            // skip
          }
        }
      }
    } catch {
      // skip
    }
  }

  return best?.file ?? null;
}

async function main(): Promise<void> {
  const workspace =
    process.argv[2]?.trim() ||
    process.env.DOC_MCP_SYNC_WORKSPACE?.trim() ||
    "C:\\Users\\petchiappan.p\\LEARNC#";

  const user = process.env.DOC_MCP_USER?.trim() || "petchiappan";
  const project = path.basename(workspace);
  const email = process.env.GOOGLE_SHARE_EMAIL?.trim();

  const transcript = await findLatestTranscript(workspace);
  if (!transcript) {
    throw new Error(`No transcript found for workspace: ${workspace}`);
  }

  console.log("Transcript:", transcript);
  const turn = await parseTranscriptFile(transcript);
  if (!turn) throw new Error("Could not parse last turn from transcript");

  const service = new DocMcpService();
  await service.init();
  const result = await service.logInteraction({
    user,
    project,
    email,
    prompt: turn.prompt,
    response: turn.response,
  });

  console.log(JSON.stringify(result, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
