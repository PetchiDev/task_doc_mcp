import assert from "node:assert/strict";
import test from "node:test";
import { resolveTranscriptPath } from "../src/transcript-path.js";

test("resolveTranscriptPath returns explicit path when file exists", async () => {
  const p =
    "C:\\Users\\petchiappan.p\\.cursor\\projects\\c-Users-petchiappan-p-LearnC\\agent-transcripts\\e26e35fa-1d01-4dbd-b9cc-80175ab82524\\e26e35fa-1d01-4dbd-b9cc-80175ab82524.jsonl";
  const resolved = await resolveTranscriptPath(p, null);
  assert.equal(resolved, p);
});

test("resolveTranscriptPath finds transcript by conversation_id", async () => {
  const resolved = await resolveTranscriptPath(
    null,
    "e26e35fa-1d01-4dbd-b9cc-80175ab82524",
  );
  assert.ok(resolved?.includes("e26e35fa-1d01-4dbd-b9cc-80175ab82524.jsonl"));
});
