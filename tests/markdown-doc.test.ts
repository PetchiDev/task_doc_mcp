import assert from "node:assert/strict";
import test from "node:test";
import { DocTextBuilder } from "../src/doc-builder.js";
import { writeMarkdown } from "../src/markdown-doc.js";

test("writeMarkdown converts headings and bold", () => {
  const b = new DocTextBuilder();
  writeMarkdown(b, "# Title\n\nHello **world**\n");
  const { text, styles } = b.buildLegacy();
  assert.ok(text.includes("Title"));
  assert.ok(!text.includes("# "));
  assert.ok(!text.includes("**"));
  assert.ok(text.includes("world"));
  assert.ok(styles.some((s) => s.kind === "heading1"));
  assert.ok(styles.some((s) => s.kind === "bold"));
});

test("writeMarkdown converts table rows to bullets", () => {
  const b = new DocTextBuilder();
  writeMarkdown(
    b,
    "| A | B |\n|---|---|\n| 1 | 2 |\n",
  );
  const { text } = b.buildLegacy();
  assert.ok(text.includes("A"));
  assert.ok(text.includes("•"));
  assert.ok(!text.includes("|---|"));
});
