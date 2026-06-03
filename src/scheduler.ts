import cron from "node-cron";
import { DateTime } from "luxon";
import { getDefaultTz } from "./config.js";
import type { Storage } from "./storage.js";

export type RecapRunner = (opts: {
  user?: string;
  project?: string;
  force?: boolean;
}) => Promise<Array<{ user: string; project: string; skipped: boolean; reason?: string }>>;

export function startDailyRecapScheduler(
  _storage: Storage,
  runRecap: RecapRunner,
): cron.ScheduledTask {
  const tz = getDefaultTz();

  // 18:30 every day in DEFAULT_TZ
  const task = cron.schedule(
    "30 18 * * *",
    async () => {
      const now = DateTime.now().setZone(tz);
      console.error(
        `[doc-mcp] Daily recap tick ${now.toISO()} (${tz})`,
      );
      try {
        const results = await runRecap({});
        for (const r of results) {
          console.error(
            `[doc-mcp] Recap ${r.user}/${r.project}: ${r.skipped ? `skipped (${r.reason})` : "written"}`,
          );
        }
      } catch (err) {
        console.error("[doc-mcp] Daily recap failed:", err);
      }
    },
    { timezone: tz },
  );

  return task;
}
