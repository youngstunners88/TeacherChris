import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";

const { LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET, CLASSROOM_ACCESS_KEY,
  CLASSROOM_ORIGIN = "https://youngstunners88.github.io", PORT = "8787" } = process.env;
const validMediaURL = /^wss:\/\//.test(LIVEKIT_URL || "") ||
  /^ws:\/\/(localhost|127\.0\.0\.1):\d+$/.test(LIVEKIT_URL || "");
const configured = validMediaURL && LIVEKIT_API_KEY && LIVEKIT_API_SECRET &&
  (CLASSROOM_ACCESS_KEY?.length || 0) >= 32;
if (!configured && !process.env.VERCEL) {
  throw new Error("Set the LiveKit URL and credentials and a random classroom access key of at least 32 characters.");
}

const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
const sign = (value, purpose = "") =>
  createHmac("sha256", LIVEKIT_API_SECRET).update(purpose + value).digest("base64url");
const expires = () => Math.floor(Date.now() / 1000) + 8 * 60 * 60;
function equal(a, b) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function capability(room, role) {
  const body = encode({ room, role, exp: expires() });
  return body + "." + sign(body, "classroom-invite:");
}

function readCapability(value) {
  if (!/^[\w-]+\.[\w-]+$/.test(value) || value.length > 512) return;
  const [body, signature] = value.split(".");
  if (!equal(signature, sign(body, "classroom-invite:"))) return;
  const claim = JSON.parse(Buffer.from(body, "base64url"));
  if (claim.exp > Date.now() / 1000) return claim;
}

function livekitToken({ room, role, exp }) {
  const now = Math.floor(Date.now() / 1000);
  const head = encode({ alg: "HS256", typ: "JWT" });
  const body = encode({
    iss: LIVEKIT_API_KEY, sub: role, name: role === "teacher" ? "Teacher" : "Student",
    nbf: now - 5, exp: Math.min(now + 300, exp),
    video: { room, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: true },
  });
  return head + "." + body + "." + sign(head + "." + body);
}

createServer((request, response) => {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Vary", "Origin");
  response.setHeader("Content-Type", "application/json");
  const origin = request.headers.origin;
  const send = (code, data) => { response.writeHead(code); response.end(data && JSON.stringify(data)); };
  if (origin !== CLASSROOM_ORIGIN) return send(403);
  response.setHeader("Access-Control-Allow-Origin", origin);
  response.setHeader("Access-Control-Allow-Headers", "Authorization");
  response.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  if (request.method === "OPTIONS") return send(204);
  if (request.method !== "POST") return send(405);
  if (!["/classrooms", "/session"].includes(request.url)) return send(404);
  if (!configured) return send(503, { error: "The classroom service is awaiting LiveKit configuration." });
  const credential = request.headers.authorization?.match(/^Bearer (\S+)$/)?.[1] || "";
  if (request.url === "/classrooms") {
    if (!equal(credential, CLASSROOM_ACCESS_KEY)) return send(401);
    const room = randomUUID();
    return send(201, { room, teacher: capability(room, "teacher"), student: capability(room, "student") });
  }
  const claim = readCapability(credential);
  if (!claim) return send(401);
  return send(200, { url: LIVEKIT_URL, token: livekitToken(claim), room: claim.room, role: claim.role });
}).listen(Number(PORT), process.env.BIND_HOST || "127.0.0.1");
