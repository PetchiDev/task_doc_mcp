/**
 * Quick setup check. Run: npm run verify (loads .env via --env-file)
 */
import fs from "node:fs/promises";
import path from "node:path";
import { getDataDir } from "../src/config.js";
import type { DocBinding } from "../src/types.js";
import { DocMcpService } from "../src/service.js";

async function main(): Promise<void> {
  const dataDir = getDataDir();
  const user = process.env.DOC_MCP_USER ?? "petchiappan";
  const oauthPath = process.env.GOOGLE_OAUTH_TOKEN_PATH?.trim();
  const saPath = process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim();

  console.log("DOC_MCP_DATA_DIR:", dataDir);
  console.log("dist/index.js:", await exists("dist/index.js"));
  console.log("dist/hook-log.js:", await exists("dist/hook-log.js"));
  console.log("token.json:", await exists("token.json"));
  console.log(
    "Google auth:",
    saPath
      ? `service account (${saPath})`
      : oauthPath
        ? `OAuth token (${oauthPath})`
        : "NOT CONFIGURED — set GOOGLE_OAUTH_TOKEN_PATH or GOOGLE_APPLICATION_CREDENTIALS in .env",
  );

  if (!saPath && !oauthPath) {
    console.error(
      "\nTip: npm run verify must load .env (package.json uses node --env-file=.env).",
    );
    process.exit(1);
  }

  const service = new DocMcpService();
  await service.init();

  const bindingsPath = path.join(dataDir, "bindings.json");
  let testProject = process.env.DOC_MCP_PROJECT?.trim() || "LEARNC#";
  try {
    const raw = await fs.readFile(bindingsPath, "utf8");
    const bindings = JSON.parse(raw) as DocBinding[];
    console.log("\nbindings.json:\n", raw);
    const match = bindings.find((b) => b.user === user);
    if (match?.project) testProject = match.project;
  } catch {
    console.log("\nbindings.json: (not created yet — first log will create it)");
  }

  console.log(`\nGoogle test log (user=${user}, project=${testProject})...`);
  const r = await service.logInteraction({
    user,
    project: testProject,
    email: process.env.GOOGLE_SHARE_EMAIL,
    prompt: "verify-setup script",
    response: "If docAppended is true, Google OAuth works.",
  });
  console.log(JSON.stringify(r, null, 2));

  if (!r.docAppended) {
    console.error("\nVerify FAILED: entry saved locally but Google Doc append failed.");
    process.exit(1);
  }
  console.log("\nVerify OK.");
}

async function exists(p: string): Promise<string> {
  try {
    await fs.access(p);
    return "OK";
  } catch {
    return "MISSING — run npm run build";
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
