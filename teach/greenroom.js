export function mountGreenroom(host) {
  const document = host.ownerDocument;
  host.className = "greenroom";
  host.innerHTML = `
    <h2>Welcome</h2>
    <p data-countdown></p>
    <div class="actions">
      <button type="button" data-math>Quick math</button>
      <a data-engt target="_blank" rel="noopener noreferrer" hidden>Play EngT</a>
    </div>
    <form hidden>
      <label><span data-question></span> <input type="number" inputmode="numeric" required></label>
      <button>Check answer</button>
      <p role="status"></p>
    </form>`;
  const find = selector => host.querySelector(selector);
  const form = find("form");
  const input = find("input");
  const result = find("[role=status]");
  const game = find("[data-engt]");
  let timer, expected;
  function question() {
    const a = 1 + Math.floor(Math.random() * 12);
    const b = 1 + Math.floor(Math.random() * 12);
    expected = a + b;
    find("[data-question]").textContent = `${a} + ${b} = `;
    input.value = "";
  }
  find("[data-math]").onclick = () => {
    form.hidden = !form.hidden;
    if (!form.hidden) { question(); input.focus(); }
  };
  form.onsubmit = event => {
    event.preventDefault();
    if (input.valueAsNumber === expected) {
      result.textContent = "Correct! Try the next one.";
      question();
    } else {
      result.textContent = "Try again.";
      input.select();
    }
    input.focus();
  };
  return {
    show(startsAt, serverNow, gameLink) {
      clearInterval(timer);
      const receivedAt = performance.now();
      const clockAt = Number.isFinite(serverNow) ? serverNow : Date.now();
      game.hidden = true;
      game.removeAttribute("href");
      try {
        const url = new URL(gameLink);
        if (url.protocol === "https:" && !url.username && !url.password && !url.hash) {
          game.href = url.href;
          game.hidden = false;
        }
      } catch { /* Math remains available without a published game. */ }
      const tick = () => {
        const seconds = Math.max(0, Math.ceil((startsAt - clockAt - performance.now() + receivedAt) / 1000));
        const time = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
          .map(part => String(part).padStart(2, "0")).join(":");
        find("[data-countdown]").textContent = seconds ? `Class starts in ${time}` : "Class is opening…";
      };
      host.hidden = false;
      tick();
      timer = setInterval(tick, 250);
      return Math.max(250, startsAt - clockAt + 500);
    },
    wait() {
      clearInterval(timer);
      host.hidden = false;
      find("[data-countdown]").textContent = "Waiting for your teacher to open the lesson.";
    },
    hide() {
      clearInterval(timer);
      host.hidden = true;
      form.hidden = true;
      result.textContent = "";
    },
  };
}

// These choices are classroom preferences. Rewards claims still go through
// the teacher's existing picker, where availability is checked.
export const avatarChoices = Object.freeze({
  "music-kid": { name: "Music Kid", file: "music-kid.jpg" },
  "rocket-kid": { name: "Rocket Kid", file: "rocket-kid.jpg" },
  "cactus-kid": { name: "Cactus Explorer", file: "cactus-kid.jpg" },
  "bookworm-kid": { name: "Bookworm Kid", file: "bookworm-kid.jpg" },
  "robot-kid": { name: "Robot-Kid", file: "robot-kid.png" },
  "fox-kid": { name: "Fox-Kid", file: "fox-kid.png" },
});

export function mountInviteProfile(host, send) {
  host.className = "greenroom invite-profile";
  host.innerHTML = `
    <details>
      <summary>Classroom name and avatar</summary>
      <label>What should we call you? <input maxlength="40" autocomplete="off" type="text"></label>
      <label>Choose your avatar <select><option value="">Choose later</option></select></label>
      <span data-avatar-preview></span>
    </details>`;
  const details = host.querySelector("details");
  const name = host.querySelector("input");
  const choice = host.querySelector("select");
  const preview = host.querySelector("[data-avatar-preview]");
  const pictures = Object.entries(avatarChoices).map(([id, avatar]) => {
    const image = new Image(56, 56);
    image.alt = "";
    image.hidden = true;
    preview.append(image);
    return { id, image, path: new URL(`../rewards/assets/images/avatars/${avatar.file}`, import.meta.url).pathname };
  });
  choice.append(...Object.entries(avatarChoices).map(([id, entry]) => new Option(entry.name, id)));
  const prefix = "tc.invite.profile.";
  let key, expires, identity, opening = 0;
  const value = () => ({ name: name.value.trim(), avatar: choice.value });
  function drawAvatar() {
    // Load the same thumbnails for every selection. Requests do not identify
    // which avatar the learner chose.
    for (const { id, image, path } of pictures) {
      if (choice.value && !image.hasAttribute("src")) image.src = path;
      image.hidden = id !== choice.value;
    }
  }
  function update() {
    if (key) {
      try { localStorage.setItem(key, JSON.stringify({ ...value(), expires })); }
      catch { /* The choice remains available for the current tab. */ }
    }
    drawAvatar();
    send(value());
  }
  name.oninput = update;
  choice.onchange = update;
  return {
    async open(credentials, waiting) {
      const next = credentials.endpoint + "\n" + credentials.capability;
      if (identity === next) return;
      const attempt = ++opening;
      // Hash the invitation locally so browser storage keys contain no capability.
      const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(next));
      if (attempt !== opening) return;
      key = prefix + Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
      identity = next;
      name.value = choice.value = "";
      try {
        const payload = credentials.capability.split(".")[0].replace(/-/g, "+").replace(/_/g, "/");
        expires = JSON.parse(atob(payload)).exp * 1000;
        for (const candidate of Object.keys(localStorage)) {
          if (candidate.startsWith(prefix) && JSON.parse(localStorage.getItem(candidate))?.expires <= Date.now()) {
            localStorage.removeItem(candidate);
          }
        }
        const saved = JSON.parse(localStorage.getItem(key));
        if (saved?.expires > Date.now()) {
          name.value = typeof saved.name === "string" ? saved.name.slice(0, 40) : "";
          choice.value = Object.hasOwn(avatarChoices, saved.avatar) ? saved.avatar : "";
        }
      } catch { /* Leave the profile empty if the saved record cannot be read. */ }
      details.open = waiting || !name.value || !choice.value;
      host.hidden = false;
      drawAvatar();
      send(value());
    },
    sync() { if (identity) send(value()); },
    close() {
      ++opening;
      key = identity = expires = undefined;
      name.value = choice.value = "";
      drawAvatar();
      host.hidden = true;
    },
  };
}
