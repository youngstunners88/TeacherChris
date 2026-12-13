import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { drafts } from "./drafts.mjs";
import { sendRecap } from "./recap.mjs";

const { LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET,
  CLASSROOM_ORIGIN = "https://youngstunners88.github.io", PORT = "8787" } = process.env;
function validMediaURL(value) {
  try {
    const url = new URL(value);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    return !url.username && !url.password && !url.search && !url.hash &&
      (url.protocol === "wss:" || (!process.env.VERCEL && loopback && url.protocol === "ws:"));
  } catch { return false; }
}

const inviteLifetime = 8 * 60 * 60;
const roomPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const configured = validMediaURL(LIVEKIT_URL) && LIVEKIT_API_KEY && LIVEKIT_API_SECRET;
if (!configured && !process.env.VERCEL) {
  throw new Error("Set the LiveKit URL and credentials.");
}

const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
const sign = (value, purpose = "") =>
  createHmac("sha256", LIVEKIT_API_SECRET).update(purpose + value).digest("base64url");
const nowSeconds = () => Math.floor(Date.now() / 1000);
function equal(a, b) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function capability(room, role, opens) {
  const body = encode({ room, role, opens, exp: opens + inviteLifetime });
  return body + "." + sign(body, "classroom-invite:");
}

function readCapability(value) {
  if (!/^[\w-]+\.[\w-]+$/.test(value) || value.length > 512) return;
  const [body, signature] = value.split(".");
  if (!equal(signature, sign(body, "classroom-invite:"))) return;
  try {
    const claim = JSON.parse(Buffer.from(body, "base64url"));
    const now = nowSeconds();
    if (typeof claim?.room === "string" && roomPattern.test(claim.room) &&
        ["teacher", "student"].includes(claim.role) && Number.isSafeInteger(claim.exp) &&
        claim.exp > now && (claim.opens === undefined ? claim.exp <= now + inviteLifetime :
          Number.isSafeInteger(claim.opens) && claim.exp === claim.opens + inviteLifetime)) return claim;
  } catch { /* Invalid signed material has no room permissions. */ }
}

function livekitToken({ room, role, exp }) {
  const now = nowSeconds();
  const head = encode({ alg: "HS256", typ: "JWT" });
  const body = encode({
    iss: LIVEKIT_API_KEY, sub: role, name: role === "teacher" ? "Teacher" : "Student",
    nbf: now - 5, exp: Math.min(now + 300, exp),
    video: { room, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: true, canUpdateOwnMetadata: false,
      canPublishSources: ["camera", "microphone", "screen_share", "screen_share_audio"] },
  });
  return head + "." + body + "." + sign(head + "." + body);
}

async function readJSON(request, limit = 1024) {
  let body = "";
  request.setEncoding("utf8");
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    body += chunk;
    if (body.length > limit) {
      request.resume();
      throw Error();
    }
  }
  return body ? JSON.parse(body) : null;
}

async function requestedStart(request) {
  const value = await readJSON(request);
  if (!value) return nowSeconds();
  const { startsAt } = value;
  if (!Number.isSafeInteger(startsAt) || startsAt <= Date.now() || !Number.isFinite(new Date(startsAt).valueOf())) {
    throw Error();
  }
  return Math.ceil(startsAt / 1000);
}

createServer(async (request, response) => {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Vary", "Origin");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  response.setHeader("Content-Type", "application/json");
  const origin = request.headers.origin;
  const send = (code, data) => { response.writeHead(code); response.end(data && JSON.stringify(data)); };
  if (origin !== CLASSROOM_ORIGIN) return send(403);
  response.setHeader("Access-Control-Allow-Origin", origin);
  response.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Teacher-Key");
  response.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  if (!["/classrooms", "/session", "/replay-grant", "/drafts", "/recap"].includes(request.url)) return send(404);
  if (request.method === "OPTIONS" &&
      (request.headers["access-control-request-method"] || "POST") === "POST") return send(204);
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST, OPTIONS");
    return send(405);
  }
  if (!configured) return send(503, { error: "The classroom service is awaiting LiveKit configuration." });
  if (request.url === "/classrooms") {
    let opens;
    try { opens = await requestedStart(request); }
    catch { return send(400, { error: "Choose a future lesson time." }); }
    const room = randomUUID();
    return send(201, { room, startsAt: opens * 1000, expiresAt: (opens + inviteLifetime) * 1000,
      teacher: capability(room, "teacher", opens), student: capability(room, "student", opens) });
  }
  const credential = request.headers.authorization?.match(/^Bearer ([\w.~-]{1,512})$/i)?.[1] || "";
  const claim = readCapability(credential);
  if (!claim) return send(401);
  if (claim.opens > nowSeconds()) return send(425, { startsAt: claim.opens * 1000, serverNow: Date.now(), game: process.env.GREENROOM_ENGT_URL });
  if (request.url !== "/session") {
    const adminKey = process.env.CLASSROOM_TEACHER_KEY || process.env.CLASSROOM_ACCESS_KEY;
    const supplied = request.headers["x-teacher-key"];
    if (claim.role !== "teacher" || !adminKey || typeof supplied !== "string" || !equal(supplied, adminKey)) return send(403);
    if (request.url === "/drafts" || request.url === "/recap") {
      let body;
      try { body = await readJSON(request, 6000); }
      catch { return send(400, { error: "Check the requested fields." }); }
      if (!body || typeof body !== "object") return send(400, { error: "Check the requested fields." });
      try {
        const result = request.url === "/drafts" ? await drafts(body) : await sendRecap(claim.room, body);
        if (request.url === "/drafts" && body.task === "status") {
          result.recording = Boolean(process.env.REPLAY_WORKER_URL && process.env.REPLAY_SIGNING_KEY);
        }
        return send(result.error ? 400 : 200, result);
      } catch { return send(503, { error: "The requested service is unavailable." }); }
    }
    const { REPLAY_WORKER_URL, REPLAY_SIGNING_KEY } = process.env;
    let base;
    try {
      base = new URL(REPLAY_WORKER_URL);
      if (base.protocol !== "https:" || base.username || base.password || base.pathname !== "/" ||
          base.search || base.hash || !REPLAY_SIGNING_KEY) throw Error();
    } catch { return send(503, { error: "Replay storage is not configured." }); }
    let endedAt;
    try { ({ endedAt } = await readJSON(request)); }
    catch { return send(400, { error: "Finish this lesson before publishing the replay." }); }
    if (!Number.isSafeInteger(endedAt) || endedAt > Date.now() + 60_000 ||
        endedAt < claim.opens * 1000 || endedAt < Date.now() - 24 * 60 * 60 * 1000) {
      return send(400, { error: "This lesson is outside the replay window." });
    }
    const exp = endedAt + 24 * 60 * 60 * 1000;
    const grant = purpose => {
      const value = encode({ room: claim.room, purpose, exp });
      return value + "." + createHmac("sha256", REPLAY_SIGNING_KEY).update(value).digest("hex");
    };
    const playback = new URL("/replay/" + claim.room, base);
    return send(200, { upload: playback.href + "/upload", grant: grant("upload"),
      playback: playback.href + "#" + grant("view"), expiresAt: exp });
  }
  return send(200, { url: LIVEKIT_URL, token: livekitToken(claim), room: claim.room, role: claim.role });
}).listen(Number(PORT), process.env.BIND_HOST || "127.0.0.1");
