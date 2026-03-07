// ===== Dashboard Page JavaScript =====

// DOM Elements
const totalCount = document.getElementById("totalCount");
const criticalCount = document.getElementById("criticalCount");
const mediumCount = document.getElementById("mediumCount");
const lowCount = document.getElementById("lowCount");
const refreshBtn = document.getElementById("refreshBtn");
const queueContainer = document.getElementById("queueContainer");
const simulateButtons = document.querySelectorAll(".simulate-btn");
const simulationText = document.getElementById("simulationText");
const latestResult = document.getElementById("latestResult");
const latestPatientName = document.getElementById("latestPatientName");
const latestUrgency = document.getElementById("latestUrgency");
const latestDoctor = document.getElementById("latestDoctor");
const latestCondition = document.getElementById("latestCondition");
const viewDetailsBtn = document.getElementById("viewDetailsBtn");

// Modal Elements
const resultModal = document.getElementById("resultModal");
const closeModalBtn = document.getElementById("closeModalBtn");
const closeModalFooterBtn = document.getElementById("closeModalFooterBtn");
const modalBody = document.getElementById("modalBody");

let currentQueue = [];
let selectedLogId = null;

// Priority colors
const priorityColors = {
  high: "danger",
  medium: "warning",
  low: "success",
};

// Load dashboard data
async function loadDashboard() {
  try {
    const response = await fetch("/api/logs");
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

// Update summary cards
function updateSummaryCards() {
  totalCount.textContent = currentQueue.length || 0;
  criticalCount.textContent = currentQueue.filter((l) => l.priority === "high").length || 0;
  mediumCount.textContent = currentQueue.filter((l) => l.priority === "medium").length || 0;
  lowCount.textContent = currentQueue.filter((l) => l.priority === "low").length || 0;
}

// Render queue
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
        <div class="queue-priority priority-${log.priority}">
          ${log.priority}
        </div>
      </div>
    `
    )
    .join("");
}

// Check for latest result from intake
function checkLatestResult() {
  const latestId = sessionStorage.getItem("latestTriageId");
  if (latestId && currentQueue.length > 0) {
    const log = currentQueue.find((l) => l.id == latestId);
    if (log) {
      displayLatestResult(log);
      sessionStorage.removeItem("latestTriageId");
    }
  }
}

// Display latest result
function displayLatestResult(log) {
  latestResult.style.display = "block";
  latestPatientName.textContent = log.patientName;
  latestUrgency.textContent = log.priority.toUpperCase();
  latestUrgency.className = `result-summary-value priority-${log.priority}`;
  latestDoctor.textContent = log.doctor || "Unassigned";
  
  const conditions = log.diagnosis ? log.diagnosis.split(";")[0] : "No diagnosis";
  latestCondition.textContent = conditions;

  selectedLogId = log.id;
  viewDetailsBtn.onclick = () => showLogDetails(log.id);
}

// Show log details in modal
async function showLogDetails(logId) {
  const log = currentQueue.find((l) => l.id === logId);
  if (!log) return;

  try {
    const response = await fetch(`/api/trace/${logId}`);
    const trace = await response.json();

    modalBody.innerHTML = `
      <div class="modal-section">
        <h3 class="modal-section-title">Patient Information</h3>
        <p><strong>Name:</strong> ${log.patientName}</p>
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
                  <div style="margin-bottom: 1rem; padding: 1rem; background: var(--bg-tertiary); border-radius: var(--radius-md);">
                    <strong>${step.agent}:</strong> ${step.action}
                    ${step.output ? `<br><em style="color: var(--text-secondary);">${step.output}</em>` : ""}
                  </div>
                `
                )
                .join("")
            : "<p>No trace available</p>"
        }
      </div>
    `;

    resultModal.classList.add("active");
  } catch (error) {
    console.error("Failed to load trace:", error);
    alert("Failed to load detailed information");
  }
}

// Close modal
function closeModal() {
  resultModal.classList.remove("active");
}

// Run simulation
async function runSimulation(surgeType) {
  simulationText.textContent = `Running ${surgeType} surge simulation...`;
  simulationText.style.color = "var(--primary)";

  try {
    const response = await fetch("/api/simulate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ surge: surgeType }),
    });

    const result = await response.json();

    if (result.success) {
      simulationText.textContent = `✓ Simulated ${result.count} ${surgeType} cases. Refreshing queue...`;
      simulationText.style.color = "var(--success)";
      
      setTimeout(() => {
        loadDashboard();
      }, 1000);
    } else {
      simulationText.textContent = `✗ Simulation failed: ${result.message}`;
      simulationText.style.color = "var(--danger)";
    }
  } catch (error) {
    console.error("Simulation failed:", error);
    simulationText.textContent = "✗ Simulation failed. Please try again.";
    simulationText.style.color = "var(--danger)";
  }
}

// Clear queue
async function clearQueue() {
  if (!confirm("Are you sure you want to clear all patients from the queue? This cannot be undone.")) {
    return;
  }

  try {
    const response = await fetch("/api/queue", {
      method: "DELETE",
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

// Format timestamp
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

// Event Listeners
if (refreshBtn) {
  refreshBtn.addEventListener("click", clearQueue);
}
if (closeModalBtn) {
  closeModalBtn.addEventListener("click", closeModal);
}
if (closeModalFooterBtn) {
  closeModalFooterBtn.addEventListener("click", closeModal);
}

// Close modal on backdrop click
resultModal.addEventListener("click", (e) => {
  if (e.target === resultModal || e.target.classList.contains("modal-backdrop")) {
    closeModal();
  }
});

simulateButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    const surge = btn.dataset.surge;
    runSimulation(surge);
  });
});

// Make functions globally accessible
window.showLogDetails = showLogDetails;

// Initialize
loadDashboard();
