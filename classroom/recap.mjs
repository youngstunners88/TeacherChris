export async function sendRecap(room, body, env = process.env, request = fetch) {
  const { RECAP_FROM, RECAP_SANDBOX_TO, RECAP_VERIFIED_PARENTS, RECAP_MODE } = env;
  const error = message => ({ error: message });
  if (!["sandbox", "verified"].includes(RECAP_MODE) || !RECAP_FROM) {
    return error("Recap delivery is disabled.");
  }
  const { student, approved, text, endedAt } = body;
  if (approved !== true || typeof text !== "string" || !text.trim() || text.length > 3000 ||
      !Number.isSafeInteger(endedAt) || endedAt > Date.now() + 60_000 || endedAt < Date.now() - 60 * 60_000) {
    return error("Review this lesson’s recap before sending. Delivery retries are available for one hour after class.");
  }
  let to = RECAP_SANDBOX_TO;
  if (RECAP_MODE === "verified") {
    if (typeof student !== "string" || !student || student.length > 160) return error("Select the approved learner.");
    try {
      const directory = JSON.parse(RECAP_VERIFIED_PARENTS);
      const record = Object.hasOwn(directory, student) && directory[student];
      to = record?.enabled === true && record?.verified === true ? record.address : undefined;
    } catch { to = undefined; }
  }
  if (typeof to !== "string" || !/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(to)) {
    return error("The recap recipient is not enabled and verified.");
  }
  if (!env.RECAP_OUTBOX_URL || !env.RECAP_SERVICE_KEY) return error("The recap outbox is not configured.");
  const url = new URL("/recap/" + room, env.RECAP_OUTBOX_URL);
  if (url.protocol !== "https:" || url.username || url.password) return error("The recap outbox is not configured.");
  const delivery = await request(url, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(12_000),
    headers: { Authorization: "Bearer " + env.RECAP_SERVICE_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ from: RECAP_FROM, to, text: text.trim() }),
  });
  if (!delivery.ok) return error("Delivery could not be confirmed. Retry the same reviewed recap.");
  return { sent: true, mode: RECAP_MODE };
}
