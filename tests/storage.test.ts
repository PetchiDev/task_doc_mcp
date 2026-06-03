import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import test from "node:test";
import { Storage } from "../src/storage.js";
import { heuristicSummary } from "../src/recap.js";

test("storage persists interactions and filters by day", async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "doc-mcp-test-"));
  const storage = new Storage(tmp);
  await storage.init();

  await storage.addInteraction({
    user: "u1",
    project: "p1",
    prompt: "hello world",
    response: "hi",
    timestamp: new Date().toISOString(),
  });

  const today = await storage.getTodayInteractions("u1", "p1", "Asia/Kolkata");
  assert.equal(today.length, 1);

  const raw = await fs.readFile(path.join(tmp, "interactions.json"), "utf8");
  assert.ok(raw.includes("hello world"));
});

test("heuristic summary includes interaction count", () => {
  const text = heuristicSummary(
    [
      {
        id: "1",
        user: "u",
        project: "p",
        prompt: "implement authentication module",
        response: "done",
        timestamp: new Date().toISOString(),
      },
    ],
    "u",
    "p",
    "2026-06-02",
  );
  assert.match(text, /Total interactions: 1/);
});
