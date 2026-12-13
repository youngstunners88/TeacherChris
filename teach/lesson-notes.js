export const warmupLimit = 160;
export const exerciseLimit = 350;

export function safeExerciseLink(value) {
  try { return /^https?:$/.test(new URL(value).protocol) ? value : ""; }
  catch { return ""; }
}

export function mountLessonNotes(host, rewards) {
  host.innerHTML = `
    <section class="previous-lesson" hidden>
      <h2>From the last lesson</h2>
      <p data-previous></p>
      <a data-exercise target="_blank" rel="noopener noreferrer" hidden>Open exercise</a>
      <label>Can do it again without help?
        <select name="repeat"><option value="">Not checked</option><option value="yes">Independently</option>
        <option value="prompt">With a prompt</option><option value="not-yet">Not yet</option></select>
      </label>
    </section>
    <form>
      <fieldset disabled>
        <label>Observable learning goal <input name="goal" maxlength="160" placeholder="Describe a picture using three past-tense verbs" required></label>
        <label>Did independently <input name="independent" maxlength="220" required></label>
        <label>Still needed a prompt <input name="prompted" maxlength="220" required></label>
        <label>Try next <input name="next" maxlength="220" required></label>
        <label>Exercise link <input name="exercise" type="url" maxlength="${exerciseLimit}"></label>
        <a data-draft-exercise target="_blank" rel="noopener noreferrer" hidden>Open current exercise</a>
        <label>Warm-up prompt <input name="warmup" maxlength="${warmupLimit}"></label>
        <div class="actions">
          <button type="submit">Save closeout</button>
          <button type="button" data-recap>Draft parent recap</button>
        </div>
      </fieldset>
    </form>
    <section data-review hidden>
      <label>Review and edit parent recap <textarea rows="5" maxlength="900"></textarea></label>
      <button type="button" data-copy>Copy reviewed recap</button>
    </section>
    <p data-status role="status">Select a student to open their lesson notes.</p>`;

  const form = host.querySelector("form");
  const fieldset = form.querySelector("fieldset");
  const previous = host.querySelector(".previous-lesson");
  const review = host.querySelector("[data-review]");
  const status = host.querySelector("[data-status]");
  const repeat = previous.querySelector("select");
  const draftExercise = host.querySelector("[data-draft-exercise]");
  let context, draft, last;
  const fields = ["goal", "independent", "prompted", "next", "exercise", "warmup"];
  const read = () => Object.fromEntries(fields.map(name => [name, form.elements[name].value.trim()]));

  function showDraftExercise() {
    const url = !fieldset.disabled && safeExerciseLink(form.elements.exercise.value.trim());
    draftExercise.hidden = !url;
    if (url) draftExercise.href = url;
    else draftExercise.removeAttribute("href");
  }

  function emptyDraft() {
    return { startedAt: Date.now(), fields: {} };
  }

  function storedDraft(key) {
    try {
      const saved = JSON.parse(localStorage.getItem(key));
      if (Number.isFinite(saved?.startedAt) && saved.fields && typeof saved.fields === "object") return saved;
    } catch { /* A damaged or unavailable local draft leaves saved Rewards notes intact. */ }
    return emptyDraft();
  }

  function persist() {
    if (!context || !draft) return;
    draft.fields = read();
    draft.repeat = repeat.value;
    try { localStorage.setItem(context.key, JSON.stringify(draft)); }
    catch { status.textContent = "Draft storage is unavailable. Save the closeout before leaving."; }
  }

  function show(next, refresh = false) {
    const key = next && `tc-note:${next.classId}:${next.studentId}`;
    if (key === context?.key && !refresh) return;
    const same = key === context?.key;
    context = next && { ...next, key };
    if (!same) {
      form.reset();
      review.hidden = true;
      review.querySelector("textarea").value = "";
      repeat.value = "";
    }
    fieldset.disabled = !context;
    previous.hidden = true;
    if (!context) {
      showDraftExercise();
      status.textContent = "Select a student to open their lesson notes.";
      return;
    }
    try {
      draft = storedDraft(key);
      const logs = rewards("lessonHistory", context);
      const saved = logs.find(log => log.createdAt === draft.savedAt);
      if (saved && draft.ended && !draft.dirty) draft = emptyDraft();
      last = logs.find(log => log.createdAt !== draft.savedAt);
      for (const name of fields) form.elements[name].value = draft.fields[name] || "";
      repeat.value = draft.previousId === last?.createdAt ? draft.repeat || "" : "";
      if (last) {
        const { next, warmup, exercise } = last.teacherChris;
        previous.hidden = false;
        previous.querySelector("[data-previous]").textContent = [
          `Try next: ${next}`, warmup && `Warm-up: ${warmup}`,
        ].filter(Boolean).join("\n");
        const link = previous.querySelector("[data-exercise]");
        link.hidden = !safeExerciseLink(exercise);
        if (!link.hidden) link.href = exercise;
      }
      draft.previousId = last?.createdAt;
      status.textContent = "";
    } catch {
      status.textContent = "Rewards Lesson Log is unavailable.";
      fieldset.disabled = true;
    }
    showDraftExercise();
  }

  function editDraft() {
    if (!draft || !context) return;
    showDraftExercise();
    draft.dirty = true;
    draft.ended = false;
    persist();
  }
  form.oninput = editDraft;
  repeat.onchange = editDraft;

  function recap(values) {
    return `Today’s goal was to ${values.goal}.\nIndependently: ${values.independent}\nWith a prompt: ${values.prompted}\nNext time: ${values.next}`;
  }

  form.onsubmit = event => {
    event.preventDefault();
    const values = read();
    if (["goal", "independent", "prompted", "next"].some(field => !values[field])) {
      status.textContent = "Fill in the goal and the three closeout observations.";
      return;
    }
    if (values.exercise && !safeExerciseLink(values.exercise)) {
      status.textContent = "Use an http or https exercise link.";
      return;
    }
    const createdAt = draft.savedAt || Date.now();
    try {
      rewards("saveCloseout", { ...context, values, repeat: repeat.value,
        previousId: last?.createdAt, createdAt, startedAt: draft.startedAt, previousSave: draft.savedAt,
        summary: [recap(values), values.exercise && `Exercise: ${values.exercise}`,
          values.warmup && `Warm-up: ${values.warmup}`,
          repeat.value && `Previous task without help: ${repeat.selectedOptions[0].text}`].filter(Boolean).join("\n") });
      draft.savedAt = createdAt;
      draft.dirty = false;
      persist();
      status.textContent = "Closeout saved to Rewards Lesson Log.";
    } catch { status.textContent = "Could not save to Rewards Lesson Log. Your draft stays here."; }
  };

  host.querySelector("[data-recap]").onclick = () => {
    if (!form.reportValidity()) return;
    review.hidden = false;
    const textarea = review.querySelector("textarea");
    textarea.value = recap(read());
    textarea.focus();
  };
  host.querySelector("[data-copy]").onclick = async () => {
    const textarea = review.querySelector("textarea");
    try {
      await navigator.clipboard.writeText(textarea.value);
      status.textContent = "Reviewed recap copied.";
    } catch {
      textarea.select();
      status.textContent = "Recap selected. Copy it with your keyboard.";
    }
  };

  return {
    show,
    savedCloseout() {
      if (!context || !draft?.savedAt || draft.dirty) return null;
      try {
        return rewards("lessonHistory", context).find(log => log.createdAt === draft.savedAt)?.teacherChris;
      } catch { return null; }
    },
    previewIdeaDraft() {
      if (fieldset.disabled || !draft) return null;
      const target = draft;
      const values = { warmup: form.elements.warmup.value, exercise: form.elements.exercise.value };
      return {
        values,
        apply(changes) {
          if (fieldset.disabled || draft !== target ||
            Object.keys(values).some(name => form.elements[name].value !== values[name])) return false;
          for (const name of Object.keys(values)) {
            if (name in changes) form.elements[name].value = changes[name];
          }
          editDraft();
          review.hidden = true;
          host.closest("details").open = true;
          return true;
        },
      };
    },
    finish() {
      if (!context) return;
      if (draft?.savedAt && !draft.dirty) {
        draft.ended = true;
        persist();
      }
      show(undefined);
    },
    reopen(next) { show(next, true); },
  };
}
