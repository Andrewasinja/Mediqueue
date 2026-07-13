// ===== Dashboard Page JavaScript =====

const totalCount = document.getElementById("totalCount");
const criticalCount = document.getElementById("criticalCount");
const mediumCount = document.getElementById("mediumCount");
const lowCount = document.getElementById("lowCount");
const refreshBtn = document.getElementById("refreshBtn");
const queueContainer = document.getElementById("queueContainer");
const latestResult = document.getElementById("latestResult");
const latestPatientName = document.getElementById("latestPatientName");
const latestUrgency = document.getElementById("latestUrgency");
const latestDoctor = document.getElementById("latestDoctor");
const latestCondition = document.getElementById("latestCondition");
const viewDetailsBtn = document.getElementById("viewDetailsBtn");
const resultModal = document.getElementById("resultModal");
const closeModalBtn = document.getElementById("closeModalBtn");
const closeModalFooterBtn = document.getElementById("closeModalFooterBtn");
const modalBody = document.getElementById("modalBody");
const latestInventoryBanners = document.getElementById("latestInventoryBanners");
const clinicStoreName = document.getElementById("clinicStoreName");
const clinicInventoryBody = document.getElementById("clinicInventoryBody");

let currentQueue = [];
let selectedLogId = null;
let latestInventoryData = null;
let clinicInventory = [];

const CHECKMARK_ICON = `
  <svg class="prescription-card-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="2"/>
    <path d="M8 12.5L10.5 15L16 9" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>
`;

const SUGGESTION_ICON = `
  <svg class="dispense-suggestion-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M12 3v18M3 12h18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    <rect x="4" y="8" width="16" height="12" rx="2" stroke="currentColor" stroke-width="2"/>
  </svg>
`;

function capitalizeStatus(status) {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function dispenseBadgeMarkup(status) {
  const labels = {
    pending: "Pending",
    dispensed: "Dispensed",
    unavailable: "No Rx",
    none: "No Rx",
  };
  return `<span class="dispense-badge dispense-badge-${status}">${labels[status] || "No Rx"}</span>`;
}

function renderRecommendationBanner(container, recommendation, prescription) {
  if (!container) return;
  container.innerHTML = "";

  if (prescription?.status === "dispensed") {
    container.innerHTML = `
      <div class="prescription-card" role="status">
        ${CHECKMARK_ICON}
        <p class="prescription-card-text">
          Dispensed: <strong>${prescription.medicine}</strong> (${prescription.quantityDispensed || prescription.dispensed} tablets).
        </p>
      </div>
    `;
    return;
  }

  if (!recommendation || recommendation.status === "none") {
    return;
  }

  if (recommendation.status === "dispensed") {
    container.innerHTML = `
      <div class="prescription-card" role="status">
        ${CHECKMARK_ICON}
        <p class="prescription-card-text">
          Dispensed: <strong>${recommendation.medicine}</strong>.
        </p>
      </div>
    `;
    return;
  }

  if (recommendation.status === "pending") {
    container.innerHTML = `
      <div class="dispense-suggestion-banner" role="status">
        ${SUGGESTION_ICON}
        <p class="dispense-suggestion-text">
          Suggested: <strong>${recommendation.medicine}</strong> (${recommendation.suggestedQuantity} tablets) for
          <strong>${recommendation.disease}</strong>. Confirm dispense on the dashboard.
        </p>
      </div>
    `;
    return;
  }

  if (recommendation.status === "unavailable") {
    const medicineLabel = recommendation.medicine || "medicine";
    container.innerHTML = `
      <div class="stockout-alert" role="alert">
        <p class="stockout-alert-text">
          <strong>${medicineLabel}</strong> cannot be dispensed for <strong>${recommendation.disease || "this case"}</strong>
          (${recommendation.availableStock ?? 0} in stock, ${recommendation.suggestedQuantity ?? 0} needed).
        </p>
      </div>
    `;
  }
}

function buildDispensePanelHtml(log) {
  const recommendation = log.dispenseRecommendation;
  const prescription = log.prescription;

  if (prescription?.status === "dispensed") {
    return `
      <div class="dispense-panel dispense-panel-complete">
        <h3 class="modal-section-title">Dispense Medicine</h3>
        <p class="dispense-panel-message">
          <strong>${prescription.medicine}</strong> (${prescription.quantityDispensed} tablets) was dispensed
          ${prescription.dispensedAt ? `on ${formatTimestamp(prescription.dispensedAt)}` : ""}.
        </p>
      </div>
    `;
  }

  if (!recommendation || recommendation.status === "none") {
    return `
      <div class="dispense-panel dispense-panel-empty">
        <h3 class="modal-section-title">Dispense Medicine</h3>
        <p class="dispense-panel-message">No medicine recommendation for this patient.</p>
      </div>
    `;
  }

  if (recommendation.status === "unavailable") {
    return `
      <div class="dispense-panel dispense-panel-unavailable">
        <h3 class="modal-section-title">Dispense Medicine</h3>
        <p class="dispense-panel-message">
          ${recommendation.medicine
            ? `<strong>${recommendation.medicine}</strong> is unavailable (${recommendation.availableStock ?? 0} in stock, ${recommendation.suggestedQuantity ?? 0} needed).`
            : `No formulary medicine mapped for <strong>${recommendation.disease || "this diagnosis"}</strong>.`}
        </p>
      </div>
    `;
  }

  return `
    <div class="dispense-panel" id="dispense-panel">
      <h3 class="modal-section-title">Dispense Medicine</h3>
      <div class="dispense-panel-grid">
        <div>
          <span class="dispense-panel-label">Diagnosis</span>
          <p class="dispense-panel-value">${recommendation.disease}</p>
        </div>
        <div>
          <span class="dispense-panel-label">Suggested medicine</span>
          <p class="dispense-panel-value">${recommendation.medicine}</p>
        </div>
        <div>
          <span class="dispense-panel-label">Available stock</span>
          <p class="dispense-panel-value">${recommendation.availableStock} tablets</p>
        </div>
      </div>
      <div class="dispense-panel-form">
        <label class="form-label" for="dispense-quantity">Quantity to dispense</label>
        <input
          id="dispense-quantity"
          class="form-input dispense-quantity-input"
          type="number"
          min="1"
          max="${recommendation.availableStock}"
          value="${recommendation.suggestedQuantity}"
        />
        <button type="button" class="btn btn-primary" id="dispense-btn" data-log-id="${log.id}">
          Dispense to patient
        </button>
      </div>
      <p id="dispense-feedback" class="dispense-feedback" hidden></p>
    </div>
  `;
}

async function loadClinicInventory() {
  if (!clinicInventoryBody) return;

  try {
    const response = await fetch("/api/clinic/inventory", { credentials: "include" });
    if (!response.ok) throw new Error("Failed to load inventory");

    const data = await response.json();
    clinicInventory = data.medicines || [];
    if (clinicStoreName) {
      clinicStoreName.textContent = data.clinic || "Clinic inventory";
    }

    if (clinicInventory.length === 0) {
      clinicInventoryBody.innerHTML = `<tr><td colspan="5" class="table-empty">No medicines in store.</td></tr>`;
      return;
    }

    clinicInventoryBody.innerHTML = clinicInventory
      .map(
        (item) => `
        <tr>
          <td>${item.name}</td>
          <td>${item.category}</td>
          <td>${item.quantity}</td>
          <td>${item.standardDose}</td>
          <td><span class="status-${item.status}">${capitalizeStatus(item.status)}</span></td>
        </tr>
      `
      )
      .join("");
  } catch (error) {
    console.error("Failed to load clinic inventory:", error);
    clinicInventoryBody.innerHTML = `<tr><td colspan="5" class="table-empty">Could not load inventory.</td></tr>`;
  }
}

async function loadDashboard() {
  try {
    const response = await fetch("/api/logs", { credentials: "include" });
    const logs = await response.json();

    currentQueue = logs.sort((a, b) => {
      const priorityOrder = { high: 0, medium: 1, low: 2 };
      const priorityDiff = priorityOrder[a.priority] - priorityOrder[b.priority];
      if (priorityDiff !== 0) return priorityDiff;
      return new Date(b.timestamp) - new Date(a.timestamp);
    });

    updateSummaryCards();
    renderQueue();
    checkLatestResult();
    await loadClinicInventory();
  } catch (error) {
    console.error("Failed to load dashboard:", error);
    queueContainer.innerHTML = `
      <div class="empty-state">
        <p>Failed to load patient queue</p>
        <button class="btn btn-secondary btn-sm" onclick="loadDashboard()">Retry</button>
      </div>
    `;
  }
}

function updateSummaryCards() {
  totalCount.textContent = currentQueue.length || 0;
  criticalCount.textContent = currentQueue.filter((l) => l.priority === "high").length || 0;
  mediumCount.textContent = currentQueue.filter((l) => l.priority === "medium").length || 0;
  lowCount.textContent = currentQueue.filter((l) => l.priority === "low").length || 0;
}

function renderQueue() {
  if (currentQueue.length === 0) {
    queueContainer.innerHTML = `
      <div class="empty-state">
        <svg class="empty-icon" width="48" height="48" viewBox="0 0 48 48" fill="none">
          <circle cx="24" cy="24" r="20" stroke="currentColor" stroke-width="2"/>
          <path d="M24 16V24M24 32H24.02" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        </svg>
        <p>No patients in queue</p>
        <a href="/intake.html" class="btn btn-secondary btn-sm">Add First Patient</a>
      </div>
    `;
    return;
  }

  queueContainer.innerHTML = currentQueue
    .map(
      (log, index) => `
      <div class="queue-item priority-${log.priority}" onclick="showLogDetails(${log.id})">
        <div class="queue-rank">${index + 1}</div>
        <div class="queue-details">
          <div class="queue-patient">${log.patientName}</div>
          <div class="queue-meta">
            ${log.symptoms.split(",").slice(0, 3).join(", ")}${log.symptoms.split(",").length > 3 ? "..." : ""}
            • ${formatTimestamp(log.timestamp)}
          </div>
        </div>
        <div class="queue-item-badges">
          ${dispenseBadgeMarkup(log.dispenseStatus)}
          <div class="queue-priority priority-${log.priority}">${log.priority}</div>
        </div>
      </div>
    `
    )
    .join("");
}

function checkLatestResult() {
  const latestId = sessionStorage.getItem("latestTriageId");
  const inventoryRaw = sessionStorage.getItem("latestTriageInventory");

  if (inventoryRaw) {
    try {
      latestInventoryData = JSON.parse(inventoryRaw);
    } catch (error) {
      console.warn("Failed to parse latest triage inventory data:", error);
      latestInventoryData = null;
    }
    sessionStorage.removeItem("latestTriageInventory");
  }

  if (latestId && currentQueue.length > 0) {
    const log = currentQueue.find((l) => l.id == latestId);
    if (log) {
      displayLatestResult(log, latestInventoryData);
      sessionStorage.removeItem("latestTriageId");
    }
  }
}

function displayLatestResult(log, inventoryData = null) {
  latestResult.style.display = "block";
  latestPatientName.textContent = log.patientName;
  latestUrgency.textContent = log.priority.toUpperCase();
  latestUrgency.className = `result-summary-value priority-${log.priority}`;
  latestDoctor.textContent = log.doctor || "Unassigned";
  latestCondition.textContent = log.topCondition || log.diagnosis?.split(";")[0] || "No diagnosis";

  const recommendation = inventoryData?.dispenseRecommendation || log.dispenseRecommendation;
  renderRecommendationBanner(latestInventoryBanners, recommendation, log.prescription);

  selectedLogId = log.id;
  viewDetailsBtn.onclick = () => showLogDetails(log.id);
}

async function handleDispense(logId) {
  const quantityInput = document.getElementById("dispense-quantity");
  const feedbackEl = document.getElementById("dispense-feedback");
  const dispenseBtn = document.getElementById("dispense-btn");

  if (!quantityInput || !feedbackEl || !dispenseBtn) return;

  const quantity = Number(quantityInput.value);
  dispenseBtn.disabled = true;
  feedbackEl.hidden = true;

  try {
    const response = await fetch("/api/prescriptions/dispense", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ triageLogId: logId, quantity }),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok || !data.success) {
      feedbackEl.textContent = data.message || "Could not dispense medicine.";
      feedbackEl.className = "dispense-feedback dispense-feedback-error";
      feedbackEl.hidden = false;
      dispenseBtn.disabled = false;
      return;
    }

    await loadDashboard();
    await showLogDetails(logId);
  } catch (error) {
    console.error("Dispense failed:", error);
    feedbackEl.textContent = "Could not dispense medicine. Please try again.";
    feedbackEl.className = "dispense-feedback dispense-feedback-error";
    feedbackEl.hidden = false;
    dispenseBtn.disabled = false;
  }
}

async function showLogDetails(logId) {
  const log = currentQueue.find((l) => l.id === logId);
  if (!log) return;

  selectedLogId = logId;

  try {
    const response = await fetch(`/api/trace/${logId}`, { credentials: "include" });
    const trace = await response.json();

    const recommendation =
      logId === selectedLogId && latestInventoryData?.dispenseRecommendation
        ? latestInventoryData.dispenseRecommendation
        : log.dispenseRecommendation;

    modalBody.innerHTML = `
      <div class="inventory-banners modal-inventory-banners">
        ${buildRecommendationBannerInner(recommendation, log.prescription)}
      </div>
      <div class="modal-section">
        <h3 class="modal-section-title">Patient Information</h3>
        <p><strong>Name:</strong> ${log.patientName}</p>
        ${
          log.patientProfile
            ? `
        <p><strong>Date of birth:</strong> ${log.patientProfile.dateOfBirth || "—"}</p>
        <p><strong>Phone:</strong> ${log.patientProfile.phone || "—"}</p>
        <p><strong>Address:</strong> ${log.patientProfile.address || "—"}</p>
        <p><strong>Emergency contact:</strong> ${
          log.patientProfile.emergencyContact || "—"
        }${
              log.patientProfile.emergencyRelationship
                ? ` (${log.patientProfile.emergencyRelationship})`
                : ""
            }${
              log.patientProfile.emergencyPhone
                ? ` · ${log.patientProfile.emergencyPhone}`
                : ""
            }</p>
        `
            : ""
        }
        <p><strong>Symptoms:</strong> ${log.symptoms}</p>
        <p><strong>Timestamp:</strong> ${formatTimestamp(log.timestamp)}</p>
      </div>
      <div class="modal-section">
        <h3 class="modal-section-title">Assessment Results</h3>
        <p><strong>Priority Level:</strong> <span class="priority-${log.priority}">${log.priority.toUpperCase()}</span></p>
        <p><strong>Assigned Doctor:</strong> ${log.doctor || "Unassigned"}</p>
        <p><strong>Specialty:</strong> ${log.specialty || "General"}</p>
      </div>
      <div class="modal-section">
        <h3 class="modal-section-title">Clinical Suggestions</h3>
        <p>${log.diagnosis || "No diagnosis available"}</p>
      </div>
      ${buildDispensePanelHtml(log)}
      <div class="modal-section">
        <h3 class="modal-section-title">Patient Alert</h3>
        <p>${log.alert || "No alert generated"}</p>
      </div>
      <div class="modal-section">
        <h3 class="modal-section-title">Decision Explanation</h3>
        <p>${log.explanation || "No explanation available"}</p>
      </div>
      <div class="modal-section">
        <h3 class="modal-section-title">Agent Trace</h3>
        ${
          trace && trace.steps
            ? trace.steps
                .map(
                  (step) => `
                  <div class="trace-step-card">
                    <strong>${step.agent}:</strong> ${step.action}
                    ${step.output ? `<br><em>${step.output}</em>` : ""}
                  </div>
                `
                )
                .join("")
            : "<p>No trace available</p>"
        }
      </div>
    `;

    const dispenseBtn = document.getElementById("dispense-btn");
    if (dispenseBtn) {
      dispenseBtn.addEventListener("click", () => handleDispense(logId));
    }

    resultModal.classList.add("active");
  } catch (error) {
    console.error("Failed to load trace:", error);
    alert("Failed to load detailed information");
  }
}

function buildRecommendationBannerInner(recommendation, prescription) {
  if (prescription?.status === "dispensed") {
    return `
      <div class="prescription-card" role="status">
        ${CHECKMARK_ICON}
        <p class="prescription-card-text">
          Dispensed: <strong>${prescription.medicine}</strong> (${prescription.quantityDispensed} tablets).
        </p>
      </div>
    `;
  }

  if (recommendation?.status === "pending") {
    return `
      <div class="dispense-suggestion-banner" role="status">
        ${SUGGESTION_ICON}
        <p class="dispense-suggestion-text">
          Suggested: <strong>${recommendation.medicine}</strong> (${recommendation.suggestedQuantity} tablets) for
          <strong>${recommendation.disease}</strong>.
        </p>
      </div>
    `;
  }

  if (recommendation?.status === "unavailable" && recommendation.medicine) {
    return `
      <div class="stockout-alert" role="alert">
        <p class="stockout-alert-text">
          <strong>${recommendation.medicine}</strong> unavailable for dispensing
          (${recommendation.availableStock ?? 0} in stock).
        </p>
      </div>
    `;
  }

  return "";
}

function closeModal() {
  resultModal.classList.remove("active");
}

async function clearQueue() {
  if (!confirm("Are you sure you want to clear all patients from the queue? This cannot be undone.")) {
    return;
  }

  try {
    const response = await fetch("/api/queue", {
      method: "DELETE",
      credentials: "include",
    });

    const result = await response.json();

    if (result.message) {
      alert(`✓ ${result.message}\n${result.removedCount} patient(s) removed.`);
      loadDashboard();
    }
  } catch (error) {
    console.error("Failed to clear queue:", error);
    alert("✗ Failed to clear queue. Please try again.");
  }
}

function formatTimestamp(timestamp) {
  const date = new Date(timestamp);
  const now = new Date();
  const diffMs = now - date;
  const diffMins = Math.floor(diffMs / 60000);

  if (diffMins < 1) return "Just now";
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffMins < 1440) return `${Math.floor(diffMins / 60)}h ago`;
  return date.toLocaleDateString() + " " + date.toLocaleTimeString();
}

if (refreshBtn) {
  refreshBtn.addEventListener("click", clearQueue);
}
if (closeModalBtn) {
  closeModalBtn.addEventListener("click", closeModal);
}
if (closeModalFooterBtn) {
  closeModalFooterBtn.addEventListener("click", closeModal);
}

if (resultModal) {
  resultModal.addEventListener("click", (e) => {
    if (e.target === resultModal || e.target.classList.contains("modal-backdrop")) {
      closeModal();
    }
  });
}

window.showLogDetails = showLogDetails;

MediQueueAuth.ready.then((user) => {
  if (!user) return;
  loadDashboard();
});
