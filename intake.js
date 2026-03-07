// ===== Intake Page JavaScript =====

// DOM Elements
const patientNameInput = document.getElementById("patientName");
const symptomTextArea = document.getElementById("symptomText");
const extractBtn = document.getElementById("extractBtn");
const symptomContainer = document.getElementById("symptomContainer");
const resetBtn = document.getElementById("resetBtn");
const runBtn = document.getElementById("runBtn");
const scenarioCards = document.querySelectorAll(".scenario-card");

// Preview Elements
const previewName = document.getElementById("previewName");
const previewSymptoms = document.getElementById("previewSymptoms");
const previewStatus = document.getElementById("previewStatus");

// Scenario Configurations
const scenarios = {
  critical: {
    patientName: "Amina Okello",
    symptomText: "Patient reports severe chest pain radiating to the left arm, shortness of breath, and dizziness for the past hour",
    symptoms: ["Chest Pain", "Shortness of Breath", "Dizziness"],
  },
  infectious: {
    patientName: "Daniel Mwangi",
    symptomText: "High fever, severe abdominal pain, diarrhea, and vomiting started 6 hours ago",
    symptoms: ["Fever", "Abdominal Pain", "Diarrhea", "Nausea/Vomiting"],
  },
  mild: {
    patientName: "Grace Njeri",
    symptomText: "Patient has mild cough, sore throat, and fatigue for 2 days",
    symptoms: ["Cough", "Sore Throat", "Fatigue"],
  },
};

// Load symptoms from database
async function loadSymptoms() {
  try {
    const response = await fetch("/api/symptoms");
    const symptoms = await response.json();

    symptomContainer.innerHTML = symptoms
      .map(
        (symptom) => `
        <div class="symptom-checkbox">
          <input 
            type="checkbox" 
            id="symptom-${symptom.replace(/[^a-zA-Z0-9]/g, '')}" 
            name="symptom" 
            value="${symptom}"
            onchange="updatePreview()"
          />
          <label for="symptom-${symptom.replace(/[^a-zA-Z0-9]/g, '')}">${symptom}</label>
        </div>
      `
      )
      .join("");
  } catch (error) {
    console.error("Failed to load symptoms:", error);
    symptomContainer.innerHTML = `<div class="empty-state">Failed to load symptoms. Please refresh the page.</div>`;
  }
}

// Get selected symptoms
function getSelectedSymptoms() {
  return [...document.querySelectorAll('input[name="symptom"]:checked')].map((cb) => cb.value);
}

// Update live preview
function updatePreview() {
  const name = patientNameInput.value.trim();
  const symptoms = getSelectedSymptoms();

  previewName.textContent = name || "Not entered";

  if (symptoms.length > 0) {
    previewSymptoms.innerHTML = symptoms
      .map((s) => `<span class="preview-pill">${s}</span>`)
      .join("");
  } else {
    previewSymptoms.innerHTML = '<span class="empty-state">No symptoms selected</span>';
  }

  const isReady = name && symptoms.length > 0;
  if (isReady) {
    previewStatus.innerHTML = `
      <svg class="status-icon" width="16" height="16" viewBox="0 0 16 16" fill="none">
        <path d="M5 8L7 10L11 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="8" cy="8" r="7" stroke="currentColor" stroke-width="2"/>
      </svg>
      Ready to submit
    `;
    previewStatus.style.color = "var(--success)";
  } else {
    previewStatus.innerHTML = `
      <svg class="status-icon" width="16" height="16" viewBox="0 0 16 16" fill="none">
        <circle cx="8" cy="8" r="7" stroke="currentColor" stroke-width="2"/>
        <path d="M8 4V8L11 11" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      </svg>
      Waiting for input
    `;
    previewStatus.style.color = "var(--text-secondary)";
  }
}

// Extract symptoms from free text
async function extractSymptoms() {
  const text = symptomTextArea.value.trim();
  if (!text) {
    alert("Please enter symptom description first");
    return;
  }

  extractBtn.disabled = true;
  extractBtn.textContent = "Extracting...";

  try {
    const response = await fetch("/api/extract", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });

    const data = await response.json();

    if (data.symptoms && data.symptoms.length > 0) {
      // Uncheck all first
      document.querySelectorAll('input[name="symptom"]').forEach((cb) => {
        cb.checked = false;
      });

      // Check matching symptoms
      data.symptoms.forEach((symptom) => {
        const checkbox = document.querySelector(`input[name="symptom"][value="${symptom}"]`);
        if (checkbox) {
          checkbox.checked = true;
        }
      });

      updatePreview();
    }
  } catch (error) {
    console.error("Extraction failed:", error);
    alert("Failed to extract symptoms. Please try again.");
  } finally {
    extractBtn.disabled = false;
    extractBtn.innerHTML = `
      <svg class="btn-icon" width="18" height="18" viewBox="0 0 18 18" fill="none">
        <path d="M9 3V9M9 9V15M9 9H15M9 9H3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      </svg>
      Extract Symptoms with AI
    `;
  }
}

// Apply scenario
function applyScenario(scenarioName) {
  const scenario = scenarios[scenarioName];
  if (!scenario) return;

  patientNameInput.value = scenario.patientName;
  symptomTextArea.value = scenario.symptomText;

  // Uncheck all symptoms first
  document.querySelectorAll('input[name="symptom"]').forEach((cb) => {
    cb.checked = false;
  });

  // Check scenario symptoms
  scenario.symptoms.forEach((symptom) => {
    const checkbox = document.querySelector(`input[name="symptom"][value="${symptom}"]`);
    if (checkbox) {
      checkbox.checked = true;
    }
  });

  updatePreview();
}

// Run prioritization
async function runPrioritization() {
  const name = patientNameInput.value.trim();
  const symptoms = getSelectedSymptoms();

  if (!name || symptoms.length === 0) {
    alert("Please enter patient name and select at least one symptom");
    return;
  }

  runBtn.disabled = true;
  runBtn.textContent = "Processing...";

  try {
    const response = await fetch("/api/triage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patientName: name, symptoms }),
    });

    const result = await response.json();

    if (result.success) {
      // Store result in session storage for dashboard
      sessionStorage.setItem("latestTriageId", result.logId);
      
      // Redirect to dashboard
      window.location.href = "/dashboard.html";
    } else {
      alert("Urgency Evaluation failed: " + (result.message || "Unknown error"));
    }
  } catch (error) {
    console.error("Prioritization failed:", error);
    alert("Failed to run prioritization. Please try again.");
  } finally {
    runBtn.disabled = false;
    runBtn.innerHTML = `
      <svg class="btn-icon" width="20" height="20" viewBox="0 0 20 20" fill="none">
        <path d="M7 4L15 10L7 16V4Z" fill="currentColor"/>
      </svg>
      Run Prioritization
    `;
  }
}

// Reset form
function resetForm() {
  patientNameInput.value = "";
  symptomTextArea.value = "";
  document.querySelectorAll('input[name="symptom"]').forEach((cb) => {
    cb.checked = false;
  });
  updatePreview();
}

// Event Listeners
patientNameInput.addEventListener("input", updatePreview);
extractBtn.addEventListener("click", extractSymptoms);
runBtn.addEventListener("click", runPrioritization);
resetBtn.addEventListener("click", resetForm);

scenarioCards.forEach((card) => {
  card.addEventListener("click", () => {
    const scenario = card.dataset.scenario;
    applyScenario(scenario);
  });
});

// Initialize
loadSymptoms();
updatePreview();
