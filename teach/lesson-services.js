export function mountLessonServices(host, { session, notes, arcade, recording }) {
  host.innerHTML = `
    <summary>Lesson services</summary>
    <p>Teacher access is kept for this tab session.</p>
    <label>Services access key <input type="password" autocomplete="off" data-access></label>
    <button type="button" data-check>Check services</button>
    <p role="status" data-status></p>
    <fieldset>
      <legend>Teacher drafting</legend>
      <label>Teaching topic <input type="text" data-topic maxlength="200" placeholder="Example: simple past in picture descriptions"></label>
      <label>Provider <select data-provider><option>Groq</option><option>Gemini</option><option>SambaNova</option></select></label>
      <p>Use a general topic without learner or parent details.</p>
      <button type="button" data-task="activity">Draft activity</button>
      <button type="button" data-task="retry">Suggest retry</button>
      <button type="button" data-task="recap">Draft recap wording</button>
      <label>Editable draft <textarea rows="4" data-draft></textarea></label>
    </fieldset>
    <fieldset>
      <legend>Parent recap</legend>
      <button type="button" data-build>Build from saved Lesson Log</button>
      <label>Reviewed recap <textarea rows="5" maxlength="3000" data-review></textarea></label>
      <label><input type="checkbox" data-approved> I reviewed this recap. Send it when I leave this classroom.</label>
    </fieldset>`;
  const find = selector => host.querySelector(selector);
  const label = find("[data-status]");
  const access = find("[data-access]");
  const approved = find("[data-approved]");
  const review = find("[data-review]");
  let key, endedAt, grant, publishedReplay;
  async function request(path, body) {
    const lesson = session();
    if (!lesson || !key) throw Error("Start a lesson and check the services access key.");
    const response = await fetch(lesson.endpoint + path, {
      method: "POST", credentials: "omit", redirect: "error", signal: AbortSignal.timeout(15_000),
      headers: { Authorization: "Bearer " + lesson.teacher, "X-Teacher-Key": key, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(result.error || "The lesson service rejected this request.");
    if (session() !== lesson) throw Error("The current lesson changed.");
    return result;
  }
  const topic = () => find("[data-topic]").value.trim();
  const localDrafts = {
    activity: value => `Prompt: Explain or demonstrate ${value}.\nAccepted answers: Add exact wording and familiar variants before sharing.`,
    retry: value => `Show one example of ${value}. Ask the learner to try a comparable example.`,
    recap: value => `We practiced ${value}.\nA success today was [observed success].\nNext, try [specific practice].`,
  };
  find("[data-check]").onclick = async event => {
    const button = event.currentTarget;
    button.disabled = true;
    key = access.value;
    access.value = "";
    recording.configure(false);
    try {
      const result = await request("/drafts", { task: "status" });
      label.textContent = Object.entries(result.providers).map(([name, status]) => `${name} · ${status}`).join(" | ");
      recording.configure(result.recording === true);
    } catch (error) {
      key = undefined;
      label.textContent = error.message;
    } finally { button.disabled = false; }
  };
  for (const button of host.querySelectorAll("[data-task]")) {
    button.onclick = async () => {
      const value = topic();
      if (!value) return label.textContent = "Enter a general teaching topic.";
      button.disabled = true;
      const task = button.dataset.task;
      let result;
      try { result = await request("/drafts", { task, provider: find("[data-provider]").value, topic: value }); }
      catch { result = { text: localDrafts[task](value), source: "Local template" }; }
      finally { button.disabled = false; }
      find("[data-draft]").value = result.text;
      label.textContent = `Draft source · ${result.source}`;
    };
  }
  find("[data-build]").onclick = () => {
    const closeout = notes.savedCloseout();
    if (!closeout) return label.textContent = "Save the current closeout to the Rewards Lesson Log first.";
    const completed = arcade.completedActivities();
    review.value = [
      `We worked on: ${closeout.goal}`,
      `A success today: ${closeout.independent}`,
      completed.length ? `Completed activities: ${completed.join(", ")}.` : "",
      `Next, try: ${closeout.next}`,
      publishedReplay && `Class replay: ${publishedReplay}`,
    ].filter(Boolean).join("\n");
    approved.checked = false;
    label.textContent = "Review the recap and enable delivery for this lesson.";
  };
  review.oninput = () => { approved.checked = false; };
  return {
    async sendAfterClass() {
      if (!approved.checked) return true;
      if (!review.value.trim() || !notes.savedCloseout()) {
        label.textContent = "Save the Lesson Log and approve a recap first.";
        host.open = true;
        return false;
      }
      endedAt ??= Date.now();
      try {
        const result = await request("/recap", {
          student: session().studentId, endedAt, text: review.value, approved: true,
        });
        if (!result.sent) throw Error("Delivery could not be confirmed.");
        approved.checked = false;
        label.textContent = `Lesson recap accepted by the ${result.mode} delivery service.`;
        return true;
      } catch (error) {
        host.open = true;
        label.textContent = error.message;
        return false;
      }
    },
    authorized: () => Boolean(key),
    async storeReplay(blob) {
      endedAt ??= Date.now();
      grant ??= await request("/replay-grant", { endedAt });
      let upload;
      try {
        upload = await fetch(grant.upload, {
          method: "PUT", credentials: "omit", redirect: "error", signal: AbortSignal.timeout(120_000),
          headers: { Authorization: "Bearer " + grant.grant, "Content-Type": "video/webm" },
          body: blob,
        });
      } catch { throw Error("Replay upload could not be confirmed. Retry the same recording."); }
      if (!upload.ok) throw Error("Replay upload failed. Check the configured storage and file size.");
      publishedReplay = grant.playback;
      return publishedReplay;
    },
    reset() {
      key = endedAt = grant = publishedReplay = undefined;
      access.value = review.value = find("[data-draft]").value = find("[data-topic]").value = "";
      approved.checked = false;
      label.textContent = "";
    },
  };
}
