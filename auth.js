// ===== MediQueue Shared Auth & Navigation =====

const ROLE_HOME = {
  clinician: "/intake.html",
  dho: "/dho-dashboard.html",
  admin: "/admin.html",
};

const NAV_ITEMS = [
  { id: "intake", href: "/intake.html", label: "Patient Intake", roles: ["clinician"] },
  { id: "dashboard", href: "/dashboard.html", label: "Dashboard", roles: ["clinician"] },
  {
    id: "dho",
    href: "/dho-dashboard.html",
    label: "DHO Command",
    roles: ["dho"],
    executive: true,
  },
  { id: "admin", href: "/admin.html", label: "Admin", roles: ["admin"] },
];

const MediQueueAuth = {
  user: null,

  apiUrl(path) {
    const needsFallback =
      window.location.protocol === "file:" ||
      (window.location.hostname === "localhost" &&
        window.location.port &&
        window.location.port !== "3000");
    return `${needsFallback ? "http://localhost:3000" : ""}${path}`;
  },

  async fetchCurrentUser() {
    try {
      const response = await fetch(this.apiUrl("/api/auth/me"), { credentials: "include" });
      if (!response.ok) {
        return null;
      }
      const data = await response.json();
      if (!data.success || !data.user) {
        return null;
      }
      this.user = data.user;
      sessionStorage.setItem("mediqueueUser", JSON.stringify(data.user));
      return data.user;
    } catch (error) {
      console.warn("Auth check failed:", error);
      return null;
    }
  },

  getCachedUser() {
    try {
      const raw = sessionStorage.getItem("mediqueueUser");
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },

  roleLabel(role) {
    const labels = {
      clinician: "Clinician",
      dho: "District Health Officer",
      admin: "Administrator",
    };
    return labels[role] || role;
  },

  renderNavbar(activeNav, user) {
    const navEl = document.getElementById("app-nav");
    if (!navEl) return;

    if (!user) {
      navEl.innerHTML = `
        <a href="/login.html" class="nav-link nav-link-signin">Sign In</a>
      `;
      return;
    }

    navEl.innerHTML = NAV_ITEMS.filter((item) => item.roles.includes(user.role))
      .map(
        (item) => `
        <a href="${item.href}" class="nav-link ${item.executive ? "nav-link-executive" : ""} ${activeNav === item.id ? "active" : ""}">
          ${item.label}
        </a>
      `
      )
      .join("");
  },

  renderUserMenu(user) {
    const menuEl = document.getElementById("app-user-menu");
    if (!menuEl) return;

    if (!user) {
      menuEl.innerHTML = "";
      return;
    }

    const contextLine = user.clinic
      ? user.clinic
      : user.district
        ? `${user.district} District`
        : "System access";

    menuEl.innerHTML = `
      <div class="user-menu">
        <button type="button" class="user-menu-trigger" id="user-menu-trigger" aria-expanded="false" aria-haspopup="true">
          <span class="user-avatar">${user.name.charAt(0)}</span>
          <span class="user-menu-label">
            <span class="user-menu-name">${user.name}</span>
            <span class="user-menu-role">${this.roleLabel(user.role)}</span>
          </span>
          <svg class="user-menu-chevron" width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
            <path d="M3 5L7 9L11 5" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/>
          </svg>
        </button>
        <div class="user-menu-panel" id="user-menu-panel" hidden>
          <div class="user-menu-section">
            <p class="user-menu-section-title">Account Profile</p>
            <dl class="user-profile-list">
              <div><dt>Name</dt><dd>${user.name}</dd></div>
              <div><dt>Email</dt><dd>${user.email}</dd></div>
              <div><dt>Role</dt><dd>${this.roleLabel(user.role)}</dd></div>
              <div><dt>Assignment</dt><dd>${contextLine}</dd></div>
            </dl>
          </div>
          <div class="user-menu-section user-menu-settings">
            <p class="user-menu-section-title">Settings</p>
            <div class="theme-setting">
              <span class="theme-setting-label">Appearance</span>
              ${window.MediQueueTheme?.segmentedControlHtml() || ""}
            </div>
          </div>
          <div class="user-menu-actions">
            <button type="button" class="btn btn-secondary btn-sm user-menu-logout" id="logout-btn">Log Out</button>
          </div>
        </div>
      </div>
    `;

    const trigger = document.getElementById("user-menu-trigger");
    const panel = document.getElementById("user-menu-panel");
    const logoutBtn = document.getElementById("logout-btn");

    trigger?.addEventListener("click", (event) => {
      event.stopPropagation();
      const isOpen = trigger.getAttribute("aria-expanded") === "true";
      trigger.setAttribute("aria-expanded", String(!isOpen));
      panel.hidden = isOpen;
      panel.classList.toggle("is-open", !isOpen);
    });

    logoutBtn?.addEventListener("click", () => this.logout());

    window.MediQueueTheme?.bindSegmentedControl(panel);

    document.addEventListener("click", (event) => {
      if (!panel || panel.hidden) return;
      if (trigger?.contains(event.target) || panel.contains(event.target)) return;
      trigger.setAttribute("aria-expanded", "false");
      panel.hidden = true;
      panel.classList.remove("is-open");
    });
  },

  async logout() {
    try {
      await fetch(this.apiUrl("/api/auth/logout"), {
        method: "POST",
        credentials: "include",
      });
    } catch (error) {
      console.warn("Logout request failed:", error);
    }
    sessionStorage.removeItem("mediqueueUser");
    sessionStorage.removeItem("latestTriageId");
    sessionStorage.removeItem("latestTriageInventory");
    this.user = null;
    window.location.href = "/login.html";
  },

  renderGuestHome() {
    const heroActions = document.getElementById("hero-actions");
    if (heroActions) {
      heroActions.innerHTML = `
        <a href="/login.html" class="btn btn-primary btn-large">Sign In to MediQueue</a>
        <a href="/register.html" class="btn btn-secondary btn-large">Create an Account</a>
      `;
    }

    const statsSection = document.getElementById("stats-section");
    if (statsSection) {
      statsSection.hidden = true;
    }
  },

  async initPage(options = {}) {
    const { activeNav = "", roles = null, guestPage = false } = options;
    const user = (await this.fetchCurrentUser()) || this.getCachedUser();

    if (roles && roles.length > 0) {
      if (!user) {
        window.location.href = "/login.html";
        return null;
      }
      if (!roles.includes(user.role)) {
        window.location.href = ROLE_HOME[user.role] || "/login.html";
        return null;
      }
      this.user = user;
    }

    if (guestPage) {
      if (user) {
        window.location.href = ROLE_HOME[user.role] || "/login.html";
        return null;
      }
      this.renderNavbar(activeNav, null);
      this.renderUserMenu(null);
      this.renderGuestHome();
      return null;
    }

    this.renderNavbar(activeNav, user);
    this.renderUserMenu(user);
    return user;
  },

  async loadHomeStats() {
    try {
      const [logsRes, diseasesRes] = await Promise.all([
        fetch(this.apiUrl("/api/logs"), { credentials: "include" }),
        fetch(this.apiUrl("/api/diseases")),
      ]);

      if (!logsRes.ok) return;

      const logs = await logsRes.json();
      const diseases = diseasesRes.ok ? await diseasesRes.json() : [];

      const totalEl = document.getElementById("totalPatients");
      const criticalEl = document.getElementById("criticalCases");
      const diseaseEl = document.getElementById("diseaseCount");

      if (totalEl) totalEl.textContent = logs.length || 0;
      if (criticalEl) {
        criticalEl.textContent = logs.filter((log) => log.priority === "high").length || 0;
      }
      if (diseaseEl) diseaseEl.textContent = diseases.length || 0;
    } catch (error) {
      console.error("Failed to load home stats:", error);
    }
  },

  withCredentials(fetchOptions = {}) {
    return { credentials: "include", ...fetchOptions };
  },
};

window.MediQueueAuth = MediQueueAuth;

let resolveAuthReady;
MediQueueAuth.ready = new Promise((resolve) => {
  resolveAuthReady = resolve;
});

document.addEventListener("DOMContentLoaded", async () => {
  const body = document.body;
  const activeNav = body.dataset.activeNav || "";
  const roles = body.dataset.authRoles
    ? body.dataset.authRoles.split(",").map((role) => role.trim()).filter(Boolean)
    : null;
  const guestPage = body.dataset.guestPage === "true";

  const user = await MediQueueAuth.initPage({ activeNav, roles, guestPage });
  resolveAuthReady(user);
});
