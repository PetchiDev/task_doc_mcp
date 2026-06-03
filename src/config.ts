import path from "node:path";
import { fileURLToPath } from "node:url";

let packageRootCache: string | null = null;

/** Doc_mcp install root (parent of `dist/`), not Cursor workspace cwd. */
export function getPackageRoot(): string {
  if (packageRootCache) return packageRootCache;
  const fromEnv = process.env.DOC_MCP_ROOT?.trim();
  packageRootCache = fromEnv
    ? path.resolve(fromEnv)
    : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  return packageRootCache;
}

/** Resolve paths like `./token.json` against Doc_mcp root, not process.cwd(). */
export function resolvePackagePath(relOrAbs: string): string {
  const trimmed = relOrAbs.trim();
  if (path.isAbsolute(trimmed)) return trimmed;
  return path.join(getPackageRoot(), trimmed);
}

export function getDataDir(): string {
  const configured = process.env.DOC_MCP_DATA_DIR?.trim();
  if (configured) {
    return path.isAbsolute(configured)
      ? configured
      : resolvePackagePath(configured);
  }
  return path.join(getPackageRoot(), "data");
}
export function getDefaultTz(): string {
  return process.env.DEFAULT_TZ ?? "Asia/Kolkata";
}

export const DOC_PROMPT_MAX_CHARS = Number(
  process.env.DOC_PROMPT_MAX_CHARS ?? "50000",
);
export const DOC_RESPONSE_MAX_CHARS = Number(
  process.env.DOC_RESPONSE_MAX_CHARS ?? "100000",
);

export function getOpenAiConfig(): { apiKey: string; model: string } | null {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) return null;
  return { apiKey, model: process.env.OPENAI_MODEL ?? "gpt-4o-mini" };
}

export function getAnthropicConfig(): { apiKey: string; model: string } | null {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) return null;
  return {
    apiKey,
    model: process.env.ANTHROPIC_MODEL ?? "claude-3-5-haiku-20241022",
  };
}

export function getGroqConfig(): {
  apiKey: string;
  model: string;
  baseUrl: string;
} | null {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) return null;
  const base =
    process.env.GROQ_API_BASE_URL?.trim() ??
    "https://api.groq.com/openai/v1/chat/completions";
  return {
    apiKey,
    model: process.env.GROQ_MODEL ?? "llama-3.3-70b-versatile",
    baseUrl: base,
  };
}
