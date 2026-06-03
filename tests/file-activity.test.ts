import assert from "node:assert/strict";
import test from "node:test";
import {
  extractFileChangesFromLines,
  fileChangeFromTool,
  mergeFileChanges,
} from "../src/file-activity.js";

test("fileChangeFromTool maps Write and StrReplace", () => {
  const w = fileChangeFromTool(
    "Write",
    { path: "C:\\proj\\src\\a.ts" },
    "C:\\proj",
  );
  assert.ok(w);
  assert.equal(w!.path, "src/a.ts");
  assert.equal(w!.action, "update");

  const s = fileChangeFromTool(
    "StrReplace",
    { path: "C:\\proj\\README.md" },
    "C:\\proj",
  );
  assert.equal(s!.action, "update");
});

test("extractFileChangesFromLines collects tool_use in turn", () => {
  const lines = [
    { role: "user", message: { content: [{ type: "text", text: "hi" }] } },
    {
      role: "assistant",
      message: {
        content: [
          {
            type: "tool_use",
            name: "Write",
            input: { path: "C:\\w\\foo.cs" },
          },
        ],
      },
    },
  ];
  const changes = extractFileChangesFromLines(lines, 0, "C:\\w");
  assert.equal(changes.length, 1);
  assert.equal(changes[0]!.path, "foo.cs");
});

test("mergeFileChanges keeps strongest action per path", () => {
  const merged = mergeFileChanges([
    { path: "a.ts", action: "read", tool: "Read" },
    { path: "a.ts", action: "update", tool: "Write" },
  ]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0]!.action, "update");
});
