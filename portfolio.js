const menu = document.querySelector("#mobileMenu");
const closeMenu = () => menu.classList.remove("open");
document.querySelector("#menuBtn").addEventListener("click", () => menu.classList.add("open"));
document.querySelector("#closeMenu").addEventListener("click", closeMenu);
menu.querySelectorAll("a").forEach(link => link.addEventListener("click", closeMenu));

const reveal = new IntersectionObserver(entries => {
  for (const { target, isIntersecting } of entries) {
    if (!isIntersecting) continue;
    target.classList.add("active");
    for (const bar of target.querySelectorAll(".skill-bar")) bar.style.width = bar.dataset.width + "%";
    reveal.unobserve(target);
  }
}, { threshold: 0.1 });
document.querySelectorAll(".reveal").forEach(item => reveal.observe(item));

const lightbox = document.querySelector("#lightbox");
const enlarged = document.querySelector("#lightbox-img");
const closeImage = () => lightbox.classList.remove("active");
lightbox.addEventListener("click", closeImage);
document.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    closeImage();
    closeMenu();
  }
});
for (const image of document.querySelectorAll("[data-lightbox-image]")) {
  const openImage = () => {
    enlarged.src = image.currentSrc || image.src;
    enlarged.alt = image.alt;
    lightbox.classList.add("active");
  };
  image.addEventListener("click", openImage);
  image.addEventListener("keydown", event => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openImage();
    }
  });
}
