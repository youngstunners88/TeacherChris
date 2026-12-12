import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

export function createClassroomHandler(env) {
  const { LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET, CLASSROOM_ACCESS_KEY,
    CLASSROOM_ORIGIN = "https://youngstunners88.github.io" } = env;
  if (!/^wss:\/\//.test(LIVEKIT_URL || "") &&
      !/^ws:\/\/(localhost|127\.0\.0\.1):\d+$/.test(LIVEKIT_URL || "")) {
    throw new Error("Set LIVEKIT_URL to a secure LiveKit URL.");
  }
  if (!LIVEKIT_API_KEY || !LIVEKIT_API_SECRET || (CLASSROOM_ACCESS_KEY?.length || 0) < 32) {
    throw new Error("Set the LiveKit credentials and a random classroom access key of at least 32 characters.");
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

  return (request, response, operation = request.url) => {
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
    const credential = request.headers.authorization?.match(/^Bearer (\S+)$/)?.[1] || "";
    if (operation === "/classrooms") {
      if (!equal(credential, CLASSROOM_ACCESS_KEY)) return send(401);
      const room = randomUUID();
      return send(201, { room, teacher: capability(room, "teacher"), student: capability(room, "student") });
    }
    if (operation === "/session") {
      const claim = readCapability(credential);
      if (!claim) return send(401);
      return send(200, { url: LIVEKIT_URL, token: livekitToken(claim), room: claim.room, role: claim.role });
    }
    return send(404);
  };
}
