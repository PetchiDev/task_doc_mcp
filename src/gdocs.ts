import fs from "node:fs/promises";
import { DateTime } from "luxon";
import { google, type docs_v1, type drive_v3 } from "googleapis";
import {
  DOC_PROMPT_MAX_CHARS,
  DOC_RESPONSE_MAX_CHARS,
  getDefaultTz,
  resolvePackagePath,
} from "./config.js";
import {
  DocTextBuilder,
  segmentRequests,
  type DocSegment,
} from "./doc-builder.js";
import { diagramFromMermaidInkUrl } from "./mermaid.js";
import { writeMarkdown } from "./markdown-doc.js";
import type { FileChange, InteractionEntry } from "./types.js";
import { truncatePreserve } from "./util.js";

export { DocTextBuilder } from "./doc-builder.js";

const SCOPES = [
  "https://www.googleapis.com/auth/documents",
  "https://www.googleapis.com/auth/drive.file",
];

export interface GoogleClients {
  docs: docs_v1.Docs;
  drive: drive_v3.Drive;
}

async function loadOAuthToken(
  tokenPath: string,
): Promise<{ access_token?: string; refresh_token?: string }> {
  const raw = await fs.readFile(tokenPath, "utf8");
  return JSON.parse(raw) as {
    access_token?: string;
    refresh_token?: string;
  };
}

export async function createGoogleClients(): Promise<GoogleClients | null> {
  const saPath = process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim();
  const oauthTokenPath = process.env.GOOGLE_OAUTH_TOKEN_PATH?.trim();

  if (saPath) {
    const auth = new google.auth.GoogleAuth({
      keyFile: resolvePackagePath(saPath),
      scopes: SCOPES,
    });
    const authClient = await auth.getClient();
    return {
      docs: google.docs({ version: "v1", auth: authClient as never }),
      drive: google.drive({ version: "v3", auth: authClient as never }),
    };
  }

  if (oauthTokenPath) {
    const tokenFile = resolvePackagePath(oauthTokenPath);
    const oauth2 = new google.auth.OAuth2(
      process.env.GOOGLE_OAUTH_CLIENT_ID,
      process.env.GOOGLE_OAUTH_CLIENT_SECRET,
      process.env.GOOGLE_OAUTH_REDIRECT_URI ?? "http://localhost",
    );
    const tokens = await loadOAuthToken(tokenFile);
    oauth2.setCredentials(tokens);
    return {
      docs: google.docs({ version: "v1", auth: oauth2 }),
      drive: google.drive({ version: "v3", auth: oauth2 }),
    };
  }

  return null;
}

function formatEntryTime(iso: string): string {
  return (
    DateTime.fromISO(iso, { zone: "utc" })
      .setZone(getDefaultTz())
      .toFormat("dd LLL yyyy · HH:mm") ?? iso
  );
}

async function getDocEndIndex(
  clients: GoogleClients,
  docId: string,
): Promise<number> {
  const doc = await clients.docs.documents.get({ documentId: docId });
  const content = doc.data.body?.content ?? [];
  let end = 1;
  for (const el of content) {
    if (el.endIndex && el.endIndex > end) end = el.endIndex;
  }
  return Math.max(1, end - 1);
}

export async function appendText(
  clients: GoogleClients,
  docId: string,
  text: string,
): Promise<void> {
  const index = await getDocEndIndex(clients, docId);
  await clients.docs.documents.batchUpdate({
    documentId: docId,
    requestBody: {
      requests: [
        {
          insertText: {
            location: { index },
            text,
          },
        },
      ],
    },
  });
}

function imageSegmentsAsMermaidCode(segments: DocSegment[]): DocSegment[] {
  const out: DocSegment[] = [];
  for (const seg of segments) {
    if (seg.type !== "image") {
      out.push(seg);
      continue;
    }
    const diagram = diagramFromMermaidInkUrl(seg.uri);
    const fb = new DocTextBuilder();
    fb.writeItalic("Diagram (Mermaid source)\n\n");
    if (diagram) fb.writeCodeBlock(`${diagram}\n\n`);
    else fb.write("Mermaid diagram\n\n");
    for (const s of fb.build()) {
      if (s.type === "text") out.push(s);
    }
  }
  return out;
}

export async function appendStyledBlock(
  clients: GoogleClients,
  docId: string,
  build: (b: DocTextBuilder) => void,
): Promise<void> {
  const startIndex = await getDocEndIndex(clients, docId);
  const b = new DocTextBuilder();
  build(b);
  const segments = imageSegmentsAsMermaidCode(b.build());
  const requests = segmentRequests(startIndex, segments);
  if (!requests.length) return;

  await clients.docs.documents.batchUpdate({
    documentId: docId,
    requestBody: { requests },
  });
}

export async function appendInteractionEntry(
  clients: GoogleClients,
  docId: string,
  entry: InteractionEntry,
): Promise<void> {
  const prompt = truncatePreserve(entry.prompt, DOC_PROMPT_MAX_CHARS);
  const response = truncatePreserve(entry.response, DOC_RESPONSE_MAX_CHARS);
  const time = formatEntryTime(entry.timestamp);
  const meta = `${entry.user} / ${entry.project}`;

  await appendStyledBlock(clients, docId, (b) => {
    b.write("\n");
    b.write("────────────────────────────────────────────────\n");
    b.writeHeading2(`Entry · ${time}\n`);
    b.writeItalic(`${meta}\n`);
    b.write("────────────────────────────────────────────────\n\n");

    b.writeBoldLabel("Prompt");
    b.write("\n\n");
    writeMarkdown(b, prompt);
    b.write("\n");

    b.writeBoldLabel("Response");
    b.write("\n\n");
    writeMarkdown(b, response);
    b.write("\n");

    appendFileSections(b, entry.fileChanges ?? [], entry.workSummary);
  });
}

function actionLabel(action: FileChange["action"]): string {
  const labels: Record<FileChange["action"], string> = {
    create: "CREATE",
    update: "UPDATE",
    delete: "DELETE",
    read: "READ",
  };
  return labels[action];
}

function appendFileSections(
  b: DocTextBuilder,
  fileChanges: FileChange[],
  workSummary?: string,
): void {
  const modified = fileChanges.filter((f) => f.action !== "read");
  const readOnly = fileChanges.filter((f) => f.action === "read");

  b.write("\n");
  b.writeBoldLabel("Files changed in agent window");
  b.write("\n\n");

  if (modified.length === 0) {
    b.writeItalic(
      "No create/update/delete detected in this turn (chat-only or reads only).\n\n",
    );
  } else {
    for (const f of modified) {
      b.write(`  • [${actionLabel(f.action)}] `);
      writeMarkdown(b, f.path);
      b.write(` (${f.tool})\n`);
    }
    b.write("\n");
  }

  if (readOnly.length > 0) {
    b.writeBoldLabel("Files read / searched");
    b.write("\n\n");
    for (const f of readOnly.slice(0, 20)) {
      b.write(`  • ${f.path} (${f.tool})\n`);
    }
    if (readOnly.length > 20) {
      b.write(`  • … and ${readOnly.length - 20} more\n`);
    }
    b.write("\n");
  }

  if (workSummary?.trim()) {
    b.writeBoldLabel("Work summary");
    b.write("\n\n");
    writeMarkdown(b, workSummary.trim());
    b.write("\n");
  }
}

export async function createDoc(
  clients: GoogleClients,
  title: string,
  shareEmail?: string,
): Promise<string> {
  const created = await clients.docs.documents.create({
    requestBody: { title },
  });
  const docId = created.data.documentId;
  if (!docId) throw new Error("Google Docs API did not return documentId");

  await appendStyledBlock(clients, docId, (b) => {
    b.writeHeading2(`Doc MCP · ${title}\n`);
    b.writeItalic("IDE prompt & response log\n\n");
  });

  const email = shareEmail ?? process.env.GOOGLE_SHARE_EMAIL?.trim();
  if (email) {
    try {
      await clients.drive.permissions.create({
        fileId: docId,
        requestBody: {
          type: "user",
          role: "writer",
          emailAddress: email,
        },
        sendNotificationEmail: false,
      });
    } catch {
      // Sharing may fail without broader Drive scope; doc still usable
    }
  }

  return docId;
}

/** Plain-text fallback (tests / exports). */
export function formatInteractionForDoc(entry: InteractionEntry): string {
  const prompt = truncatePreserve(entry.prompt, DOC_PROMPT_MAX_CHARS);
  const response = truncatePreserve(entry.response, DOC_RESPONSE_MAX_CHARS);
  return [
    `--- ${entry.timestamp} ---`,
    "Prompt:",
    prompt,
    "",
    "Response:",
    response,
    "",
  ].join("\n");
}

export function formatRecapForDoc(
  user: string,
  project: string,
  day: string,
  recapText: string,
): string {
  return [
    "",
    "════════════════════════════════════════════════",
    `DAILY RECAP · ${day}`,
    `${user} / ${project}`,
    "════════════════════════════════════════════════",
    "",
    recapText.trim(),
    "",
    "════════════════════════════════════════════════",
    "",
  ].join("\n");
}

export async function appendRecapEntry(
  clients: GoogleClients,
  docId: string,
  user: string,
  project: string,
  day: string,
  recapText: string,
): Promise<void> {
  await appendStyledBlock(clients, docId, (b) => {
    b.write("\n");
    b.write("════════════════════════════════════════════════\n");
    b.writeHeading2(`Daily recap · ${day}\n`);
    b.writeItalic(`${user} / ${project}\n`);
    b.write("════════════════════════════════════════════════\n\n");
    writeMarkdown(b, recapText.trim());
    b.write("\n");
  });
}
