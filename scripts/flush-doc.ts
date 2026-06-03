/**
 * Push local interactions that were never synced to Google Docs.
 * Usage: npm run flush-doc -- LearnC#
 *        npm run flush-doc -- LearnC# --include-summaries
 */
import { DocMcpService } from "../src/service.js";

async function main(): Promise<void> {
  const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const flags = new Set(process.argv.slice(2).filter((a) => a.startsWith("--")));
  const project = args[0]?.trim();
  if (!project) {
    console.error("Usage: npm run flush-doc -- <project> [--include-summaries]");
    process.exit(1);
  }

  const user = process.env.DOC_MCP_USER?.trim() || "petchiappan";
  const service = new DocMcpService();
  await service.init();

  const result = await service.flushUnsyncedToDoc({
    user,
    project,
    includeSummaries: flags.has("--include-summaries"),
  });

  console.log(JSON.stringify({ user, project, ...result }, null, 2));
  if (result.errors.length) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
