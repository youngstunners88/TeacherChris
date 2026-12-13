import { exerciseLimit, safeExerciseLink, warmupLimit } from "./lesson-notes.js?v=16";

const prefix = "teacherchris.lessonIdeas.v1:";
const draftLabels = { warmup: "Warm-up prompt", exercise: "Exercise link" };

export function mountLessonIdeas(host, previewDraft) {
  host.innerHTML = `
    <p>Ideas stay in this browser. Keep student-specific observations in the lesson closeout.</p>
    <form>
      <label>Idea title <input name="title" maxlength="80" required autocomplete="off"></label>
      <label>Teaching prompt <textarea name="prompt" rows="2" maxlength="${warmupLimit}" required></textarea></label>
      <label>Optional exercise link <input name="link" type="url" maxlength="${exerciseLimit}"></label>
      <div class="actions">
        <button type="submit">Save idea</button>
        <button type="button" data-cancel-edit hidden>Cancel edit</button>
      </div>
    </form>
    <label>Find ideas <input type="search" autocomplete="off"></label>
    <label>Saved ideas <select></select></label>
    <div class="actions">
      <button type="button" data-edit>Edit idea</button>
      <button type="button" data-preview>Preview in lesson draft</button>
    </div>
    <p role="status"></p>
    <dialog class="idea-preview" aria-labelledby="idea-preview-title">
      <h2 id="idea-preview-title">Apply idea to lesson draft</h2>
      <p>Choose which filled fields to replace. Unchecked fields keep their current text.</p>
      <div data-changes></div>
      <div class="actions">
        <button type="button" data-cancel-apply autofocus>Cancel</button>
        <button type="button" data-apply>Apply to draft</button>
      </div>
    </dialog>`;

  const form = host.querySelector("form");
  const search = host.querySelector('input[type="search"]');
  const picker = host.querySelector("select");
  const edit = host.querySelector("[data-edit]");
  const preview = host.querySelector("[data-preview]");
  const cancelEdit = host.querySelector("[data-cancel-edit]");
  const status = host.querySelector("[role=status]");
  const dialog = host.querySelector("dialog");
  const changesHost = dialog.querySelector("[data-changes]");
  const apply = dialog.querySelector("[data-apply]");
  let ideas = [];
  let editing;

  function render(selected = picker.value) {
    try {
      ideas = Object.keys(localStorage).filter(key => key.startsWith(prefix))
        .map(key => ({ ...JSON.parse(localStorage.getItem(key)), key }))
        .filter(idea => typeof idea.title === "string" && typeof idea.prompt === "string")
        .sort((a, b) => b.updatedAt - a.updatedAt);
    } catch {
      ideas = [];
      status.textContent = "Could not read lesson ideas from this browser.";
    }
    const query = search.value.trim().toLowerCase();
    const matches = ideas.filter(idea => [idea.title, idea.prompt]
      .some(value => value.toLowerCase().includes(query)));
    picker.replaceChildren(...matches.map(idea => new Option(idea.title, idea.key)));
    if (matches.some(idea => idea.key === selected)) picker.value = selected;
    picker.disabled = edit.disabled = preview.disabled = !matches.length;
    if (!matches.length) picker.append(new Option(query ? "No matching ideas" : "No saved ideas"));
  }

  function endEdit() {
    editing = undefined;
    form.reset();
    form.querySelector('button[type="submit"]').textContent = "Save idea";
    cancelEdit.hidden = true;
  }

  form.onsubmit = event => {
    event.preventDefault();
    const title = form.elements.title.value.trim();
    const prompt = form.elements.prompt.value.trim();
    const exercise = form.elements.link.value.trim();
    if (!title || !prompt) {
      status.textContent = "Enter an idea title and teaching prompt.";
      return;
    }
    if (exercise && !safeExerciseLink(exercise)) {
      status.textContent = "Use an http or https exercise link.";
      return;
    }
    const key = editing || prefix + crypto.randomUUID();
    try {
      localStorage.setItem(key, JSON.stringify({ title, prompt, exercise, updatedAt: Date.now() }));
    } catch {
      status.textContent = "Could not save this idea. Your edits are still in the form.";
      return;
    }
    endEdit();
    search.value = "";
    status.textContent = "Idea saved in this browser.";
    render(key);
  };

  search.oninput = () => render();
  cancelEdit.onclick = () => {
    endEdit();
    status.textContent = "";
  };
  edit.onclick = () => {
    const idea = ideas.find(item => item.key === picker.value);
    editing = idea.key;
    form.elements.title.value = idea.title;
    form.elements.prompt.value = idea.prompt;
    form.elements.link.value = idea.exercise || "";
    form.querySelector('button[type="submit"]').textContent = "Save changes";
    cancelEdit.hidden = false;
    status.textContent = "";
    form.elements.title.focus();
  };

  preview.onclick = () => {
    const draft = previewDraft();
    if (!draft) {
      status.textContent = "Select a student with an available lesson draft first.";
      return;
    }
    const idea = ideas.find(item => item.key === picker.value);
    const proposed = { warmup: idea.prompt, exercise: safeExerciseLink(idea.exercise) };
    const choices = Object.entries(proposed).filter(([name, value]) => value && value !== draft.values[name]);
    if (!choices.length) {
      status.textContent = "This idea is already in the lesson draft.";
      return;
    }
    changesHost.replaceChildren();
    const fields = choices.map(([name, value]) => {
      const row = document.createElement("section");
      const heading = document.createElement("h3");
      heading.textContent = draftLabels[name];
      const current = document.createElement("p");
      current.textContent = "Current: " + (draft.values[name] || "(empty)");
      const next = document.createElement("p");
      next.textContent = "From idea: " + value;
      row.append(heading, current, next);
      let replace;
      if (draft.values[name]) {
        const label = document.createElement("label");
        label.className = "replace-draft-field";
        replace = document.createElement("input");
        replace.type = "checkbox";
        label.append(replace, "Replace " + draftLabels[name].toLowerCase());
        row.append(label);
      }
      changesHost.append(row);
      return { name, value, replace };
    });
    apply.onclick = () => {
      const changes = Object.fromEntries(fields.filter(field => !field.replace || field.replace.checked)
        .map(({ name, value }) => [name, value]));
      status.textContent = !Object.keys(changes).length ? "Existing draft kept." :
        draft.apply(changes) ? "Idea applied to the lesson draft." :
          "The lesson draft changed. Preview the idea again.";
      dialog.close();
    };
    dialog.showModal();
  };
  dialog.querySelector("[data-cancel-apply]").onclick = () => dialog.close();
  window.addEventListener("storage", event => {
    if (event.key === null || event.key.startsWith(prefix)) render();
  });
  render();
}
