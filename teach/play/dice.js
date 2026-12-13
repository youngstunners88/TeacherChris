// Neon 3D dice (CSS 3D cube). createDice(host, count) → { roll(values?) }.
// Faces: front 1, right 2, top 3, bottom 4, left 5, back 6.
const pips = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
const faceAt = { 1: "front", 2: "right", 3: "top", 4: "bottom", 5: "left", 6: "back" };
const turn = { 1: [0, 0], 2: [0, -90], 3: [-90, 0], 4: [90, 0], 5: [0, 90], 6: [0, 180] };
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");

function cube(tone) {
  const die = document.createElement("div");
  die.className = `dice-cube dice-tone-${tone}`;
  for (const [value, face] of Object.entries(faceAt)) {
    const side = document.createElement("div");
    side.className = `dice-face dice-${face}`;
    for (let cell = 1; cell <= 9; cell++) {
      const dot = document.createElement("i");
      if (pips[value].includes(cell)) dot.className = "dice-pip";
      side.append(dot);
    }
    die.append(side);
  }
  const wrap = document.createElement("div");
  wrap.className = "dice-wrap";
  wrap.append(die);
  return { wrap, die, spins: 0 };
}

export function createDice(host, count = 1) {
  host.classList.add("dice-tray");
  host.setAttribute("aria-hidden", "true");
  const dice = Array.from({ length: count }, (_, index) => cube(index));
  host.replaceChildren(...dice.map(entry => entry.wrap));
  dice.forEach(entry => { entry.die.style.transform = "rotateX(-20deg) rotateY(25deg)"; });
  return {
    roll(values = dice.map(() => 1 + Math.floor(Math.random() * 6))) {
      dice.forEach((entry, index) => {
        entry.spins += 2 + index;
        const [x, y] = turn[values[index]];
        const extra = reduceMotion.matches ? 0 : entry.spins * 360;
        entry.die.style.transition = reduceMotion.matches ? "none" : `transform ${1.1 + index * .2}s cubic-bezier(.2,.75,.25,1)`;
        entry.die.style.transform = `rotateX(${x - extra}deg) rotateY(${y + extra}deg)`;
        entry.wrap.classList.remove("dice-landed");
        void entry.wrap.offsetWidth;
        entry.wrap.classList.add("dice-rolling");
      });
      return new Promise(resolve => setTimeout(() => {
        dice.forEach(entry => { entry.wrap.classList.remove("dice-rolling"); entry.wrap.classList.add("dice-landed"); });
        resolve(values);
      }, reduceMotion.matches ? 0 : 1100 + count * 200));
    },
  };
}
