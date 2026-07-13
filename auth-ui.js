// ===== Shared auth UI helpers =====

(function () {
  const ROLE_REDIRECTS = {
    clinician: "/intake.html",
    dho: "/dho-dashboard.html",
    admin: "/admin.html",
  };

  function apiUrl(path) {
    const needsFallback =
      window.location.protocol === "file:" ||
      (window.location.hostname === "localhost" &&
        window.location.port &&
        window.location.port !== "3000");
    return `${needsFallback ? "http://localhost:3000" : ""}${path}`;
  }

  function redirectForRole(role) {
    const destination = ROLE_REDIRECTS[role];
    window.location.href = destination || "/login.html";
  }

  function showAuthErrorFromQuery(errorEl) {
    if (!errorEl) return;

    const params = new URLSearchParams(window.location.search);
    const error = params.get("error");

    const messages = {
      google: "Google sign-in failed. Please try again.",
      google_disabled: "Google sign-in is not configured on this server.",
    };

    if (error && messages[error]) {
      errorEl.textContent = messages[error];
      errorEl.hidden = false;
    }
  }

  async function setupGoogleAuthButton({ buttonId, dividerId } = {}) {
    const googleBtn = buttonId ? document.getElementById(buttonId) : null;
    const divider = dividerId ? document.getElementById(dividerId) : null;

    if (!googleBtn) return;

    try {
      const response = await fetch(apiUrl("/api/auth/providers"), { credentials: "include" });
      if (!response.ok) return;

      const data = await response.json();
      if (!data.google) return;

      googleBtn.hidden = false;
      googleBtn.href = apiUrl("/api/auth/google");
      if (divider) {
        divider.hidden = false;
      }
    } catch (error) {
      console.warn("Could not load auth providers:", error);
    }
  }

  async function checkExistingSession() {
    try {
      const response = await fetch(apiUrl("/api/auth/me"), { credentials: "include" });
      if (!response.ok) return;
      const data = await response.json();
      if (data.success && data.user?.role) {
        redirectForRole(data.user.role);
      }
    } catch (error) {
      console.warn("Session check skipped:", error);
    }
  }

  window.MediQueueAuthUI = {
    apiUrl,
    redirectForRole,
    showAuthErrorFromQuery,
    setupGoogleAuthButton,
    checkExistingSession,
  };
})();
