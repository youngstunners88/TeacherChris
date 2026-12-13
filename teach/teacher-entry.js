if (window.self === window.top) {
  await import("./room.js?v=22");
  import("./voice.js?v=22").then(({ mountVoice }) =>
    mountVoice(document.querySelector("#voice-command"), document.querySelector("#voice-toast"))).catch(() => {});
  // Decorative command-center layer; the room works without it.
  import("./fx.js?v=22").then(fx => fx.mountFx("teacher")).catch(() => {});
} else {
  const link = document.createElement("a");
  link.href = new URL("./", location.href);
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = "Open the teacher classroom in a separate tab";
  document.body.replaceChildren(link);
}
