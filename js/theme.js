(function () {
  const STORAGE_KEY = "cs-i18n-theme";
  const root = document.documentElement;

  function applyTheme(theme) {
    root.setAttribute("data-theme", theme);
    const btn = document.getElementById("themeToggle");
    if (btn) {
      btn.textContent = theme === "dark" ? "☀️ Светлая" : "🌙 Тёмная";
    }
  }

  const saved = localStorage.getItem(STORAGE_KEY);
  const preferred = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  applyTheme(saved || preferred);

  window.addEventListener("DOMContentLoaded", () => {
    applyTheme(root.getAttribute("data-theme") || "light");

    const ghLink = document.getElementById("githubRepoLink");
    if (ghLink) {
      ghLink.href = ["https://github.com", "moskvin73", "CircuitSolver-i18n"].join("/");
    }

    const btn = document.getElementById("themeToggle");
    if (btn) {
      btn.addEventListener("click", () => {
        const next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
        localStorage.setItem(STORAGE_KEY, next);
        applyTheme(next);
      });
    }
  });
})();
