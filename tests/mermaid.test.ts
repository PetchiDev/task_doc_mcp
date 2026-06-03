import assert from "node:assert/strict";
import test from "node:test";
import { DocTextBuilder } from "../src/doc-builder.js";
import { mermaidInkImageUrl } from "../src/mermaid.js";
import { writeMarkdown } from "../src/markdown-doc.js";

test("mermaidInkImageUrl encodes diagram", () => {
  const url = mermaidInkImageUrl("flowchart LR\n  A-->B");
  assert.ok(url.startsWith("https://mermaid.ink/img/"));
});

test("writeMarkdown uses code block for mermaid by default", () => {
  const prev = process.env.DOC_MERMAID_IMAGES;
  delete process.env.DOC_MERMAID_IMAGES;
  const b = new DocTextBuilder();
  writeMarkdown(
    b,
    "```mermaid\nflowchart LR\n  A[C#] --> B[API]\n```\n",
  );
  const { text } = b.buildLegacy();
  assert.ok(text.includes("flowchart"));
  if (prev !== undefined) process.env.DOC_MERMAID_IMAGES = prev;
});
