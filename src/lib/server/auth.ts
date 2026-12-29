import "server-only";
import { cookies } from "next/headers";
import { scrypt as _scrypt, createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { vals } from "./db";
import { SESSION_COOKIE, SESSION_DAYS, signSession, verifySession } from "../session";

const scrypt = promisify(_scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
const PW_KEY = "auth:password";
const VER_KEY = "auth:version";

export async function hashPassword(pw: string) {
  const salt = randomBytes(16);
  const hash = await scrypt(pw, salt, 64);
  return `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`;
}

async function checkPassword(pw: string, stored: string) {
  const [, salt, hash] = stored.split("$");
  const want = Buffer.from(hash, "base64");
  const got = await scrypt(pw, Buffer.from(salt, "base64"), want.length);
  return timingSafeEqual(want, got);
}

export async function setPassword(pw: string) {
  await vals.set(PW_KEY, await hashPassword(pw));
}

async function sessionVersion() {
  return Number((await vals.get(VER_KEY)) || 0);
}

/** Signs out every device. */
export async function bumpSessionVersion() {
  await vals.add(VER_KEY);
}

/** Login attempts per IP and overall, to make guessing hopeless. */
async function rateLimit(ip: string) {
  const [perIp, all] = await Promise.all([vals.get(`auth:fail:${ip}`), vals.get("auth:fail:all")]);
  return Number(perIp || 0) >= 8 || Number(all || 0) >= 40;
}
async function recordFailure(ip: string) {
  await Promise.all([vals.add(`auth:fail:${ip}`, 15 * 60), vals.add("auth:fail:all", 60 * 60)]);
}

export async function login(email: string, password: string, ip: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const allowed = (process.env.ALLOWED_EMAIL || "").trim().toLowerCase();
  if (await rateLimit(ip)) return { ok: false, error: "Too many attempts. Try again in 15 minutes." };
  const stored = await vals.get(PW_KEY);
  const emailOk = !!allowed && email.trim().toLowerCase() === allowed;
  const pwOk = !!stored && (await checkPassword(password, stored));
  if (emailOk && !stored) return { ok: false, error: "No password is set yet. Open your private link to choose one." };
  if (!emailOk || !pwOk) {
    await recordFailure(ip);
    return { ok: false, error: "That email and password don't match." };
  }
  await issueSession();
  return { ok: true };
}

export async function issueSession() {
  const email = (process.env.ALLOWED_EMAIL || "").trim().toLowerCase();
  const token = await signSession({ email, ver: await sessionVersion(), exp: Date.now() + SESSION_DAYS * 864e5 });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: SESSION_DAYS * 86400,
  });
}

export async function logout() {
  (await cookies()).delete(SESSION_COOKIE);
}

/** Full check for API routes: signature, expiry, email and session version. */
export async function requireSession() {
  const s = await verifySession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!s) return null;
  if (s.ver !== (await sessionVersion())) return null;
  return s;
}

/** #631: the move off Upstash could not bring the password along; until he sets one, nobody may sign out (nothing could let him back in). */
export async function hasPassword() {
  return !!(await vals.get(PW_KEY));
}

/** The first password, only while none is stored. False = one was already there. */
export async function setFirstPassword(pw: string) {
  return vals.set(PW_KEY, await hashPassword(pw), { nx: true });
}

// #631: a private link to choose the first password from a signed-out phone. Only the code's hash is stored; it lasts an
// hour, works once, and only while no password is stored.
const linkKey = (code: string) => `auth:link:${createHash("sha256").update(code).digest("hex")}`;

/** A new code for the link (scripts/password-link.ts). null = a password exists, so there is nothing to open. */
export async function newPasswordCode(seconds = 60 * 60) {
  if (await hasPassword()) return null;
  const code = randomBytes(32).toString("base64url");
  await vals.set(linkKey(code), "1", { ex: seconds });
  return code;
}

export async function setPasswordByLink(code: string, next: string, ip: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (next.length < 12) return { ok: false, error: "Use at least 12 characters." };
  if (await hasPassword()) return { ok: false, error: "A password is already set. Sign in with it." };
  if (!code || !(await vals.take(linkKey(code)))) {
    if (await rateLimit(ip)) return { ok: false, error: "Too many attempts. Try again in 15 minutes." };
    await recordFailure(ip);
    return { ok: false, error: "This link has expired or was already used. Ask Maya for a new one." };
  }
  if (!(await setFirstPassword(next))) return { ok: false, error: "A password is already set. Sign in with it." };
  await bumpSessionVersion(); // other devices sign in again with it
  await vals.del(`auth:fail:${ip}`); // his earlier tries with the lost password don't count against him
  await issueSession();
  return { ok: true };
}

export async function verifyPassword(pw: string) {
  const stored = await vals.get(PW_KEY);
  return !!stored && checkPassword(pw, stored);
}
