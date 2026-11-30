// Read-only Google access. The credentials file path is configuration; its
// contents are read at call time, used to sign a token request, never logged.
import { createSign } from "node:crypto";
import { readFileSync } from "node:fs";

export async function serviceAccountToken(credentialsFile: string, scope: string, fetcher: typeof fetch, now: number): Promise<string> {
  const key = JSON.parse(readFileSync(credentialsFile, "utf8")) as { type?: string; client_email?: string; private_key?: string };
  if (key.type !== "service_account" || !key.client_email || !key.private_key) throw new Error("credentials file is not a Google service-account key");
  const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const iat = Math.floor(now / 1000);
  // The token endpoint is fixed here, not taken from the file.
  const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iss: key.client_email, scope, aud: "https://oauth2.googleapis.com/token", iat, exp: iat + 3600 })}`;
  const assertion = `${unsigned}.${createSign("RSA-SHA256").update(unsigned).sign(key.private_key).toString("base64url")}`;
  const res = await fetcher("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }), signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`Google token request failed with HTTP ${res.status}`);
  return ((await res.json()) as { access_token: string }).access_token;
}

export async function googlePost(url: string, token: string, body: unknown, fetcher: typeof fetch): Promise<any> {
  const res = await fetcher(url, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`${new URL(url).host} returned HTTP ${res.status}`);
  return res.json();
}
