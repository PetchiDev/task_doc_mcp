/**
 * One-time OAuth setup for Google Docs (user credentials).
 * Set GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, then run:
 *   npx tsx scripts/oauth-setup.ts
 */
import fs from "node:fs/promises";
import http from "node:http";
import { fileURLToPath } from "node:url";
import { URL } from "node:url";
import { google } from "googleapis";

const SCOPES = [
  "https://www.googleapis.com/auth/documents",
  "https://www.googleapis.com/auth/drive.file",
];

const PORT = Number(process.env.OAUTH_PORT ?? "3333");
const REDIRECT = `http://localhost:${PORT}/oauth2callback`;
const TOKEN_PATH =
  process.env.GOOGLE_OAUTH_TOKEN_PATH ??
  fileURLToPath(new URL("../token.json", import.meta.url));

async function main(): Promise<void> {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error(
      "Set GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET",
    );
  }

  const oauth2 = new google.auth.OAuth2(clientId, clientSecret, REDIRECT);
  const authUrl = oauth2.generateAuthUrl({
    access_type: "offline",
    scope: SCOPES,
    prompt: "consent",
  });

  console.log("Open this URL in your browser:\n", authUrl);

  const code = await new Promise<string>((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const url = new URL(req.url ?? "/", REDIRECT);
        if (url.pathname !== "/oauth2callback") {
          res.writeHead(404);
          res.end();
          return;
        }
        const c = url.searchParams.get("code");
        if (!c) {
          res.writeHead(400);
          res.end("Missing code");
          reject(new Error("No code in callback"));
          server.close();
          return;
        }
        res.writeHead(200, { "Content-Type": "text/html" });
        res.end("<h1>Authorized. You can close this tab.</h1>");
        resolve(c);
        server.close();
      } catch (e) {
        reject(e);
      }
    });
    server.listen(PORT, () => {
      console.log(`Listening on ${REDIRECT}`);
    });
  });

  const { tokens } = await oauth2.getToken(code);
  await fs.writeFile(TOKEN_PATH, JSON.stringify(tokens, null, 2));
  console.log(`Saved token to ${TOKEN_PATH}`);
  console.log("Set GOOGLE_OAUTH_TOKEN_PATH to this file in your environment.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
