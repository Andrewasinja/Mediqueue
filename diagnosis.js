// ===== Diagnosis Page — full-page AI chat =====

const PENDING_PATIENT_KEY = "pendingPatient";

const CLINICAL_PROMPTS = [
  {
    icon: "🌡",
    text: "Fever, cough, and fatigue",
    prompt: "Patient presents with fever, cough, and fatigue for several days.",
  },
  {
    icon: "❤",
    text: "Chest pain and breathlessness",
    prompt: "Patient reports chest pain and shortness of breath.",
  },
  {
    icon: "💧",
    text: "Diarrhea and dehydration",
    prompt: "Patient has watery diarrhea, nausea, and signs of dehydration.",
  },
];

let chatHistory = [];
let pendingPatient = null;
let loggedInUser = null;
let allSymptoms = [];
let selectedSymptoms = [];
let manualPickerMounted = false;

const symptomContainer = document.getElementById("symptomContainer");
const resetBtn = document.getElementById("resetBtn");
const submitBtn = document.getElementById("submitBtn");
const chatMessages = document.getElementById("chat-messages");
const chatEmptyState = document.getElementById("chat-empty-state");
const emptyStateGreetingText = document.getElementById("empty-state-greeting-text");
const emptyStateClinician = document.getElementById("empty-state-clinician");
const chatInput = document.getElementById("chat-input");
const chatSendBtn = document.getElementById("chat-send-btn");
const finishInterviewBtn = document.getElementById("finish-interview-btn");
const manualSymptomBtn = document.getElementById("manual-symptom-btn");
const intakeToast = document.getElementById("intake-toast");
const promptGrid = document.getElementById("diagnosis-prompts");

const patientRailName = document.getElementById("patient-rail-name");
const patientRailDob = document.getElementById("patient-rail-dob");
const patientRailPhone = document.getElementById("patient-rail-phone");
const patientRailAddress = document.getElementById("patient-rail-address");
const patientRailEmergency = document.getElementById("patient-rail-emergency");
const patientRailRelationship = document.getElementById("patient-rail-relationship");
const patientRailEmergencyPhone = document.getElementById("patient-rail-emergency-phone");

const previewSymptoms = document.getElementById("previewSymptoms");
const previewStatus = document.getElementById("previewStatus");

function loadPendingPatient() {
  try {
    const raw = sessionStorage.getItem(PENDING_PATIENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const fullName =
      String(parsed.fullName || "").trim() ||
      `${String(parsed.firstName || "").trim()} ${String(parsed.surname || "").trim()}`.trim();
    if (!fullName) return null;
    return { ...parsed, fullName };
  } catch (error) {
    console.warn("Invalid pending patient data:", error);
    return null;
  }
}

function showToast(message) {
  if (!intakeToast) return;
  intakeToast.textContent = message;
  intakeToast.classList.add("visible");
  window.clearTimeout(showToast._timer);
  showToast._timer = window.setTimeout(() => {
    intakeToast.classList.remove("visible");
  }, 4500);
}

function getTimeOfDayGreeting(date = new Date()) {
  const hour = date.getHours();
  if (hour >= 5 && hour < 12) return "Good morning";
  if (hour >= 12 && hour < 17) return "Good afternoon";
  return "Good evening";
}

function updateClinicianGreeting() {
  const greeting = getTimeOfDayGreeting();
  const clinicianName = loggedInUser?.name?.trim() || "Clinician";

  if (emptyStateGreetingText) {
    emptyStateGreetingText.textContent = greeting;
  }
  if (emptyStateClinician) {
    emptyStateClinician.textContent = clinicianName;
  }
}

function fillPatientRail() {
  if (!pendingPatient) return;

  patientRailName.textContent = pendingPatient.fullName;
  patientRailDob.textContent = pendingPatient.dateOfBirth || "—";
  patientRailPhone.textContent = pendingPatient.phone || "—";
  patientRailAddress.textContent = pendingPatient.address || "—";
  patientRailEmergency.textContent = pendingPatient.emergencyContact || "—";
  patientRailRelationship.textContent = pendingPatient.emergencyRelationship || "—";
  patientRailEmergencyPhone.textContent = pendingPatient.emergencyPhone || "—";
}

function hideEmptyState() {
  if (chatEmptyState) {
    chatEmptyState.hidden = true;
    chatEmptyState.style.display = "none";
  }
}

function showEmptyState() {
  if (chatEmptyState) {
    chatEmptyState.hidden = false;
    chatEmptyState.style.display = "";
  }
}

function hasConversation() {
  return chatHistory.some((entry) => entry.role === "user");
}

function appendBubble(role, text) {
  hideEmptyState();
  const bubble = document.createElement("div");
  bubble.className = `chat-bubble ${role === "user" ? "user" : "ai"}`;
  bubble.textContent = text;
  chatMessages.appendChild(bubble);
  chatMessages.scrollTop = chatMessages.scrollHeight;
  return bubble;
}

function showTypingIndicator() {
  hideEmptyState();
  const indicator = document.createElement("div");
  indicator.className = "chat-bubble ai typing-indicator";
  indicator.id = "chat-typing-indicator";
  indicator.innerHTML =
    '<span class="typing-dot"></span><span class="typing-dot"></span><span class="typing-dot"></span>';
  chatMessages.appendChild(indicator);
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

function removeTypingIndicator() {
  const indicator = document.getElementById("chat-typing-indicator");
  if (indicator) {
    indicator.remove();
  }
}

async function sendMessage(prefilledText) {
  const text = (prefilledText ?? chatInput.value).trim();
  if (!text) return;

  chatInput.value = "";
  appendBubble("user", text);
  chatHistory.push({ role: "user", content: text });
  updatePreview();

  chatSendBtn.disabled = true;
  showTypingIndicator();

  try {
    const response = await fetch("/api/ai/interview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ conversationHistory: chatHistory }),
    });

    const data = await response.json();
    removeTypingIndicator();

    if (!response.ok || !data.success) {
      appendBubble(
        "ai",
        data.message || "AI is temporarily offline. Finish the interview to extract symptoms manually."
      );
      return;
    }

    chatHistory.push({ role: "assistant", content: data.response });
    appendBubble("ai", data.response);
  } catch (error) {
    console.error("Interview failed:", error);
    removeTypingIndicator();
    appendBubble("ai", "AI is temporarily offline. Finish the interview to extract symptoms manually.");
  } finally {
    chatSendBtn.disabled = false;
  }
}

function selectSymptom(symptom) {
  if (symptom && !selectedSymptoms.includes(symptom)) {
    selectedSymptoms.push(symptom);
  }
}

function unselectSymptom(symptom) {
  selectedSymptoms = selectedSymptoms.filter((entry) => entry !== symptom);
}

// AI path — show extracted symptoms as a plain read-only list in the chat.
function showExtractedSymptoms(symptoms) {
  hideEmptyState();
  symptoms.forEach(selectSymptom);

  let card = document.getElementById("chat-symptom-card");
  if (!card) {
    card = document.createElement("div");
    card.id = "chat-symptom-card";
    card.className = "diagnosis-chat-symptom-card";
    chatMessages.appendChild(card);
  }

  card.innerHTML = `
    <div class="diagnosis-chat-symptom-header">
      <h3>Extracted symptoms</h3>
      <p>Symptoms identified from the interview.</p>
    </div>
    <ul class="diagnosis-chat-symptom-listing">
      ${selectedSymptoms.map((symptom) => `<li>${symptom}</li>`).join("")}
    </ul>
  `;

  chatMessages.scrollTop = chatMessages.scrollHeight;
  updatePreview();
}

// Manual path — checkbox picker for registering without the AI interview.
function mountManualSymptomPicker() {
  if (manualPickerMounted) {
    const existing = document.getElementById("chat-manual-picker");
    if (existing) existing.scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }

  if (allSymptoms.length === 0) {
    showToast("Symptom list is still loading — try again in a moment.");
    return;
  }

  hideEmptyState();
  const card = document.createElement("div");
  card.id = "chat-manual-picker";
  card.className = "diagnosis-chat-symptom-card";
  card.innerHTML = `
    <div class="diagnosis-chat-symptom-header">
      <h3>Select symptoms</h3>
      <p>Tick the symptoms that apply to register the patient without the AI interview.</p>
    </div>
    <div id="manual-symptom-list" class="diagnosis-chat-symptom-list"></div>
  `;
  chatMessages.appendChild(card);

  const list = card.querySelector("#manual-symptom-list");
  list.innerHTML = allSymptoms
    .map(
      (symptom) => `
      <label class="diagnosis-symptom-pill">
        <input
          type="checkbox"
          name="symptom"
          value="${symptom}"
          ${selectedSymptoms.includes(symptom) ? "checked" : ""}
        />
        <span>${symptom}</span>
      </label>
    `
    )
    .join("");

  list.querySelectorAll('input[name="symptom"]').forEach((checkbox) => {
    checkbox.addEventListener("change", (event) => {
      if (event.target.checked) {
        selectSymptom(event.target.value);
      } else {
        unselectSymptom(event.target.value);
      }
      updatePreview();
    });
  });

  manualPickerMounted = true;
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

async function finishInterview() {
  const userMessages = chatHistory
    .filter((entry) => entry.role === "user")
    .map((entry) => String(entry.content || "").trim())
    .filter(Boolean);

  if (userMessages.length === 0) {
    alert("Please complete the AI interview with at least one message before finishing.");
    return;
  }

  const combinedString = userMessages.join(" ");
  const originalBtnText = finishInterviewBtn.textContent;
  finishInterviewBtn.disabled = true;
  finishInterviewBtn.textContent = "Extracting symptoms...";

  try {
    const response = await fetch("/api/extract", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ text: combinedString }),
    });

    const data = await response.json();

    if (!data.symptoms || data.symptoms.length === 0) {
      mountManualSymptomPicker();
      alert(
        data.message ||
          "No symptoms could be extracted. Select symptoms manually in the chat card."
      );
      finishInterviewBtn.disabled = false;
      finishInterviewBtn.textContent = originalBtnText;
      return;
    }

    showExtractedSymptoms(data.symptoms);
    showToast("Symptoms extracted — review them in the chat.");
    finishInterviewBtn.textContent = "Symptoms Extracted";
  } catch (error) {
    console.error("Finish interview extraction failed:", error);
    alert("Failed to extract symptoms. Select symptoms manually in the chat card.");
    finishInterviewBtn.disabled = false;
    finishInterviewBtn.textContent = originalBtnText;
  }
}

async function loadSymptoms() {
  try {
    const response = await fetch("/api/symptoms", { credentials: "include" });
    allSymptoms = await response.json();
  } catch (error) {
    console.error("Failed to load symptoms:", error);
    showToast("Could not load symptom list.");
  }
}

function getSelectedSymptoms() {
  return [...new Set(selectedSymptoms)];
}

function updatePreview() {
  const symptoms = getSelectedSymptoms();

  if (symptoms.length > 0) {
    previewSymptoms.innerHTML = symptoms
      .map((s) => `<span class="preview-pill">${s}</span>`)
      .join("");
  } else {
    previewSymptoms.innerHTML = '<span class="empty-state">None selected</span>';
  }

  const isReady = pendingPatient?.fullName && symptoms.length > 0;
  if (isReady) {
    previewStatus.textContent = "Ready to submit";
    previewStatus.className = "preview-status preview-status-ready";
  } else if (symptoms.length > 0) {
    previewStatus.textContent = "Symptoms selected";
    previewStatus.className = "preview-status preview-status-progress";
  } else if (hasConversation()) {
    previewStatus.textContent = "Interview in progress";
    previewStatus.className = "preview-status preview-status-progress";
  } else {
    previewStatus.textContent = "Waiting for input";
    previewStatus.className = "preview-status";
  }
}

function buildPatientProfilePayload() {
  if (!pendingPatient) return null;
  return {
    firstName: pendingPatient.firstName || "",
    surname: pendingPatient.surname || "",
    dateOfBirth: pendingPatient.dateOfBirth || "",
    phone: pendingPatient.phone || "",
    address: pendingPatient.address || "",
    emergencyContact: pendingPatient.emergencyContact || "",
    emergencyPhone: pendingPatient.emergencyPhone || "",
    emergencyRelationship: pendingPatient.emergencyRelationship || "",
  };
}

async function submitPatient() {
  const name = pendingPatient?.fullName || "";
  const symptoms = getSelectedSymptoms();

  if (!name || symptoms.length === 0) {
    alert("Patient registration is required and at least one symptom must be selected.");
    return;
  }

  submitBtn.disabled = true;
  resetBtn.disabled = true;
  submitBtn.textContent = "Submitting...";
  showToast("Submitting patient and running prioritization...");

  try {
    const response = await fetch("/api/triage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        patientName: name,
        symptoms,
        patientProfile: buildPatientProfilePayload(),
      }),
    });

    let result;
    const responseText = await response.text();

    try {
      result = responseText ? JSON.parse(responseText) : {};
    } catch (parseError) {
      console.error("Invalid triage response:", responseText);
      throw new Error(
        response.ok
          ? "Server returned an invalid response."
          : "Server is unavailable. Run npm start and open http://localhost:3000/intake.html"
      );
    }

    if (!response.ok || !result.success) {
      alert(
        "Could not submit patient: " +
          (result.message || `Server error (${response.status}). Is the server running?`)
      );
      return;
    }

    try {
      sessionStorage.removeItem(PENDING_PATIENT_KEY);
      sessionStorage.setItem("latestTriageId", String(result.logId));
      sessionStorage.setItem(
        "latestTriageInventory",
        JSON.stringify({
          dispenseRecommendation: result.dispenseRecommendation ?? null,
        })
      );
    } catch (storageError) {
      console.warn("Could not save triage session data:", storageError);
    }

    window.location.href = "/dashboard.html";
  } catch (error) {
    console.error("Submit patient failed:", error);
    alert(error.message || "Failed to submit patient. Please try again.");
  } finally {
    submitBtn.disabled = false;
    resetBtn.disabled = false;
    submitBtn.textContent = "Submit Patient";
  }
}

function resetDiagnosis() {
  chatInput.value = "";
  chatHistory = [];
  selectedSymptoms = [];
  manualPickerMounted = false;

  const symptomCard = document.getElementById("chat-symptom-card");
  if (symptomCard) symptomCard.remove();

  const manualPicker = document.getElementById("chat-manual-picker");
  if (manualPicker) manualPicker.remove();

  const bubbles = chatMessages.querySelectorAll(".chat-bubble, #chat-typing-indicator");
  bubbles.forEach((el) => el.remove());

  if (finishInterviewBtn) {
    finishInterviewBtn.disabled = false;
    finishInterviewBtn.textContent = "Finish Interview & Extract Symptoms";
  }

  showEmptyState();
  updateClinicianGreeting();
  updatePreview();
}

function wirePromptChips() {
  if (!promptGrid) return;

  promptGrid.innerHTML = CLINICAL_PROMPTS.map(
    (item) => `
    <button type="button" class="diagnosis-prompt-chip" data-prompt="${item.prompt.replace(/"/g, "&quot;")}">
      <span class="diagnosis-prompt-icon" aria-hidden="true">${item.icon}</span>
      <span>${item.text}</span>
    </button>
  `
  ).join("");

  promptGrid.querySelectorAll(".diagnosis-prompt-chip").forEach((button) => {
    button.addEventListener("click", () => {
      const prompt = button.getAttribute("data-prompt");
      if (prompt) {
        sendMessage(prompt);
      }
    });
  });
}

MediQueueAuth.ready.then((user) => {
  if (!user) return;

  loggedInUser = user;
  pendingPatient = loadPendingPatient();
  if (!pendingPatient) {
    window.location.href = "/intake.html";
    return;
  }

  fillPatientRail();
  updateClinicianGreeting();
  wirePromptChips();

  submitBtn.addEventListener("click", submitPatient);
  resetBtn.addEventListener("click", resetDiagnosis);
  chatSendBtn.addEventListener("click", () => sendMessage());
  chatInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      sendMessage();
    }
  });
  finishInterviewBtn.addEventListener("click", finishInterview);
  if (manualSymptomBtn) {
    manualSymptomBtn.addEventListener("click", mountManualSymptomPicker);
  }

  loadSymptoms();
  updatePreview();
});
