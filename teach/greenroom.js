export function mountGreenroom(host) {
  const document = host.ownerDocument;
  host.className = "greenroom";
  host.innerHTML = `
    <h2>Greenroom</h2>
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
    hide() {
      clearInterval(timer);
      host.hidden = true;
      form.hidden = true;
      result.textContent = "";
    },
  };
}
