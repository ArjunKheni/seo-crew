// The local dashboard. It listens on this computer only, and every request for
// data or action must carry the random token printed at start.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { App } from "../app.ts";
import { obj, oneOf, opt, parse, str } from "../core/schema.ts";
import { errorText } from "../core/util.ts";
import { runCommand } from "../status/commands.ts";
import { dashboardData } from "./data.ts";

const commandSchema = obj({ action: oneOf(["publish", "reject"]), jobId: str({ min: 1, max: 120 }), revision: str({ min: 64, max: 64 }), reason: opt(str({ max: 600 })) });

async function body(req: IncomingMessage): Promise<unknown> {
  let text = "";
  for await (const chunk of req) { text += chunk; if (text.length > 10_000) throw new Error("request is too large"); }
  return JSON.parse(text);
}

export async function startDashboard(getApp: () => App, port: number): Promise<{ url: string; token: string; port: number; stop: () => Promise<void> }> {
  const token = randomBytes(24).toString("base64url");
  const here = dirname(fileURLToPath(import.meta.url));
  let actual = port;
  const server = createServer(async (req, res) => {
    const send = (status: number, type: string, content: string, extra: Record<string, string> = {}) => res.writeHead(status, { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "no-referrer", ...extra }).end(content);
    const json = (status: number, value: unknown) => send(status, "application/json", JSON.stringify(value));
    try {
      // A page on another website cannot reach this server by pointing its own name at 127.0.0.1.
      if (![`127.0.0.1:${actual}`, `localhost:${actual}`].includes(req.headers.host ?? "")) return json(403, { error: "unexpected host" });
      if (req.method === "GET" && req.url === "/") {
        const nonce = randomBytes(16).toString("base64");
        return send(200, "text/html; charset=utf-8", readFileSync(join(here, "page.html"), "utf8").replaceAll("__NONCE__", nonce),
          { "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` });
      }
      const given = Buffer.from(String(req.headers["x-seo-crew-token"] ?? ""));
      if (given.length !== token.length || !timingSafeEqual(given, Buffer.from(token))) return json(401, { error: "open the address printed in your terminal" });
      if (req.method === "GET" && req.url === "/api/status") return json(200, dashboardData(getApp()));
      if (req.method === "POST" && req.url === "/api/command") {
        if (req.headers["content-type"] !== "application/json") return json(415, { error: "expected JSON" });
        const c = parse(commandSchema, await body(req), "command");
        const r = runCommand(getApp(), { id: 0, action: c.action, job_id: c.jobId, revision: c.revision, reason: c.reason, via: "local dashboard" });
        return json(r.ok ? 200 : 409, r);
      }
      return json(404, { error: "not found" });
    } catch (e) { return json(400, { error: errorText(e) }); }
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(port, "127.0.0.1", resolve); });
  const address = server.address();
  actual = typeof address === "object" && address ? address.port : port;
  return { url: `http://127.0.0.1:${actual}/#${token}`, token, port: actual, stop: () => new Promise((r) => { server.close(() => r()); server.closeAllConnections(); }) };
}
