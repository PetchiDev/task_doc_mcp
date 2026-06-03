import { DateTime } from "luxon";
import { getDefaultTz } from "./config.js";
import type { GoogleClients } from "./gdocs.js";
import { generateRecap } from "./recap.js";
import { Storage } from "./storage.js";

export class DocMcpService {
  readonly storage: Storage;
  private clients: GoogleClients | null = null;
  private clientsReady: Promise<GoogleClients | null> | null = null;

  constructor(storage?: Storage) {
    this.storage = storage ?? new Storage();
  }

  async init(): Promise<void> {
    await this.storage.init();
  }

  private async gdocs() {
    return import("./gdocs.js");
  }

  private async getClients(): Promise<GoogleClients | null> {
    if (!this.clientsReady) {
      this.clientsReady = (async () => {
        const { createGoogleClients } = await this.gdocs();
        return createGoogleClients();
      })();
      this.clients = await this.clientsReady;
      if (!this.clients) {
        console.error(
          "[doc-mcp] Google credentials not configured; doc sync disabled until GOOGLE_APPLICATION_CREDENTIALS or GOOGLE_OAUTH_TOKEN_PATH is set.",
        );
      }
    }
    return this.clients;
  }

  async resolveDocId(
    user: string,
    project: string,
    email?: string,
  ): Promise<{ docId: string; created: boolean }> {
    const existing = await this.storage.getBinding(user, project);
    if (existing) return { docId: existing.docId, created: false };

    const clients = await this.getClients();
    if (!clients) {
      throw new Error(
        "No Google credentials configured and no doc binding exists. Set GOOGLE_APPLICATION_CREDENTIALS or call set_doc.",
      );
    }

    const { createDoc } = await this.gdocs();
    const title = `${user}-${project}`;
    const docId = await createDoc(clients, title, email);
    await this.storage.setBinding({ user, project, docId, email });
    return { docId, created: true };
  }

  async setDoc(input: {
    user: string;
    project: string;
    docId: string;
    email?: string;
  }): Promise<{ docId: string }> {
    await this.storage.setBinding(input);
    return { docId: input.docId };
  }

  async logInteraction(input: {
    user: string;
    project: string;
    email?: string;
    prompt: string;
    response: string;
    timestamp?: string;
    fileChanges?: import("./types.js").FileChange[];
    workSummary?: string;
    workSummarySource?: string;
  }): Promise<{
    id: string;
    docId: string | null;
    docAppended: boolean;
    docCreated: boolean;
    docAppendError?: string;
  }> {
    const entry = await this.storage.addInteraction(input);

    let docId: string | null = null;
    let docCreated = false;
    let docAppended = false;
    let docAppendError: string | undefined;

    try {
      const resolved = await this.resolveDocId(
        input.user,
        input.project,
        input.email,
      );
      docId = resolved.docId;
      docCreated = resolved.created;

      const clients = await this.getClients();
      if (!clients) {
        docAppendError =
          "Google credentials not loaded (check GOOGLE_OAUTH_TOKEN_PATH / DOC_MCP_ROOT)";
      } else if (!docId) {
        docAppendError = "No Google Doc binding for this user/project";
      } else {
        const { appendInteractionEntry } = await this.gdocs();
        await appendInteractionEntry(clients, docId, entry);
        docAppended = true;
        await this.storage.markDocSynced(entry.id);
      }
    } catch (err) {
      docAppendError =
        err instanceof Error ? err.message : "Doc append failed";
      console.error("[doc-mcp] Doc append failed (entry still stored):", err);
      this.resetGoogleClients();
    }

    return {
      id: entry.id,
      docId,
      docAppended,
      docCreated,
      ...(docAppendError ? { docAppendError } : {}),
    };
  }

  /** Re-append local entries that never reached Google Docs. */
  async flushUnsyncedToDoc(opts: {
    user: string;
    project: string;
    minResponseChars?: number;
    includeSummaries?: boolean;
  }): Promise<{
    attempted: number;
    synced: number;
    skipped: number;
    errors: Array<{ id: string; error: string }>;
  }> {
    const minChars = opts.minResponseChars ?? 200;
    const pending = await this.storage.getUnsyncedInteractions(
      opts.user,
      opts.project,
    );
    const errors: Array<{ id: string; error: string }> = [];
    let synced = 0;
    let skipped = 0;

    for (const entry of pending) {
      if (
        !opts.includeSummaries &&
        entry.response.trim().length < minChars
      ) {
        skipped++;
        continue;
      }
      try {
        const { docId } = await this.resolveDocId(entry.user, entry.project);
        const clients = await this.getClients();
        if (!clients || !docId) {
          errors.push({
            id: entry.id,
            error: "Google client or doc binding unavailable",
          });
          continue;
        }
        const { appendInteractionEntry } = await this.gdocs();
        await appendInteractionEntry(clients, docId, entry);
        await this.storage.markDocSynced(entry.id);
        synced++;
      } catch (err) {
        errors.push({
          id: entry.id,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return {
      attempted: pending.length,
      synced,
      skipped,
      errors,
    };
  }

  private resetGoogleClients(): void {
    this.clients = null;
    this.clientsReady = null;
  }

  async getTodaySummary(user: string, project: string): Promise<{
    day: string;
    count: number;
    recap: string;
    source: string;
  }> {
    const tz = getDefaultTz();
    const day = DateTime.now().setZone(tz).toISODate() ?? "";
    const entries = await this.storage.getTodayInteractions(
      user,
      project,
      tz,
    );
    const { text, source } = await generateRecap(
      entries,
      user,
      project,
      day,
    );
    return { day, count: entries.length, recap: text, source };
  }

  async forceDailyRecap(opts: {
    user?: string;
    project?: string;
    force?: boolean;
  }): Promise<
    Array<{
      user: string;
      project: string;
      skipped: boolean;
      reason?: string;
      day?: string;
      source?: string;
    }>
  > {
    const tz = getDefaultTz();
    const day = DateTime.now().setZone(tz).toISODate() ?? "";
    const targets: Array<{ user: string; project: string }> = [];

    if (opts.user && opts.project) {
      targets.push({ user: opts.user, project: opts.project });
    } else {
      const keys = await this.storage.listBindingKeys();
      if (keys.length) targets.push(...keys);
      else {
        // No bindings: nothing to recap
        return [];
      }
    }

    const results: Array<{
      user: string;
      project: string;
      skipped: boolean;
      reason?: string;
      day?: string;
      source?: string;
    }> = [];

    for (const { user, project } of targets) {
      if (!opts.force) {
        const already = await this.storage.wasRecapWrittenToday(
          user,
          project,
          tz,
        );
        if (already) {
          results.push({
            user,
            project,
            skipped: true,
            reason: "already_written_today",
            day,
          });
          continue;
        }
      }

      const entries = await this.storage.getTodayInteractions(
        user,
        project,
        tz,
      );

      if (entries.length === 0) {
        results.push({
          user,
          project,
          skipped: true,
          reason: "no_entries_today",
          day,
        });
        continue;
      }

      const { text, source } = await generateRecap(
        entries,
        user,
        project,
        day,
      );

      try {
        const { docId } = await this.resolveDocId(user, project);
        const clients = await this.getClients();
        if (clients) {
          const { appendRecapEntry } = await this.gdocs();
          await appendRecapEntry(clients, docId, user, project, day, text);
        }
        await this.storage.markRecapWritten(user, project, tz);
        results.push({
          user,
          project,
          skipped: false,
          day,
          source,
        });
      } catch (err) {
        results.push({
          user,
          project,
          skipped: true,
          reason: err instanceof Error ? err.message : "recap_failed",
          day,
        });
      }
    }

    return results;
  }
}
