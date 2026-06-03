/**
 * Local smoke test without Google credentials.
 * Run: npm run smoke
 */
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { DocMcpService } from "../src/service.js";

async function main(): Promise<void> {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "doc-mcp-smoke-"));
  process.env.DOC_MCP_DATA_DIR = tmp;
  delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
  delete process.env.GOOGLE_OAUTH_TOKEN_PATH;

  const service = new DocMcpService();
  await service.init();

  await service.setDoc({
    user: "alice",
    project: "demo",
    docId: "fake-doc-id-for-smoke",
  });

  const log = await service.logInteraction({
    user: "alice",
    project: "demo",
    prompt: "How do I fix the build?",
    response: "Run npm install and npm run build.",
  });
  console.log("log_interaction:", log);

  const summary = await service.getTodaySummary("alice", "demo");
  console.log("get_today_summary count:", summary.count);
  console.log("recap preview:\n", summary.recap.slice(0, 400));

  const recap = await service.forceDailyRecap({
    user: "alice",
    project: "demo",
    force: true,
  });
  console.log("force_daily_recap:", recap);

  const recapAgain = await service.forceDailyRecap({
    user: "alice",
    project: "demo",
    force: false,
  });
  console.log("idempotent skip:", recapAgain);

  const interactions = await fs.readFile(
    path.join(tmp, "interactions.json"),
    "utf8",
  );
  if (!interactions.includes("alice")) {
    throw new Error("interactions.json missing data");
  }

  console.log("\nSmoke test passed. Data dir:", tmp);
}

main().catch((err) => {
  console.error("Smoke test failed:", err);
  process.exit(1);
});
