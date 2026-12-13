// Teacher voice commands, after Teachers' Chair (VoiceCommandButton +
// orchestrator): Web Speech API in, spoken reply out, no API keys. Each
// command presses an existing control, so voice can do nothing the teacher's
// mouse could not. In Chrome the browser's speech service hears the audio.
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const numbers = { one: 1, won: 1, two: 2, to: 2, too: 2, three: 3, five: 5, "1": 1, "2": 2, "3": 3, "5": 5 };

function speak(text) {
  try {
    speechSynthesis.cancel();
    const line = new SpeechSynthesisUtterance(text);
    line.rate = 1.05;
    line.voice = speechSynthesis.getVoices().find(voice => voice.lang.startsWith("en")) ?? null;
    speechSynthesis.speak(line);
  } catch { /* Spoken replies are optional. */ }
}

const press = selector => {
  const control = document.querySelector(selector);
  if (!control || control.disabled || control.offsetParent === null) return false;
  control.click();
  return true;
};

function pickStudent(said) {
  const buttons = [...document.querySelectorAll("#students button")];
  const match = buttons.find(button => {
    const name = button.textContent.split("·")[0].trim().toLowerCase();
    return name && said.includes(name.split(" ")[0]);
  });
  if (match && !match.disabled) match.click();
  return match?.textContent.split("·")[0].trim();
}

const commands = [
  [/\b(next (white ?)?board|next page)\b/, () => press("[data-board-next]") && "Next whiteboard."],
  [/\b(previous|last|back) (white ?)?board\b/, () => press("[data-board-prev]") && "Previous whiteboard."],
  [/\broll\b.*\bdice?\b|\bdice\b/, () => press(".tool-dice") && "Rolling the dice!"],
  [/\b(pen|draw)\b/, () => press('[data-tool="ink"]') && "Pen ready."],
  [/\bselect\b/, () => press('[data-tool="select"]') && "Select tool."],
  [/\bundo\b/, () => press("[data-undo]") && "Undone."],
  [/\bstart (the )?(lesson|class)\b/, () => press("#start-lesson") && "Starting the lesson."],
  [/\b(copy|send) (the )?invite\b/, () => press("#copy-classroom") && "Invite copied."],
  [/\bwarning\b/, said => { const who = pickStudent(said); return press("#warning") && `Warning given${who ? ` to ${who}` : ""}.`; }],
  [/\b(give|award|add)\b.*\bpoints?\b|\bpoints? (to|for)\b|\bplus (one|two|three|five|\d)\b/, said => {
    const word = said.match(/\b(one|won|two|to|too|three|five|[1235])\b(?= points?| for| to|$)/)?.[1] ??
      said.match(/\bplus (one|two|three|five|\d)\b/)?.[1] ?? "one";
    const amount = numbers[word] ?? 1;
    const who = pickStudent(said);
    return press(`#actions [data-amount="${amount}"]`) && `${amount} ${amount === 1 ? "point" : "points"}${who ? ` for ${who}` : ""}!`;
  }],
];

export function mountVoice(button, toast) {
  if (!Recognition) {
    button.hidden = true;
    return;
  }
  let listening = false, recognition;
  const show = text => {
    toast.textContent = text;
    toast.hidden = false;
    clearTimeout(show.timer);
    show.timer = setTimeout(() => { toast.hidden = true; }, 4000);
  };
  button.onclick = () => {
    if (listening) { recognition?.stop(); return; }
    recognition = new Recognition();
    recognition.lang = "en-US";
    recognition.interimResults = false;
    recognition.maxAlternatives = 3;
    recognition.onstart = () => { listening = true; button.setAttribute("aria-pressed", "true"); show("🎙 Listening… try “give two points” or “next board”."); };
    recognition.onend = () => { listening = false; button.setAttribute("aria-pressed", "false"); };
    recognition.onerror = event => show(event.error === "not-allowed" ? "Allow the microphone to use voice commands." : "I didn’t catch that. Try again.");
    recognition.onresult = event => {
      const options = [...event.results[0]].map(alternative => alternative.transcript.toLowerCase().trim());
      for (const said of options) {
        for (const [pattern, run] of commands) {
          if (!pattern.test(said)) continue;
          const reply = run(said);
          if (reply) { show(`✅ “${said}” → ${reply}`); speak(reply); return; }
        }
      }
      const reply = "Sorry, I can’t do that here yet.";
      show(`🤔 “${options[0]}” — ${reply}`);
      speak(reply);
    };
    recognition.start();
  };
}
