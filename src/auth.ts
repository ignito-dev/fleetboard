import { createHash, randomBytes, randomInt, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { IncomingMessage, ServerResponse } from "node:http";
import { HUB_PATH, readStore, savePrivate, type Store } from "./store.ts";

const derive = promisify(scrypt);
const random = () => randomBytes(32).toString("base64url");
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const minute = 60_000;
const ownerAge = 30 * 86400;
const displayAge = 400 * 86400;
const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const code = () => Array.from({ length: 8 }, () => alphabet[randomInt(alphabet.length)]).join("");

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function field(data: Record<string, unknown>, key: string, max = 80) {
  const value = data[key];
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new HttpError(400, "Enter a valid " + key + ".");
  }
  return value.trim();
}

async function passwordHash(password: unknown) {
  if (typeof password !== "string" || password.trim().length < 10 || password.length > 256) {
    throw new HttpError(400, "Choose a password between 10 and 256 characters.");
  }
  const salt = random();
  const key = await derive(password, salt, 64) as Buffer;
  return salt + ":" + key.toString("hex");
}

export async function changePassword(password: string, path = HUB_PATH) {
  const hash = await passwordHash(password);
  savePrivate(path, { ...readStore(path), password: hash, sessions: [] });
}

function cookie(req: IncomingMessage, key: string) {
  const value = req.headers.cookie?.split(/;\s*/).find(item => item.startsWith(key + "="));
  return value ? digest(value.slice(key.length + 1)) : "";
}

function issue(res: ServerResponse, key: string, seconds: number) {
  const token = random();
  res.setHeader("Set-Cookie", key + "=" + token + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" + seconds +
    (res.req.headers.origin?.startsWith("https://") ? "; Secure" : ""));
  return digest(token);
}

export function owner(req: IncomingMessage, store: Store) {
  const hash = cookie(req, "fb_owner");
  return store.sessions.some(s => s.hash === hash && s.expires > Date.now());
}

export function display(req: IncomingMessage, store: Store) {
  const hash = cookie(req, "fb_display");
  return store.displays.find(d => d.hash === hash);
}

export function requireOwner(req: IncomingMessage, store: Store) {
  if (!owner(req, store)) throw new HttpError(401, "Please sign in as the owner.");
}

export function createAuth(path = HUB_PATH) {
  const configured = !!readStore(path).password;
  const setup = configured ? null : code();
  let shortcut = configured ? random() : null;
  const expires = Date.now() + 10 * minute;
  const pending = new Map<string, { hash: string; expires: number }>();
  const attempts = new Map<string, { count: number; until: number }>();

  function limit(req: IncomingMessage, operation: string, max = 5) {
    const now = Date.now();
    for (const [key, a] of attempts) if (a.until <= now) attempts.delete(key);
    const key = operation + req.socket.remoteAddress;
    const a = attempts.get(key) ?? { count: 0, until: now + minute };
    if (a.count >= max) throw new HttpError(429, "Too many attempts. Try again in a minute.");
    a.count++;
    attempts.set(key, a);
    return () => attempts.delete(key);
  }

  function link(store: Store, hash: string, name: string) {
    store.displays.push({ id: randomUUID(), name, hash, lastSeen: Date.now() });
    savePrivate(path, store);
  }

  async function post(route: string, req: IncomingMessage, res: ServerResponse, body: Record<string, unknown>) {
    let store = readStore(path);
    if (route === "/api/session" || route === "/api/setup" || route === "/api/link/password") {
      const displayName = route === "/api/link/password" ? field(body, "name") : null;
      const reset = limit(req, "password");
      if (route === "/api/setup") {
        if (!setup || store.password || body.code !== setup) throw new HttpError(403, "Check the setup code in the hub terminal.");
        const password = await passwordHash(body.password);
        store = readStore(path);
        if (store.password) throw new HttpError(409, "Already set up. Sign in instead.");
        store.password = password;
      } else {
        const saved = store.password;
        const [salt, key] = saved?.split(":") ?? [];
        if (!salt || !key || typeof body.password !== "string" ||
            !timingSafeEqual(await derive(body.password, salt, 64) as Buffer, Buffer.from(key, "hex"))) {
          throw new HttpError(401, "Incorrect password.");
        }
        store = readStore(path);
        if (saved !== store.password) throw new HttpError(401, "Password changed. Sign in again.");
      }
      reset();
      if (displayName !== null) {
        if (display(req, store)) return {};
        // Retire any TV code this browser requested before switching to direct sign-in.
        const oldHash = cookie(req, "fb_display");
        for (const [id, p] of pending) if (p.hash === oldHash) pending.delete(id);
        link(store, issue(res, "fb_display", displayAge), displayName);
        return {};
      }
      store.sessions = store.sessions.filter(s => s.expires > Date.now()).slice(-31);
      store.sessions.push({ hash: issue(res, "fb_owner", ownerAge), expires: Date.now() + ownerAge * 1000 });
      savePrivate(path, store);
      return {};
    }

    if (route === "/api/logout") {
      requireOwner(req, store);
      const hash = cookie(req, "fb_owner");
      store.sessions = store.sessions.filter(s => s.hash !== hash);
      savePrivate(path, store);
      issue(res, "fb_owner", 0);
      return {};
    }

    for (const [id, p] of pending) if (p.expires <= Date.now()) pending.delete(id);
    if (route === "/api/link/start") {
      if (display(req, store) || owner(req, store)) return { linked: true };
      const hash = cookie(req, "fb_display");
      for (const [code, p] of pending) if (p.hash === hash) return { code, expires: p.expires };
      limit(req, "start", 30);
      if (pending.size >= 512) throw new HttpError(429, "Too many pending displays.");
      let id = code();
      while (pending.has(id)) id = code();
      const expires = Date.now() + 10 * minute;
      pending.set(id, { hash: issue(res, "fb_display", displayAge), expires });
      return { code: id, expires };
    }
    if (route === "/api/link/approve") {
      requireOwner(req, store);
      const reset = limit(req, "code");
      const id = field(body, "code").toUpperCase().replace(/[ -]/g, "");
      const p = pending.get(id);
      if (!p) throw new HttpError(400, "Code expired or incorrect. Check the display.");
      link(store, p.hash, field(body, "name"));
      pending.delete(id);
      reset();
      return {};
    }
    if (route === "/api/link/redeem") {
      limit(req, "shortcut");
      if (!shortcut || Date.now() >= expires || body.token !== shortcut) {
        throw new HttpError(400, "This one-time link has expired or already been used.");
      }
      shortcut = null;
      if (!display(req, store)) link(store, issue(res, "fb_display", displayAge), "Local display");
      return {};
    }
    throw new HttpError(404, "Unknown route.");
  }

  function status(req: IncomingMessage) {
    const store = readStore(path);
    const hash = cookie(req, "fb_display");
    return {
      setup: !store.password,
      owner: owner(req, store),
      linked: !!display(req, store),
      pending: [...pending.values()].some(p => p.hash === hash && p.expires > Date.now()),
    };
  }
  return { post, status, setup, shortcut };
}
