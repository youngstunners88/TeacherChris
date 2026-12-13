const roomPattern = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/;
const noStore = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};
const encoder = new TextEncoder();
const decoder = new TextDecoder();

async function readGrant(token, env, room, purpose) {
  if (!env.REPLAY_SIGNING_KEY || typeof token !== "string" || !/^[\w-]{1,250}\.[a-f\d]{64}$/.test(token)) return;
  const [body, signature] = token.split(".");
  try {
    const key = await crypto.subtle.importKey("raw", encoder.encode(env.REPLAY_SIGNING_KEY),
      { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    const valid = await crypto.subtle.verify("HMAC", key,
      Uint8Array.from(signature.match(/../g), hex => parseInt(hex, 16)), encoder.encode(body));
    if (!valid) return;
    const claim = JSON.parse(decoder.decode(Uint8Array.from(atob(body.replace(/-/g, "+").replace(/_/g, "/")), x => x.charCodeAt(0))));
    if (claim.room === room && claim.purpose === purpose && Number.isSafeInteger(claim.exp)) return claim;
  } catch { /* Invalid grants have no permissions. */ }
}

const playerScript = `
const message = document.querySelector('[role=status]');
const video = document.querySelector('video');
const token = location.hash.slice(1);
if (token) history.replaceState(null, '', location.pathname);
async function open() {
  if (token) {
    const result = await fetch(location.pathname + '/access', {method: 'POST', headers: {Authorization: 'Bearer ' + token}});
    if (!result.ok) throw Error();
  }
  const probe = await fetch(location.pathname + '/video', {method: 'HEAD'});
  if (!probe.ok) throw Error();
  video.src = location.pathname + '/video';
  video.hidden = false;
  message.textContent = '';
}
open().catch(() => { message.textContent = 'This replay is unavailable or has expired.'; });
`;

function player() {
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>Class replay</title>
    <h1>Class replay</h1><p role="status">Opening replay…</p>
    <video hidden controls playsinline preload="metadata" width="800" style="max-width:100%"></video>
    <script type="module" src="/player.js"></script></html>`, { headers: {
    ...noStore, "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; media-src 'self'; frame-ancestors 'none'; base-uri 'none'",
  } });
}

function partial(request, total) {
  const range = request.headers.get("Range");
  if (!range) return;
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match || (!match[1] && !match[2]) || !total) return null;
  const first = match[1] ? Number(match[1]) : Math.max(total - Number(match[2]), 0);
  const last = match[1] && match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first > last) return null;
  return { offset: first, length: last - first + 1 };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const [, kind, room, action, ...extra] = url.pathname.split("/");
    const response = (status, headers = {}) => new Response(null, { status, headers: { ...noStore, ...headers } });
    if (url.pathname === "/player.js" && request.method === "GET") {
      return new Response(playerScript, { headers: { ...noStore, "Content-Type": "text/javascript" } });
    }
    if (kind === "recap" && roomPattern.test(room) && !action && !extra.length && request.method === "POST") {
      return deliverRecap(request, env, room, response);
    }
    if (kind !== "replay" || !roomPattern.test(room) || extra.length) return response(404);
    if (!action && request.method === "GET") return player();
    const auth = request.headers.get("Authorization")?.match(/^Bearer (.+)$/)?.[1];
    const key = `recording/${room}.webm`;
    const origin = request.headers.get("Origin");
    const cors = origin === env.CLASSROOM_ORIGIN ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {};
    const method = request.method;
    if (action === "upload" && Object.keys(cors).length) {
      if (method === "OPTIONS") return response(204, { ...cors, "Access-Control-Allow-Methods": "PUT",
        "Access-Control-Allow-Headers": "Authorization, Content-Type" });
      if (method !== "PUT") return response(405, cors);
      const grant = await readGrant(auth, env, room, "upload");
      if (!grant || grant.exp <= Date.now()) return response(403, cors);
      const size = Number(request.headers.get("Content-Length"));
      if (!Number.isSafeInteger(size) || size <= 0 || size > 90 * 1024 ** 2 || request.headers.get("Content-Type") !== "video/webm") return response(413, cors);
      const stored = await env.RECORDINGS.put(key, request.body, {
        onlyIf: { etagDoesNotMatch: "*" }, httpMetadata: { contentType: "video/webm" },
        customMetadata: { expiresAt: String(grant.exp) },
      });
      if (stored) return response(201, cors);
      const previous = await env.RECORDINGS.head(key);
      return response(previous?.size === size && previous.customMetadata?.expiresAt === String(grant.exp) ? 200 : 409, cors);
    }
    const path = `/replay/${room}`;
    const cookieName = `tc_replay_${room}`;
    if (action === "access" && method === "POST") {
      const grant = await readGrant(auth, env, room, "view");
      if (!grant || grant.exp <= Date.now()) return response(403);
      return response(204, { "Set-Cookie": `${cookieName}=${auth}; Path=${path}; HttpOnly; Secure; SameSite=Strict; Max-Age=${Math.ceil((grant.exp - Date.now()) / 1000)}` });
    }
    if (action !== "video" || !["GET", "HEAD"].includes(method)) return response(404);
    const token = request.headers.get("Cookie")?.split(/;\s*/).find(value => value.startsWith(cookieName + "="))?.slice(cookieName.length + 1);
    const grant = await readGrant(token, env, room, "view");
    if (!grant) return response(403);
    const object = await env.RECORDINGS.head(key);
    if (!object) return response(404);
    const expiresAt = Number(object.customMetadata?.expiresAt);
    if (!Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) {
      await env.RECORDINGS.delete(key);
      return response(410);
    }
    if (grant.exp <= Date.now()) return response(410);
    if (grant.exp !== expiresAt) return response(403);
    const range = partial(request, object.size);
    if (range === null) return response(416, { "Content-Range": `bytes */${object.size}` });
    const headers = { ...noStore, "Content-Type": "video/webm", "Accept-Ranges": "bytes",
      "Content-Length": String(range?.length ?? object.size) };
    if (range) headers["Content-Range"] = `bytes ${range.offset}-${range.offset + range.length - 1}/${object.size}`;
    if (method === "HEAD") return new Response(null, { status: range ? 206 : 200, headers });
    const file = await env.RECORDINGS.get(key, range ? { range } : undefined);
    if (!file) return response(404);
    if (expiresAt <= Date.now() || grant.exp <= Date.now()) {
      await file.body.cancel();
      if (expiresAt <= Date.now()) await env.RECORDINGS.delete(key);
      return response(410);
    }
    return new Response(file.body, { status: range ? 206 : 200, headers });
  },
  async scheduled(_event, env) {
    let cursor;
    do {
      const page = await env.RECORDINGS.list({ prefix: "recording/", include: ["customMetadata"], cursor });
      const expired = page.objects.filter(item => {
        const expiry = Number(item.customMetadata?.expiresAt);
        return !Number.isSafeInteger(expiry) || expiry <= Date.now();
      });
      if (expired.length) await env.RECORDINGS.delete(expired.map(item => item.key));
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
  },
};

async function digest(value) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
}

async function deliverRecap(request, env, room, response) {
  if (!env.RECAP_SERVICE_KEY || !env.RESEND_API_KEY) return response(503);
  const provided = request.headers.get("Authorization") || "";
  if (provided.length > 512) return response(403);
  const expected = await digest("Bearer " + env.RECAP_SERVICE_KEY);
  const supplied = await digest(provided);
  if (expected.reduce((diff, value, index) => diff | (value ^ supplied[index]), 0)) return response(403);
  const length = Number(request.headers.get("Content-Length"));
  if (!Number.isSafeInteger(length) || length < 1 || length > 16_384) return response(413);
  let body;
  try { body = await request.json(); } catch { return response(400); }
  const { from, to, text } = body || {};
  if (![from, to, text].every(value => typeof value === "string" && value.trim()) || text.length > 3000) {
    return response(400);
  }
  const key = "recap/" + room;
  const message = JSON.stringify({ from, to: [to], subject: "Your TeacherChris lesson recap", text });
  const fingerprint = [...await digest(message)].map(value => value.toString(16).padStart(2, "0")).join("");
  const storage = env.RECORDINGS;
  const previous = await storage.head(key) || await storage.put(key, "", {
    onlyIf: { etagDoesNotMatch: "*" },
    customMetadata: { fingerprint, createdAt: String(Date.now()), sent: "false" },
  }) || await storage.head(key);
  const saved = previous?.customMetadata;
  if (!saved || saved.fingerprint !== fingerprint) return response(409);
  if (saved.sent === "true") return response(204);
  const age = Date.now() - Number(saved.createdAt);
  if (!Number.isFinite(age) || age > 60 * 60_000) return response(410);
  try {
    const delivery = await fetch("https://api.resend.com/emails", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
      headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json",
        "Idempotency-Key": "teacherchris-recap/" + room },
      body: message,
    });
    if (!delivery.ok) return response(502);
    await storage.put(key, "", { customMetadata: { ...saved, sent: "true" } });
    return response(204);
  } catch { return response(502); }
}
