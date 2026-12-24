import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { randomHex } from "./crypto.ts";
import type { Env } from "./index.ts";

const CHALLENGE_TTL = 5 * 60_000;
const OWNER_ID = new TextEncoder().encode("duitlog-single-owner");

const all = async (env: Env, sql: string, ...args: unknown[]) =>
  (await env.DB.prepare(sql).bind(...args).all<any>()).results;
const run = (env: Env, sql: string, ...args: unknown[]) => env.DB.prepare(sql).bind(...args).run();

function toB64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function fromB64(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const buf = new ArrayBuffer(bin.length);
  const out = new Uint8Array(buf);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function hasPasskeys(env: Env): Promise<boolean> {
  const rows = await all(env, "SELECT COUNT(*) AS cnt FROM passkeys");
  return Number(rows[0]?.cnt ?? 0) > 0;
}

export async function listPasskeys(env: Env) {
  return all(env, "SELECT id, label, created_at FROM passkeys ORDER BY created_at DESC");
}

export async function deletePasskey(env: Env, id: string): Promise<boolean> {
  const res = await run(env, "DELETE FROM passkeys WHERE id = ?", id);
  return (res.meta?.changes ?? 0) > 0;
}

async function saveChallenge(env: Env, challenge: string, kind: "register" | "login"): Promise<string> {
  const id = randomHex(16);
  const now = Date.now();
  await run(env, "DELETE FROM webauthn_challenges WHERE expires_at < ?", now);
  await run(
    env,
    "INSERT INTO webauthn_challenges (id, challenge, kind, expires_at) VALUES (?, ?, ?, ?)",
    id,
    challenge,
    kind,
    now + CHALLENGE_TTL
  );
  return id;
}

async function consumeChallenge(env: Env, id: string, kind: "register" | "login"): Promise<string | null> {
  const rows = await all(
    env,
    "SELECT challenge, expires_at FROM webauthn_challenges WHERE id = ? AND kind = ?",
    id,
    kind
  );
  await run(env, "DELETE FROM webauthn_challenges WHERE id = ?", id);
  const row = rows[0];
  if (!row || Number(row.expires_at) < Date.now()) return null;
  return row.challenge;
}

export async function startPasskeyRegister(env: Env, request: Request) {
  const url = new URL(request.url);
  const existing = await all(env, "SELECT id, transports FROM passkeys");
  const options = await generateRegistrationOptions({
    rpName: "DuitLog",
    rpID: url.hostname,
    userID: OWNER_ID,
    userName: "owner",
    userDisplayName: "DuitLog Owner",
    attestationType: "none",
    excludeCredentials: existing.map((p) => ({
      id: p.id,
      transports: p.transports ? JSON.parse(p.transports) : undefined,
    })),
    authenticatorSelection: {
      residentKey: "preferred",
      userVerification: "required",
    },
  });
  const challengeId = await saveChallenge(env, options.challenge, "register");
  return { challengeId, options };
}

export async function finishPasskeyRegister(
  env: Env,
  request: Request,
  challengeId: string,
  response: any,
  label: string
) {
  const url = new URL(request.url);
  const expectedChallenge = await consumeChallenge(env, challengeId, "register");
  if (!expectedChallenge) return { ok: false as const, error: "Passkey challenge expired" };

  const verification = await verifyRegistrationResponse({
    response,
    expectedChallenge,
    expectedOrigin: url.origin,
    expectedRPID: url.hostname,
    requireUserVerification: true,
  });

  if (!verification.verified || !verification.registrationInfo) {
    return { ok: false as const, error: "Passkey verification failed" };
  }

  const { credential } = verification.registrationInfo;
  const cleanLabel = label.trim().slice(0, 60) || "iPhone / Mac Passkey";
  await run(
    env,
    "INSERT INTO passkeys (id, public_key, counter, transports, label, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    credential.id,
    toB64(credential.publicKey),
    credential.counter,
    credential.transports ? JSON.stringify(credential.transports) : null,
    cleanLabel,
    Date.now()
  );
  return { ok: true as const, id: credential.id, label: cleanLabel };
}

export async function startPasskeyLogin(env: Env, request: Request) {
  const url = new URL(request.url);
  const creds = await all(env, "SELECT id, transports FROM passkeys");
  if (!creds.length) return null;
  const options = await generateAuthenticationOptions({
    rpID: url.hostname,
    userVerification: "required",
    allowCredentials: creds.map((p) => ({
      id: p.id,
      transports: p.transports ? JSON.parse(p.transports) : undefined,
    })),
  });
  const challengeId = await saveChallenge(env, options.challenge, "login");
  return { challengeId, options };
}

export async function finishPasskeyLogin(
  env: Env,
  request: Request,
  challengeId: string,
  response: any
) {
  const url = new URL(request.url);
  const expectedChallenge = await consumeChallenge(env, challengeId, "login");
  if (!expectedChallenge) return { ok: false as const, error: "Passkey challenge expired" };

  const credId = typeof response?.id === "string" ? response.id : "";
  const rows = await all(env, "SELECT * FROM passkeys WHERE id = ?", credId);
  const stored = rows[0];
  if (!stored) return { ok: false as const, error: "Unknown passkey" };

  const verification = await verifyAuthenticationResponse({
    response,
    expectedChallenge,
    expectedOrigin: url.origin,
    expectedRPID: url.hostname,
    credential: {
      id: stored.id,
      publicKey: fromB64(stored.public_key),
      counter: Number(stored.counter),
      transports: stored.transports ? JSON.parse(stored.transports) : undefined,
    },
    requireUserVerification: true,
  });

  if (!verification.verified) return { ok: false as const, error: "Passkey authentication failed" };

  await run(
    env,
    "UPDATE passkeys SET counter = ? WHERE id = ?",
    verification.authenticationInfo.newCounter,
    stored.id
  );
  return { ok: true as const, id: stored.id };
}
