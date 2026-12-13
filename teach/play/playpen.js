// The student's play pen: games to play until the teacher joins (or after they
// leave). Everything stays in this browser — no Rewards, no network, no names.
import { toAudioBuffer } from "./codeaudio.js?v=22";
import { createDice } from "./dice.js?v=22";

const engtURL = new URL("/EngT/", location.origin).href;
const starsKey = "tc.playpen.stars";
const sfxNames = ["correct", "wrong", "levelup", "arrive"];
let audio, sfx;

async function sound(name) {
  try {
    audio ??= new AudioContext();
    await audio.resume();
    sfx ??= Object.fromEntries(await Promise.all(sfxNames.map(async key => {
      const markup = await fetch(new URL(`./sfx/${key}.svg`, import.meta.url)).then(response => response.text());
      return [key, toAudioBuffer(audio, markup)];
    })));
    const source = audio.createBufferSource();
    const gain = audio.createGain();
    gain.gain.value = .7;
    source.buffer = sfx[name];
    source.connect(gain).connect(audio.destination);
    source.start();
  } catch { /* Sound is a bonus. */ }
}

function element(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === "class") node.className = value;
    else if (key.startsWith("on")) node[key] = value;
    else if (key in node && key !== "role") node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children);
  return node;
}

const random = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
const shuffle = list => { for (let i = list.length - 1; i > 0; i--) { const j = random(0, i); [list[i], list[j]] = [list[j], list[i]]; } return list; };

function confetti(host) {
  const colors = ["#22e6ff", "#ff3df2", "#9dff4a", "#ffb020", "#8b5cff", "#ff5d73"];
  const layer = element("div", { class: "playpen-confetti", "aria-hidden": "true" });
  for (let i = 0; i < 28; i++) {
    const bit = element("i");
    bit.style.setProperty("--x", `${random(-160, 160)}px`);
    bit.style.setProperty("--y", `${random(-170, -40)}px`);
    bit.style.setProperty("--r", `${random(-240, 240)}deg`);
    bit.style.background = colors[i % colors.length];
    layer.append(bit);
  }
  host.append(layer);
  setTimeout(() => layer.remove(), 1200);
}

function numberBlaster(host, award) {
  const levels = {
    "Add to 10": () => { const a = random(0, 10), b = random(0, 10 - a); return [`${a} + ${b}`, a + b]; },
    "Add to 20": () => { const a = random(2, 15), b = random(2, 20 - a); return [`${a} + ${b}`, a + b]; },
    "Take away": () => { const a = random(5, 20), b = random(1, a); return [`${a} − ${b}`, a - b]; },
    "Times tables": () => { const a = random(2, 10), b = random(2, 10); return [`${a} × ${b}`, a * b]; },
  };
  let level = "Add to 10", streak = 0, fuel = 0, answer;
  const picker = element("div", { class: "playpen-levels", role: "group", "aria-label": "Number Blaster level" });
  const question = element("p", { class: "blaster-question", "aria-live": "polite" });
  const options = element("div", { class: "blaster-options" });
  const meter = element("div", { class: "blaster-fuel", role: "progressbar", "aria-label": "Rocket fuel", "aria-valuemin": "0", "aria-valuemax": "10" },
    element("span"));
  const feedback = element("p", { class: "playpen-feedback", role: "status" });
  for (const name of Object.keys(levels)) {
    picker.append(element("button", { type: "button", onclick: () => { level = name; streak = fuel = 0; draw(); next(); } }, name));
  }
  function draw() {
    for (const button of picker.children) button.setAttribute("aria-pressed", String(button.textContent === level));
    meter.firstChild.style.width = `${fuel * 10}%`;
    meter.setAttribute("aria-valuenow", String(fuel));
  }
  function next() {
    const [text, value] = levels[level]();
    answer = value;
    question.textContent = `${text} = ?`;
    const choices = new Set([value]);
    while (choices.size < 4) choices.add(Math.max(0, value + random(-5, 5)));
    options.replaceChildren(...shuffle([...choices]).map((choice, index) =>
      element("button", { type: "button", class: `blaster-option tone-${index}`, onclick: event => pick(choice, event.currentTarget) }, String(choice))));
  }
  function pick(choice, button) {
    if (choice === answer) {
      streak += 1;
      fuel += 1;
      award(1);
      button.classList.add("is-right");
      if (fuel >= 10) {
        fuel = 0;
        feedback.textContent = "🚀 Blast off! Rocket fully fuelled!";
        sound("levelup");
        confetti(host);
      } else {
        feedback.textContent = streak >= 3 ? `🔥 ${streak} in a row!` : "Correct!";
        sound("correct");
      }
      draw();
      setTimeout(next, 450);
    } else {
      streak = 0;
      button.classList.add("is-wrong");
      button.disabled = true;
      feedback.textContent = "Nearly! Try another one.";
      sound("wrong");
    }
  }
  host.replaceChildren(element("h3", {}, "🚀 Number Blaster"),
    element("p", { class: "playpen-hint" }, "Answer 10 to fill the rocket with fuel."), picker, question, options, meter, feedback);
  draw();
  next();
}

function makeTen(host, award) {
  let target = 10, first, cleared = 0;
  const board = element("div", { class: "maketen-board", role: "group", "aria-label": "Number tiles" });
  const feedback = element("p", { class: "playpen-feedback", role: "status" });
  const targets = element("div", { class: "playpen-levels", role: "group", "aria-label": "Make Ten target" });
  for (const value of [10, 20]) {
    targets.append(element("button", { type: "button", onclick: () => { target = value; deal(); } }, `Make ${value}`));
  }
  function deal() {
    for (const button of targets.children) button.setAttribute("aria-pressed", String(button.textContent === `Make ${target}`));
    const values = [];
    for (let i = 0; i < 6; i++) { const a = random(1, target - 1); values.push(a, target - a); }
    first = undefined;
    cleared = 0;
    board.replaceChildren(...shuffle(values).map((value, index) =>
      element("button", { type: "button", class: `maketen-tile tone-${index % 6}`, onclick: event => tap(event.currentTarget, value) }, String(value))));
    feedback.textContent = `Tap two numbers that make ${target}.`;
  }
  function tap(tile, value) {
    if (tile === first?.tile) { tile.classList.remove("is-picked"); first = undefined; return; }
    if (!first) { first = { tile, value }; tile.classList.add("is-picked"); return; }
    if (first.value + value === target) {
      for (const done of [first.tile, tile]) { done.classList.add("is-gone"); done.disabled = true; }
      cleared += 2;
      award(1);
      if (cleared === board.children.length) {
        feedback.textContent = "🌟 Board cleared! Here comes a new one.";
        sound("levelup");
        confetti(host);
        setTimeout(deal, 1100);
      } else {
        feedback.textContent = `${first.value} + ${value} = ${target}. Brilliant!`;
        sound("correct");
      }
    } else {
      feedback.textContent = `${first.value} + ${value} = ${first.value + value}. Try another pair.`;
      sound("wrong");
      first.tile.classList.remove("is-picked");
    }
    first = undefined;
  }
  host.replaceChildren(element("h3", {}, "🔟 Make Ten"), targets, board, feedback);
  deal();
}

function spaceDice(host, award) {
  const tray = element("div");
  const dice = createDice(tray, 2);
  const question = element("p", { class: "blaster-question", "aria-live": "polite" }, "Roll the dice!");
  const options = element("div", { class: "blaster-options" });
  const feedback = element("p", { class: "playpen-feedback", role: "status" });
  const roll = element("button", { type: "button", class: "dice-roll-button", onclick: async () => {
    roll.disabled = true;
    options.replaceChildren();
    feedback.textContent = "";
    question.textContent = "Rolling…";
    const [a, b] = await dice.roll();
    question.textContent = `${a} + ${b} = ?`;
    const total = a + b;
    const choices = new Set([total]);
    while (choices.size < 4) choices.add(Math.max(2, Math.min(12, total + random(-3, 3))));
    options.replaceChildren(...shuffle([...choices]).map((choice, index) => element("button", {
      type: "button", class: `blaster-option tone-${index}`, onclick: event => {
        if (choice === total) {
          award(1);
          event.currentTarget.classList.add("is-right");
          feedback.textContent = total === 12 ? "🎉 Double six! Amazing!" : "Correct! Roll again!";
          sound(total === 12 ? "levelup" : "correct");
          if (a === b) confetti(host);
          for (const button of options.children) button.disabled = true;
          roll.disabled = false;
        } else {
          event.currentTarget.classList.add("is-wrong");
          event.currentTarget.disabled = true;
          feedback.textContent = "Count the dots again!";
          sound("wrong");
        }
      } }, String(choice))));
  } }, "🎲 Roll the dice");
  host.replaceChildren(element("h3", {}, "🎲 Space Dice"),
    element("p", { class: "playpen-hint" }, "Roll two dice and add up the dots. Doubles make confetti!"), tray, roll, question, options, feedback);
}

async function englishBlox(host) {
  host.replaceChildren(element("h3", {}, "🧱 English Blox"), element("p", { class: "playpen-hint" }, "Loading the word game…"));
  let ready = false;
  try { ready = (await fetch(engtURL, { method: "HEAD", cache: "no-store" })).ok; } catch { ready = false; }
  if (!host.isConnected) return;
  if (!ready) {
    host.replaceChildren(element("h3", {}, "🧱 English Blox"),
      element("p", { class: "playpen-hint" }, "English Blox is getting ready to launch. Try Number Blaster or Make Ten for now!"));
    return;
  }
  host.replaceChildren(element("h3", {}, "🧱 English Blox"),
    element("p", { class: "playpen-hint" }, "Words fall like blocks — say or type them before they stack up!"),
    element("iframe", { class: "playpen-engt", title: "English Blox game", src: engtURL,
      allow: "microphone; autoplay; fullscreen", loading: "lazy", referrerpolicy: "no-referrer" }));
}

export function mountPlaypen(host) {
  const games = { blaster: ["🚀", "Number Blaster", numberBlaster], maketen: ["🔟", "Make Ten", makeTen], dice: ["🎲", "Space Dice", spaceDice], engt: ["🧱", "English Blox", englishBlox] };
  let stars = 0;
  try { stars = Number(localStorage.getItem(starsKey)) || 0; } catch { /* Stars reset each visit. */ }
  const starCount = element("span", {}, String(stars));
  const status = element("p", { class: "playpen-status", role: "status" }, "Pick a game. We’ll tell you the moment your teacher arrives!");
  const stage = element("div", { class: "playpen-stage" });
  const tabs = element("div", { class: "playpen-tabs", role: "group", "aria-label": "Play pen games" });
  const banner = element("div", { class: "playpen-arrival", role: "alert", hidden: true });
  let current;
  const award = amount => {
    stars += amount;
    starCount.textContent = String(stars);
    try { localStorage.setItem(starsKey, String(stars)); } catch { /* Stars stay for this visit. */ }
  };
  function open(key) {
    current = key;
    for (const tab of tabs.children) tab.setAttribute("aria-pressed", String(tab.dataset.game === key));
    games[key][2](stage, award);
  }
  for (const [key, [icon, name]] of Object.entries(games)) {
    tabs.append(element("button", { type: "button", class: `playpen-tab game-${key}`, onclick: () => open(key) },
      element("span", { class: "playpen-tab-icon", "aria-hidden": "true" }, icon), name));
    tabs.lastChild.dataset.game = key;
  }
  host.className = "playpen";
  host.setAttribute("aria-label", "Play pen");
  host.replaceChildren(
    element("div", { class: "playpen-hero" },
      element("img", { class: "playpen-rocket", src: new URL("./rocket.svg", import.meta.url).href, alt: "" }),
      element("div", {},
        element("p", { class: "hud-kicker", "aria-hidden": "true" }, "Play pen · Cadet games"),
        element("h2", {}, "Play while you wait for your teacher"),
        status),
      element("p", { class: "playpen-stars", "aria-label": "Stars collected" }, "⭐ ", starCount)),
    banner, tabs, stage);
  open("blaster");
  let wasHere = false;
  return {
    teacherHere(here) {
      host.classList.toggle("playpen-docked", here);
      if (here) {
        wasHere = true;
        banner.hidden = false;
        banner.textContent = "🚀 Your teacher is here! Time for class.";
        sound("arrive");
        if (current === "engt") open("blaster");
        setTimeout(() => { banner.hidden = true; }, 6000);
        status.textContent = "Class is on! The play pen will be here after the lesson.";
      } else {
        banner.hidden = true;
        status.textContent = wasHere
          ? "Your teacher stepped away. Keep playing until they’re back!"
          : "Pick a game. We’ll tell you the moment your teacher arrives!";
      }
    },
  };
}
