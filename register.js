// ===== MediQueue Registration =====

const registerForm = document.getElementById("register-form");
const registerName = document.getElementById("register-name");
const registerEmail = document.getElementById("register-email");
const registerRole = document.getElementById("register-role");
const registerClinic = document.getElementById("register-clinic");
const registerDistrict = document.getElementById("register-district");
const registerClinicField = document.getElementById("register-clinic-field");
const registerDistrictField = document.getElementById("register-district-field");
const registerPassword = document.getElementById("register-password");
const registerConfirm = document.getElementById("register-confirm");
const registerBtn = document.getElementById("register-btn");
const registerError = document.getElementById("register-error");

const AuthUI = window.MediQueueAuthUI;

function setLoading(isLoading) {
  registerBtn.disabled = isLoading;
  registerBtn.classList.toggle("is-loading", isLoading);
}

function showError(message) {
  registerError.textContent = message;
  registerError.hidden = false;
}

function hideError() {
  registerError.hidden = true;
}

function updateRoleFields() {
  const isClinician = registerRole.value === "clinician";
  registerClinicField.hidden = !isClinician;
  registerDistrictField.hidden = isClinician;
  registerClinic.required = isClinician;
  registerDistrict.required = !isClinician;
}

async function handleRegister(event) {
  event.preventDefault();
  hideError();

  if (registerPassword.value !== registerConfirm.value) {
    showError("Passwords do not match.");
    return;
  }

  setLoading(true);

  try {
    const response = await fetch(AuthUI.apiUrl("/api/auth/register"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        name: registerName.value.trim(),
        email: registerEmail.value.trim(),
        password: registerPassword.value,
        role: registerRole.value,
        clinic: registerClinic.value.trim(),
        district: registerDistrict.value.trim(),
      }),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok || !data.success || !data.user) {
      showError(data.message || "Could not create account.");
      return;
    }

    sessionStorage.setItem("mediqueueUser", JSON.stringify(data.user));
    AuthUI.redirectForRole(data.user.role);
  } catch (error) {
    console.error("Registration failed:", error);
    showError("Could not create account. Please try again.");
  } finally {
    setLoading(false);
  }
}

registerRole.addEventListener("change", updateRoleFields);
registerForm.addEventListener("submit", handleRegister);

updateRoleFields();
AuthUI.showAuthErrorFromQuery(registerError);
AuthUI.setupGoogleAuthButton({ buttonId: "google-register-btn", dividerId: "register-divider" });
AuthUI.checkExistingSession();
