// ===== MediQueue Theme (dark / light / system) =====

const THEME_STORAGE_KEY = "mediqueue-theme";
const THEME_OPTIONS = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "system", label: "System" },
];

function getStoredPreference() {
  const stored = localStorage.getItem(THEME_STORAGE_KEY);
  return THEME_OPTIONS.some((option) => option.id === stored) ? stored : "light";
}

function getSystemTheme() {
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function getResolvedTheme() {
  const preference = getStoredPreference();
  return preference === "system" ? getSystemTheme() : preference;
}

function themeIconMarkup(resolved) {
  if (resolved === "light") {
    return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="4.5" stroke="currentColor" stroke-width="1.75"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/></svg>`;
  }
  return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M21 14.5A8.5 8.5 0 0 1 9.5 3 7 7 0 1 0 21 14.5Z" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"/></svg>`;
}

function updateCircleToggleIcons(resolved) {
  document.querySelectorAll("[data-theme-circle-toggle]").forEach((button) => {
    button.innerHTML = themeIconMarkup(resolved);
    const next = resolved === "light" ? "dark" : "light";
    button.setAttribute("aria-label", `Switch to ${next} mode`);
    button.title = `Switch to ${next} mode`;
  });
}

function applyTheme() {
  const preference = getStoredPreference();
  const resolved = preference === "system" ? getSystemTheme() : preference;
  document.documentElement.setAttribute("data-theme", resolved);
  document.documentElement.setAttribute("data-theme-preference", preference);

  document.querySelectorAll("[data-theme-option]").forEach((button) => {
    const isActive = button.getAttribute("data-theme-option") === preference;
    button.classList.toggle("is-active", isActive);
    button.setAttribute("aria-pressed", String(isActive));
  });

  updateCircleToggleIcons(resolved);
}

function setPreference(preference) {
  localStorage.setItem(THEME_STORAGE_KEY, preference);
  applyTheme();
}

function toggleLightDark() {
  const resolved = getResolvedTheme();
  setPreference(resolved === "light" ? "dark" : "light");
}

function createCircleToggle({ id, className = "" } = {}) {
  const resolved = getResolvedTheme();
  const button = document.createElement("button");
  button.type = "button";
  button.className = `theme-circle-toggle ${className}`.trim();
  button.dataset.themeCircleToggle = "true";
  if (id) button.id = id;
  button.innerHTML = themeIconMarkup(resolved);
  const next = resolved === "light" ? "dark" : "light";
  button.setAttribute("aria-label", `Switch to ${next} mode`);
  button.title = `Switch to ${next} mode`;
  button.addEventListener("click", toggleLightDark);
  return button;
}

function segmentedControlHtml() {
  return `
    <div class="theme-segmented" role="group" aria-label="Color theme">
      ${THEME_OPTIONS.map(
        (option) => `
        <button
          type="button"
          class="theme-segmented-btn"
          data-theme-option="${option.id}"
          aria-pressed="false"
        >${option.label}</button>
      `
      ).join("")}
    </div>
  `;
}

function bindSegmentedControl(root) {
  if (!root) return;
  root.querySelectorAll("[data-theme-option]").forEach((button) => {
    button.addEventListener("click", () => {
      setPreference(button.getAttribute("data-theme-option"));
    });
  });
  applyTheme();
}

function renderNavToggle() {
  const wrap = document.querySelector(".nav-links-wrap");
  if (!wrap || document.getElementById("theme-nav-toggle")) return;

  const container = document.createElement("div");
  container.className = "theme-nav-control";
  container.append(createCircleToggle({ id: "theme-nav-toggle" }));
  wrap.insertBefore(container, wrap.firstChild);
}

function renderLoginToggle() {
  const shell = document.querySelector(".login-shell");
  if (!shell || document.getElementById("theme-login-toggle")) return;

  shell.append(createCircleToggle({ id: "theme-login-toggle", className: "theme-login-toggle" }));
}

function init() {
  applyTheme();
  renderNavToggle();
  renderLoginToggle();
}

applyTheme();

window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
  if (getStoredPreference() === "system") {
    applyTheme();
  }
});

window.MediQueueTheme = {
  getPreference: getStoredPreference,
  getResolvedTheme,
  setPreference,
  toggleLightDark,
  applyTheme,
  segmentedControlHtml,
  bindSegmentedControl,
  init,
};

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
