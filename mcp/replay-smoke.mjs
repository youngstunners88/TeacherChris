import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import worker from "../replay/worker.mjs";
import { drafts } from "../classroom/drafts.mjs";
import { sendRecap } from "../classroom/recap.mjs";

export function memoryBucket() {
  const entries = new Map();
  return {
    async put(key, value, options) {
      const bytes = typeof value === "string" ? new TextEncoder().encode(value) :
        new Uint8Array(await new Response(value).arrayBuffer());
      if (options?.onlyIf && entries.has(key)) return null;
      const object = { key, bytes, size: bytes.byteLength, customMetadata: options?.customMetadata };
      entries.set(key, object);
      return object;
    },
    async head(key) { return entries.get(key) || null; },
    async get(key, options) {
      const object = entries.get(key);
      if (!object) return null;
      const range = options?.range;
      const bytes = range ? object.bytes.slice(range.offset, range.offset + range.length) : object.bytes;
      return { body: new Response(bytes).body };
    },
    async delete(keys) { for (const key of [keys].flat()) entries.delete(key); },
    async list({ prefix }) {
      return { objects: [...entries.values()].filter(object => object.key.startsWith(prefix)), truncated: false };
    },
  };
}

if (process.env.RECORDING_BROWSER_FIXTURE !== "1") {
  const bucket = memoryBucket();
  const env = { CLASSROOM_ORIGIN: "https://teacher.example", REPLAY_SIGNING_KEY: "synthetic-only-replay",
    RECAP_SERVICE_KEY: "synthetic-only-outbox", RESEND_API_KEY: "synthetic-provider-key", RECORDINGS: bucket };
  const root = "https://replay.example";
  const room = randomUUID();
  const nextRoom = randomUUID();
  const path = "/replay/" + room;
  const content = new Uint8Array([1, 3, 5, 7]);
  function signed(purpose, expiry, lesson = room) {
    const body = Buffer.from(JSON.stringify({ room: lesson, purpose, exp: expiry })).toString("base64url");
    return body + "." + createHmac("sha256", env.REPLAY_SIGNING_KEY).update(body).digest("hex");
  }
  const call = (path, options) => worker.fetch(new Request(root + path, options), env);
  const expiresAt = Date.now() + 500;
  const token = signed("view", expiresAt);
  const upload = (grant, location = path) => call(location + "/upload", { method: "PUT", headers: {
    Origin: env.CLASSROOM_ORIGIN, Authorization: "Bearer " + grant, "Content-Type": "video/webm",
    "Content-Length": String(content.length),
  }, body: content });
  assert.equal((await upload(token)).status, 403);
  assert.equal((await upload(signed("upload", expiresAt), "/replay/" + nextRoom)).status, 403);
  assert.equal((await upload(signed("upload", expiresAt))).status, 201);
  assert.equal((await upload(signed("upload", expiresAt))).status, 200);
  assert.equal((await upload(signed("upload", expiresAt + 250))).status, 409);
  assert.equal((await call(path + "/video")).status, 403);
  const login = await call(path + "/access", { method: "POST", headers: { Authorization: "Bearer " + token } });
  assert.equal(login.status, 204);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];
  const video = await call(path + "/video", { headers: { Cookie: cookie } });
  assert.equal(video.status, 200);
  assert.deepEqual(new Uint8Array(await video.arrayBuffer()), content);
  const ranged = await call(path + "/video", { headers: { Cookie: cookie, Range: "bytes=1-2" } });
  assert.equal(ranged.status, 206);
  assert.equal(ranged.headers.get("Content-Range"), "bytes 1-2/4");
  assert.deepEqual(new Uint8Array(await ranged.arrayBuffer()), content.slice(1, 3));
  assert.equal((await call("/replay/" + nextRoom + "/access", {
    method: "POST", headers: { Authorization: "Bearer " + token },
  })).status, 403);
  await wait(Math.max(10, expiresAt - Date.now() + 10));
  assert.equal((await call(path + "/video", { headers: { Cookie: cookie } })).status, 410);
  assert.equal(await bucket.head("recording/" + room + ".webm"), null);
  await bucket.put("recording/cron-fixture.webm", "fixture", { customMetadata: { expiresAt: "1" } });
  await worker.scheduled({}, env);
  assert.equal(await bucket.head("recording/cron-fixture.webm"), null);
  console.log("Replay authorization, room isolation, ranges, shortened expiry and deletion passed.");

  const responses = new Map();
  let accepted = 0;
  const originalFetch = fetch;
  globalThis.fetch = async (url, request) => {
    assert.equal(url, "https://api.resend.com/emails");
    const key = request.headers["Idempotency-Key"];
    if (!responses.has(key)) {
      responses.set(key, request.body);
      accepted += 1;
    } else assert.equal(responses.get(key), request.body);
    return new Response("{}", { status: 200 });
  };
  try {
    const mailEnv = { RECAP_MODE: "sandbox", RECAP_FROM: "fixture@teacher.example",
      RECAP_SANDBOX_TO: "sandbox@example.test", RECAP_OUTBOX_URL: root, RECAP_SERVICE_KEY: env.RECAP_SERVICE_KEY };
    const send = (url, options) => call(new URL(url).pathname, { ...options,
      headers: { ...options.headers, "Content-Length": String(Buffer.byteLength(options.body)) },
    });
    const recap = { approved: true, text: "We practiced nouns. Next, name three places.", endedAt: Date.now() };
    assert.equal((await sendRecap(room, { ...recap, approved: false }, mailEnv, send)).sent, undefined);
    const duplicates = await Promise.all([sendRecap(room, recap, mailEnv, send), sendRecap(room, recap, mailEnv, send)]);
    assert.ok(duplicates.every(result => result.sent === true));
    assert.equal((await sendRecap(room, { ...recap, text: "Different content" }, mailEnv, send)).sent, undefined);
    assert.equal((await sendRecap(room, recap, { ...mailEnv, RECAP_MODE: "verified" }, send)).sent, undefined);
    assert.equal(accepted, 1);
    console.log("Recap review, sandbox addressing, deduplication and changed-retry protection passed with a stub mail service.");
  } finally { globalThis.fetch = originalFetch; }

  for (const [provider, name, model] of [
    ["Groq", "GROQ_API_KEY", "GROQ_MODEL"],
    ["Gemini", "GEMINI_API_KEY", "GEMINI_MODEL"],
    ["SambaNova", "SAMBANOVA_API_KEY", "SAMBANOVA_MODEL"],
  ]) {
    const task = { task: "activity", provider, topic: "Naming places", student: "private fixture", parent: "parent@example.test" };
    assert.equal((await drafts(task, {})).source, "Local template");
    const result = await drafts(task, { [name]: "fixture", [model]: "test-model" }, async (_url, options) => {
      assert.match(options.body, /Naming places/);
      assert.doesNotMatch(options.body, /private fixture|parent@example.test/);
      const text = "Name a place to borrow a book.";
      return Response.json(provider === "Gemini" ? { candidates: [{ content: { parts: [{ text }] } }] }
        : { choices: [{ message: { content: text } }] });
    });
    assert.equal(result.source, provider);
  }
  console.log("Provider dispatch and fallback passed with stub endpoints.");
}
