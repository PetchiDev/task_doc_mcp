# Doc MCP

MCP server for Cursor (and other MCP hosts) that:

- Logs IDE **prompt + AI response** pairs to local JSON storage (survives restarts)
- Appends compact entries to a **Google Doc** per `user` + `project`
- Runs a **daily recap at 6:30 PM IST** (`Asia/Kolkata`) and appends it to the doc
- Exposes tools for manual logging, summaries, and forced recaps

## Requirements

- Node.js 20+
- Google Cloud project with **Google Docs API** and **Google Drive API** enabled
- Either a **service account** (recommended for automation) or **OAuth** desktop credentials

## Quick start (Windows)

```powershell
cd Doc_mcp
npm install
npm run build
copy .env.example .env
# Edit .env with your Google credentials path
npm run smoke
npm test
```

## MCP tools

| Tool | Description |
|------|-------------|
| `log_interaction` | Store `{user, project, prompt, response, email?, timestamp?}` and append to doc |
| `get_today_summary` | Return today's recap text (no doc write) |
| `force_daily_recap` | Generate + append recap; idempotent per day unless `force: true` |
| `set_doc` | Bind `{user, project, docId, email?}` when you already have a doc |

If no doc is bound, the server **auto-creates** a doc titled `user-project` when Google credentials are configured.

## Cursor `mcp.json` example

Add to your Cursor MCP config (user or project level):

```json
{
  "mcpServers": {
    "doc-mcp": {
      "command": "node",
      "args": ["C:\\Users\\petchiappan.p\\Doc_mcp\\dist\\index.js"],
      "env": {
        "DOC_MCP_DATA_DIR": "C:\\Users\\petchiappan.p\\Doc_mcp\\data",
        "DEFAULT_TZ": "Asia/Kolkata",
        "GOOGLE_APPLICATION_CREDENTIALS": "C:\\Users\\petchiappan.p\\Doc_mcp\\credentials\\service-account.json",
        "GOOGLE_SHARE_EMAIL": "you@example.com"
      }
    }
  }
}
```

For development without building:

```json
{
  "mcpServers": {
    "doc-mcp": {
      "command": "npx",
      "args": ["tsx", "C:\\Users\\petchiappan.p\\Doc_mcp\\src\\index.ts"],
      "env": {
        "DOC_MCP_DATA_DIR": "C:\\Users\\petchiappan.p\\Doc_mcp\\data",
        "DEFAULT_TZ": "Asia/Kolkata",
        "GOOGLE_APPLICATION_CREDENTIALS": "C:\\Users\\petchiappan.p\\Doc_mcp\\credentials\\service-account.json"
      }
    }
  }
}
```

Restart Cursor after changing MCP config.

## Environment variables

| Variable | Default | Purpose |
|----------|---------|---------|
| `DOC_MCP_DATA_DIR` | `./data` | Local JSON storage directory |
| `DEFAULT_TZ` | `Asia/Kolkata` | Timezone for “today” and 18:30 scheduler |
| `GOOGLE_APPLICATION_CREDENTIALS` | — | Path to service account JSON |
| `GOOGLE_OAUTH_TOKEN_PATH` | — | Path to OAuth token JSON (alternative) |
| `GOOGLE_OAUTH_CLIENT_ID` | — | Required for OAuth setup script |
| `GOOGLE_OAUTH_CLIENT_SECRET` | — | Required for OAuth setup script |
| `GOOGLE_SHARE_EMAIL` | — | Share auto-created docs with this user |
| `GROQ_API_KEY` | — | Optional LLM recap (Groq OpenAI-compatible API; tried first) |
| `GROQ_MODEL` | `llama-3.3-70b-versatile` | Groq model id |
| `GROQ_API_BASE_URL` | Groq chat completions URL | Override Groq endpoint |
| `OPENAI_API_KEY` | — | Optional LLM recap |
| `ANTHROPIC_API_KEY` | — | Optional LLM recap |
| `DOC_PROMPT_MAX_CHARS` | `50000` | Max prompt chars in doc (`0` = no limit) |
| `DOC_RESPONSE_MAX_CHARS` | `100000` | Max response chars in doc (`0` = no limit) |

Copy `.env.example` to `.env` for local runs. MCP `env` in `mcp.json` overrides for the server process.

## Google setup

### Option A: Service account (recommended)

1. [Google Cloud Console](https://console.cloud.google.com/) → create/select project.
2. Enable **Google Docs API** and **Google Drive API**.
3. IAM → Service Accounts → Create → Keys → JSON → save as `credentials/service-account.json`.
4. Set `GOOGLE_APPLICATION_CREDENTIALS` to that path.
5. **Share each doc** with the service account email (`...@...iam.gserviceaccount.com`) as Editor, **or** let the server auto-create docs (service account owns them).
6. Optional: set `GOOGLE_SHARE_EMAIL` so new docs are shared with your Google account (needs Drive permission scope).

### Option B: OAuth (personal Google account)

1. APIs & Services → Credentials → **OAuth client ID** (Desktop app).
2. Set env vars `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET`.
3. Run:

   ```powershell
   $env:GOOGLE_OAUTH_CLIENT_ID="..."
   $env:GOOGLE_OAUTH_CLIENT_SECRET="..."
   npx tsx scripts/oauth-setup.ts
   ```

4. Set `GOOGLE_OAUTH_TOKEN_PATH=./token.json` in MCP env.

## Daily recap scheduler

- Cron: `30 18 * * *` in `DEFAULT_TZ` (6:30 PM IST by default).
- Processes all known `user`+`project` bindings.
- **Idempotent**: skips if recap for that pair was already written today (`data/recap-state.json`).
- Use `force_daily_recap` with `force: true` to regenerate.

## Summarization

1. If `GROQ_API_KEY` is set → Groq chat recap (OpenAI-compatible endpoint).
2. Else if `OPENAI_API_KEY` → OpenAI chat recap.
3. Else if `ANTHROPIC_API_KEY` → Anthropic recap.
4. Else → heuristic summary (topic keywords + compact timeline).

Logging still works without any LLM keys.

## Data layout

```
data/
  interactions.json   # all log entries
  bindings.json       # user+project → docId
  recap-state.json    # last recap date per binding (idempotency)
```

## Auto-logging from Cursor (included)

This repo ships a **project hook** at `.cursor/hooks.json`. On each agent `stop` event it:

1. Reads the conversation transcript path from the hook payload
2. Extracts the latest user prompt + assistant reply
3. Calls the same `logInteraction` pipeline (local JSON + Google Doc append)

Set identity env vars in your **user-level** Cursor MCP config (or Windows user env):

| Variable | Example | Purpose |
|----------|---------|---------|
| `DOC_MCP_USER` | `petchiappan` | Doc title prefix / storage key |
| `DOC_MCP_PROJECT` | `Doc_mcp` | Project name (defaults to workspace folder name) |
| `GOOGLE_SHARE_EMAIL` | `you@gmail.com` | Share auto-created docs |

After `npm run build`, open this project in Cursor — the hook runs automatically when an agent turn completes.

Manual tool call (optional):

```json
{
  "user": "petchiappan",
  "project": "Doc_mcp",
  "prompt": "Implement MCP logging",
  "response": "Created doc-mcp server with ..."
}
```

## Scripts

| Command | Description |
|---------|-------------|
| `npm run build` | Compile TypeScript |
| `npm start` | Run compiled MCP server (stdio) |
| `npm run dev` | Run via `tsx` |
| `npm run smoke` | Offline smoke test |
| `npm test` | Unit tests |

## Troubleshooting

- **Doc append fails**: verify API enabled, credentials path, and doc shared with service account.
- **No recap at 6:30**: MCP host must keep the server process running; scheduler runs inside the server.
- **Duplicate recaps**: should not happen without `force: true`; check `recap-state.json`.
