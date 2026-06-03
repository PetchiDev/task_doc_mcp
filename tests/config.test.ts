import assert from "node:assert/strict";
import test from "node:test";
import { getPackageRoot, resolvePackagePath } from "../src/config.js";

test("resolvePackagePath resolves relative paths from package root", () => {
  const root = getPackageRoot();
  const token = resolvePackagePath("./token.json");
  assert.ok(token.endsWith("token.json"));
  assert.ok(token.startsWith(root));
});
