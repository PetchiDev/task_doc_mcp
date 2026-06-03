import { DateTime } from "luxon";
import {
  getAnthropicConfig,
  getDefaultTz,
  getGroqConfig,
  getOpenAiConfig,
} from "./config.js";
import type { InteractionEntry } from "./types.js";
import { compactOneLine } from "./util.js";

function extractTopics(prompts: string[]): string[] {
  const words = new Map<string, number>();
  const stop = new Set([
    "the",
    "a",
    "an",
    "and",
    "or",
    "to",
    "for",
    "in",
    "on",
    "is",
    "it",
    "this",
    "that",
    "with",
    "of",
    "my",
    "me",
    "please",
    "can",
    "you",
    "how",
    "what",
    "why",
    "when",
    "do",
    "i",
    "we",
    "be",
    "as",
    "at",
    "from",
    "by",
    "not",
    "are",
    "was",
    "were",
    "have",
    "has",
    "had",
    "will",
    "would",
    "should",
    "could",
    "about",
    "into",
    "your",
    "our",
    "their",
    "them",
    "they",
    "he",
    "she",
    "if",
    "but",
    "so",
    "just",
    "also",
    "need",
    "want",
    "help",
    "make",
    "use",
    "using",
    "file",
    "code",
  ]);

  for (const prompt of prompts) {
    const tokens = prompt
      .toLowerCase()
      .replace(/[^a-z0-9\s_-]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 4 && !stop.has(t));
    for (const t of tokens) {
      words.set(t, (words.get(t) ?? 0) + 1);
    }
  }

  return [...words.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([w, n]) => `${w} (${n})`);
}

export function heuristicSummary(
  entries: InteractionEntry[],
  user: string,
  project: string,
  day: string,
): string {
  if (entries.length === 0) {
    return `No interactions logged for ${user} / ${project} on ${day}.`;
  }

  const sorted = [...entries].sort(
    (a, b) => a.timestamp.localeCompare(b.timestamp),
  );
  const prompts = sorted.map((e) => e.prompt);
  const topics = extractTopics(prompts);

  const lines: string[] = [
    `Date: ${day}`,
    `User: ${user}`,
    `Project: ${project}`,
    `Total interactions: ${entries.length}`,
    "",
    "Top topics (from prompts):",
    ...(topics.length ? topics.map((t) => `- ${t}`) : ["- (none detected)"]),
    "",
    "Timeline (compact):",
  ];

  for (const e of sorted) {
    const time = DateTime.fromISO(e.timestamp, { zone: "utc" })
      .setZone(getDefaultTz())
      .toFormat("HH:mm");
    lines.push(
      `- ${time}: ${compactOneLine(e.prompt, 120)} → ${compactOneLine(e.response, 100)}`,
    );
  }

  return lines.join("\n");
}

const RECAP_SYSTEM_PROMPT =
  "Write a concise daily work recap from IDE chat logs. Use bullet points: key tasks, decisions, blockers, and follow-ups. Max 400 words.";

function recapPayload(entries: InteractionEntry[]) {
  return entries.map((e) => ({
    time: e.timestamp,
    prompt: e.prompt.slice(0, 2000),
    response: e.response.slice(0, 2000),
  }));
}

async function summarizeWithOpenAi(
  entries: InteractionEntry[],
  user: string,
  project: string,
  day: string,
): Promise<string | null> {
  const cfg = getOpenAiConfig();
  if (!cfg) return null;

  const payload = recapPayload(entries);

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
        { role: "system", content: RECAP_SYSTEM_PROMPT },
        {
          role: "user",
          content: JSON.stringify({ user, project, day, interactions: payload }),
        },
      ],
    }),
  });

  if (!res.ok) return null;
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return data.choices?.[0]?.message?.content?.trim() ?? null;
}

async function summarizeWithAnthropic(
  entries: InteractionEntry[],
  user: string,
  project: string,
  day: string,
): Promise<string | null> {
  const cfg = getAnthropicConfig();
  if (!cfg) return null;

  const payload = recapPayload(entries);

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": cfg.apiKey,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: cfg.model,
      max_tokens: 1024,
      messages: [
        {
          role: "user",
          content: `Write a concise daily work recap from IDE chat logs. Use bullet points: key tasks, decisions, blockers, follow-ups. Max 400 words.\n\n${JSON.stringify({ user, project, day, interactions: payload })}`,
        },
      ],
    }),
  });

  if (!res.ok) return null;
  const data = (await res.json()) as {
    content?: Array<{ type: string; text?: string }>;
  };
  const block = data.content?.find((c) => c.type === "text");
  return block?.text?.trim() ?? null;
}

async function summarizeWithGroq(
  entries: InteractionEntry[],
  user: string,
  project: string,
  day: string,
): Promise<string | null> {
  const cfg = getGroqConfig();
  if (!cfg) return null;

  const payload = recapPayload(entries);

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
        { role: "system", content: RECAP_SYSTEM_PROMPT },
        {
          role: "user",
          content: JSON.stringify({ user, project, day, interactions: payload }),
        },
      ],
    }),
  });

  if (!res.ok) return null;
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return data.choices?.[0]?.message?.content?.trim() ?? null;
}

export type RecapSource = "groq" | "openai" | "anthropic" | "heuristic";

export async function generateRecap(
  entries: InteractionEntry[],
  user: string,
  project: string,
  day: string,
): Promise<{ text: string; source: RecapSource }> {
  const groq = await summarizeWithGroq(entries, user, project, day);
  if (groq) return { text: groq, source: "groq" };

  const openai = await summarizeWithOpenAi(entries, user, project, day);
  if (openai) return { text: openai, source: "openai" };

  const anthropic = await summarizeWithAnthropic(entries, user, project, day);
  if (anthropic) return { text: anthropic, source: "anthropic" };

  return {
    text: heuristicSummary(entries, user, project, day),
    source: "heuristic",
  };
}
