import fs from "node:fs/promises";
import path from "node:path";
import { DateTime } from "luxon";
import { getDataDir, getDefaultTz } from "./config.js";
import type {
  DocBinding,
  InteractionEntry,
  RecapState,
} from "./types.js";
import { bindingKey, projectsMatch } from "./types.js";
import { newId } from "./util.js";

async function ensureDir(dir: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
}

async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    const raw = await fs.readFile(file, "utf8");
    return JSON.parse(raw) as T;
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return fallback;
    throw err;
  }
}

async function writeJson(file: string, data: unknown): Promise<void> {
  await ensureDir(path.dirname(file));
  await fs.writeFile(file, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

export class Storage {
  private readonly dataDir: string;
  private readonly interactionsFile: string;
  private readonly bindingsFile: string;
  private readonly recapStateFile: string;

  constructor(dataDir = getDataDir()) {
    this.dataDir = dataDir;
    this.interactionsFile = path.join(dataDir, "interactions.json");
    this.bindingsFile = path.join(dataDir, "bindings.json");
    this.recapStateFile = path.join(dataDir, "recap-state.json");
  }

  async init(): Promise<void> {
    await ensureDir(this.dataDir);
    await readJson<InteractionEntry[]>(this.interactionsFile, []);
    await readJson<DocBinding[]>(this.bindingsFile, []);
    await readJson<RecapState>(this.recapStateFile, { lastRecapByKey: {} });
  }

  private async loadInteractions(): Promise<InteractionEntry[]> {
    return readJson<InteractionEntry[]>(this.interactionsFile, []);
  }

  private async saveInteractions(entries: InteractionEntry[]): Promise<void> {
    await writeJson(this.interactionsFile, entries);
  }

  async markDocSynced(id: string): Promise<void> {
    const all = await this.loadInteractions();
    const idx = all.findIndex((e) => e.id === id);
    if (idx < 0) return;
    all[idx] = { ...all[idx], docSynced: true };
    await this.saveInteractions(all);
  }

  async getUnsyncedInteractions(
    user: string,
    project: string,
  ): Promise<InteractionEntry[]> {
    const all = await this.loadInteractions();
    return all.filter(
      (e) =>
        e.user === user &&
        projectsMatch(e.project, project) &&
        e.docSynced !== true,
    );
  }

  async addInteraction(
    input: Omit<InteractionEntry, "id" | "timestamp"> & {
      id?: string;
      timestamp?: string;
    },
  ): Promise<InteractionEntry> {
    const entry: InteractionEntry = {
      id: input.id ?? newId(),
      user: input.user,
      project: input.project,
      email: input.email,
      prompt: input.prompt,
      response: input.response,
      timestamp: input.timestamp ?? new Date().toISOString(),
      fileChanges: input.fileChanges,
      workSummary: input.workSummary,
      workSummarySource: input.workSummarySource,
    };
    const all = await this.loadInteractions();
    all.push(entry);
    await this.saveInteractions(all);
    return entry;
  }

  async getInteractionsForDay(
    user: string,
    project: string,
    day: string,
    tz = getDefaultTz(),
  ): Promise<InteractionEntry[]> {
    const all = await this.loadInteractions();
    return all.filter((e) => {
      if (e.user !== user || !projectsMatch(e.project, project)) return false;
      const localDay = DateTime.fromISO(e.timestamp, { zone: "utc" })
        .setZone(tz)
        .toISODate();
      return localDay === day;
    });
  }

  async getTodayInteractions(
    user: string,
    project: string,
    tz = getDefaultTz(),
  ): Promise<InteractionEntry[]> {
    const today = DateTime.now().setZone(tz).toISODate();
    if (!today) return [];
    return this.getInteractionsForDay(user, project, today, tz);
  }

  async listBindingKeys(): Promise<Array<{ user: string; project: string }>> {
    const bindings = await readJson<DocBinding[]>(this.bindingsFile, []);
    return bindings.map((b) => ({ user: b.user, project: b.project }));
  }

  async getBinding(
    user: string,
    project: string,
  ): Promise<DocBinding | null> {
    const bindings = await readJson<DocBinding[]>(this.bindingsFile, []);
    return (
      bindings.find(
        (b) => b.user === user && projectsMatch(b.project, project),
      ) ?? null
    );
  }

  async setBinding(binding: Omit<DocBinding, "createdAt" | "updatedAt"> & {
    createdAt?: string;
    updatedAt?: string;
  }): Promise<DocBinding> {
    const now = new Date().toISOString();
    const bindings = await readJson<DocBinding[]>(this.bindingsFile, []);
    const idx = bindings.findIndex(
      (b) =>
        b.user === binding.user && projectsMatch(b.project, binding.project),
    );
    const record: DocBinding = {
      user: binding.user,
      project: binding.project,
      docId: binding.docId,
      email: binding.email,
      createdAt:
        idx >= 0 ? bindings[idx].createdAt : (binding.createdAt ?? now),
      updatedAt: now,
    };
    if (idx >= 0) bindings[idx] = record;
    else bindings.push(record);
    await writeJson(this.bindingsFile, bindings);
    return record;
  }

  async getRecapState(): Promise<RecapState> {
    return readJson<RecapState>(this.recapStateFile, { lastRecapByKey: {} });
  }

  async wasRecapWrittenToday(
    user: string,
    project: string,
    tz = getDefaultTz(),
  ): Promise<boolean> {
    const state = await this.getRecapState();
    const today = DateTime.now().setZone(tz).toISODate();
    if (!today) return false;
    const key = bindingKey(user, project);
    return state.lastRecapByKey[key] === today;
  }

  async markRecapWritten(
    user: string,
    project: string,
    tz = getDefaultTz(),
  ): Promise<void> {
    const today = DateTime.now().setZone(tz).toISODate();
    if (!today) return;
    const state = await this.getRecapState();
    const key = bindingKey(user, project);
    state.lastRecapByKey[key] = today;
    await writeJson(this.recapStateFile, state);
  }
}
