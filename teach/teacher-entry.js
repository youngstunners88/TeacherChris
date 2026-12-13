if (window.self === window.top) {
  await import("./room.js?v=13");
} else {
  const link = document.createElement("a");
  link.href = new URL("./", location.href);
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = "Open the teacher classroom in a separate tab";
  document.body.replaceChildren(link);
}
