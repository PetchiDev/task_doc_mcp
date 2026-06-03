import { getAnthropicConfig, getGroqConfig, getOpenAiConfig } from "./config.js";
import type { FileChange } from "./types.js";

function groupByAction(changes: FileChange[]): Record<string, FileChange[]> {
  const g: Record<string, FileChange[]> = {
    create: [],
    update: [],
    delete: [],
    read: [],
  };
  for (const c of changes) {
    g[c.action]?.push(c);
  }
  return g;
}

export function heuristicWorkSummary(
  changes: FileChange[],
  prompt: string,
  response: string,
): string {
  if (changes.length === 0) {
    return "No project file changes detected in this agent turn (chat-only or read-only tools).";
  }

  const g = groupByAction(changes);
  const lines: string[] = [];

  const promptHint = prompt.slice(0, 200).replace(/\s+/g, " ").trim();
  lines.push(
    `Agent turn covered: ${promptHint}${prompt.length > 200 ? "…" : ""}`,
  );
  lines.push("");

  if (g.create.length) {
    lines.push(`Created (${g.create.length}):`);
    for (const f of g.create) lines.push(`  • ${f.path} (${f.tool})`);
    lines.push("");
  }
  if (g.update.length) {
    lines.push(`Updated (${g.update.length}):`);
    for (const f of g.update) lines.push(`  • ${f.path} (${f.tool})`);
    lines.push("");
  }
  if (g.delete.length) {
    lines.push(`Deleted (${g.delete.length}):`);
    for (const f of g.delete) lines.push(`  • ${f.path} (${f.tool})`);
    lines.push("");
  }
  if (g.read.length) {
    lines.push(`Read / searched (${g.read.length}):`);
    for (const f of g.read.slice(0, 15)) {
      lines.push(`  • ${f.path} (${f.tool})`);
    }
    if (g.read.length > 15) {
      lines.push(`  • … and ${g.read.length - 15} more`);
    }
    lines.push("");
  }

  const respHint = response.slice(0, 300).replace(/\s+/g, " ").trim();
  lines.push(`Outcome: ${respHint}${response.length > 300 ? "…" : ""}`);

  return lines.join("\n");
}

async function llmSummary(
  provider: "groq" | "openai" | "anthropic",
  changes: FileChange[],
  prompt: string,
  response: string,
): Promise<string | null> {
  const fileList = changes
    .map((c) => `- [${c.action.toUpperCase()}] ${c.path} (${c.tool})`)
    .join("\n");

  const system =
    "Write a concise work log (max 250 words) for a developer doc: what the user asked, which project files were created/updated/deleted, and what was accomplished. Use bullet points.";

  const user = JSON.stringify({
    prompt: prompt.slice(0, 3000),
    response: response.slice(0, 3000),
    files: fileList,
  });

  if (provider === "groq") {
    const cfg = getGroqConfig();
    if (!cfg) return null;
    const res = await fetch(cfg.baseUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: cfg.model,
        temperature: 0.3,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return data.choices?.[0]?.message?.content?.trim() ?? null;
  }

  if (provider === "openai") {
    const cfg = getOpenAiConfig();
    if (!cfg) return null;
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: cfg.model,
        temperature: 0.3,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return data.choices?.[0]?.message?.content?.trim() ?? null;
  }

  const cfg = getAnthropicConfig();
  if (!cfg) return null;
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": cfg.apiKey,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: cfg.model,
      max_tokens: 512,
      messages: [{ role: "user", content: `${system}\n\n${user}` }],
    }),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as {
    content?: Array<{ type: string; text?: string }>;
  };
  return data.content?.find((c) => c.type === "text")?.text?.trim() ?? null;
}

export async function generateWorkSummary(
  changes: FileChange[],
  prompt: string,
  response: string,
): Promise<{ text: string; source: "groq" | "openai" | "anthropic" | "heuristic" }> {
  if (changes.length === 0) {
    return {
      text: heuristicWorkSummary(changes, prompt, response),
      source: "heuristic",
    };
  }

  const groq = await llmSummary("groq", changes, prompt, response);
  if (groq) return { text: groq, source: "groq" };

  const openai = await llmSummary("openai", changes, prompt, response);
  if (openai) return { text: openai, source: "openai" };

  const anthropic = await llmSummary("anthropic", changes, prompt, response);
  if (anthropic) return { text: anthropic, source: "anthropic" };

  return {
    text: heuristicWorkSummary(changes, prompt, response),
    source: "heuristic",
  };
}
