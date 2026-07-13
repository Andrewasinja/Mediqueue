// ===== MediQueue Login =====

const loginForm = document.getElementById("login-form");
const loginEmail = document.getElementById("login-email");
const loginPassword = document.getElementById("login-password");
const loginBtn = document.getElementById("login-btn");
const loginError = document.getElementById("login-error");
const helpToggle = document.getElementById("login-help-toggle");
const helpPanel = document.getElementById("login-help-panel");

const AuthUI = window.MediQueueAuthUI;

function setLoading(isLoading) {
  loginBtn.disabled = isLoading;
  loginBtn.classList.toggle("is-loading", isLoading);
}

function showError(message) {
  loginError.textContent = message;
  loginError.hidden = false;
}

function hideError() {
  loginError.hidden = true;
}

async function handleLogin(event) {
  event.preventDefault();
  hideError();

  const email = loginEmail.value.trim();
  const password = loginPassword.value;

  if (!email || !password) {
    showError("Invalid email or password");
    return;
  }

  setLoading(true);

  try {
    const response = await fetch(AuthUI.apiUrl("/api/auth/login"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ email, password }),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok || !data.success || !data.user) {
      showError(data.message || "Invalid email or password");
      return;
    }

    sessionStorage.setItem("mediqueueUser", JSON.stringify(data.user));
    AuthUI.redirectForRole(data.user.role);
  } catch (error) {
    console.error("Login failed:", error);
    showError("Invalid email or password");
  } finally {
    setLoading(false);
  }
}

function toggleHelpPanel() {
  const isOpen = helpToggle.getAttribute("aria-expanded") === "true";
  helpToggle.setAttribute("aria-expanded", String(!isOpen));
  helpPanel.hidden = isOpen;
  helpPanel.classList.toggle("is-open", !isOpen);
}

loginForm.addEventListener("submit", handleLogin);

loginPassword.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    handleLogin(event);
  }
});

helpToggle.addEventListener("click", toggleHelpPanel);

document.addEventListener("click", (event) => {
  if (
    helpPanel.hidden ||
    helpPanel.contains(event.target) ||
    helpToggle.contains(event.target)
  ) {
    return;
  }
  helpToggle.setAttribute("aria-expanded", "false");
  helpPanel.hidden = true;
  helpPanel.classList.remove("is-open");
});

AuthUI.showAuthErrorFromQuery(loginError);
AuthUI.setupGoogleAuthButton({ buttonId: "google-login-btn", dividerId: "login-divider" });
AuthUI.checkExistingSession();
