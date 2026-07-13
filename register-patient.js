// ===== Register Patient (intake entry) =====

const PENDING_PATIENT_KEY = "pendingPatient";

const form = document.getElementById("register-patient-form");
const resetBtn = document.getElementById("resetRegisterBtn");
const registerBtn = document.getElementById("registerPatientBtn");
const intakeToast = document.getElementById("intake-toast");

function showToast(message) {
  if (!intakeToast) return;
  intakeToast.textContent = message;
  intakeToast.classList.add("visible");
  window.clearTimeout(showToast._timer);
  showToast._timer = window.setTimeout(() => {
    intakeToast.classList.remove("visible");
  }, 3500);
}

function readPatientFromForm() {
  const data = new FormData(form);
  return {
    firstName: String(data.get("firstName") || "").trim(),
    surname: String(data.get("surname") || "").trim(),
    dateOfBirth: String(data.get("dateOfBirth") || "").trim(),
    phone: String(data.get("phone") || "").trim(),
    address: String(data.get("address") || "").trim(),
    emergencyContact: String(data.get("emergencyContact") || "").trim(),
    emergencyPhone: String(data.get("emergencyPhone") || "").trim(),
    emergencyRelationship: String(data.get("emergencyRelationship") || "").trim(),
  };
}

function buildFullName(patient) {
  return `${patient.firstName} ${patient.surname}`.trim();
}

function validatePatient(patient) {
  const required = [
    ["firstName", "Patient first name"],
    ["surname", "Patient surname"],
    ["dateOfBirth", "Date of birth"],
    ["phone", "Phone"],
    ["address", "Home address"],
    ["emergencyContact", "Emergency contact"],
    ["emergencyPhone", "Emergency phone"],
    ["emergencyRelationship", "Emergency contact relationship"],
  ];

  for (const [key, label] of required) {
    if (!patient[key]) {
      return `${label} is required.`;
    }
  }
  return null;
}

function resetForm() {
  form.reset();
  showToast("Form cleared.");
}

function registerPatient(event) {
  event.preventDefault();

  const patient = readPatientFromForm();
  const error = validatePatient(patient);
  if (error) {
    alert(error);
    return;
  }

  const pendingPatient = {
    ...patient,
    fullName: buildFullName(patient),
    registeredAt: new Date().toISOString(),
  };

  try {
    sessionStorage.setItem(PENDING_PATIENT_KEY, JSON.stringify(pendingPatient));
  } catch (storageError) {
    console.error("Could not save pending patient:", storageError);
    alert("Could not save patient details. Please try again.");
    return;
  }

  registerBtn.disabled = true;
  registerBtn.textContent = "Continuing...";
  showToast("Patient registered. Opening AI diagnosis...");
  window.location.href = "/diagnosis.html";
}

MediQueueAuth.ready.then((user) => {
  if (!user) return;

  form.addEventListener("submit", registerPatient);
  resetBtn.addEventListener("click", resetForm);
});
