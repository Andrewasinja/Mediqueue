const diseaseForm = document.getElementById("diseaseForm");
const diseaseIdInput = document.getElementById("diseaseId");
const diseaseNameInput = document.getElementById("diseaseName");
const specialtyInput = document.getElementById("specialty");
const redFlagInput = document.getElementById("redFlag");
const symptomsInput = document.getElementById("symptoms");
const clearBtn = document.getElementById("clearBtn");
const messageEl = document.getElementById("adminMessage");
const catalogContainer = document.getElementById("catalogContainer");

// Admin credentials - in production, use secure authentication
const AUTH_HEADER = "Basic " + btoa("admin:admin123");

function setMessage(message, isError = false) {
  messageEl.textContent = message;
  messageEl.className = "message-box";
  if (isError) {
    messageEl.classList.add("error");
  } else if (message) {
    messageEl.classList.add("success");
  }
  messageEl.style.display = message ? "block" : "none";
}

function resetForm() {
  diseaseIdInput.value = "";
  diseaseNameInput.value = "";
  specialtyInput.value = "";
  redFlagInput.checked = false;
  symptomsInput.value = "";
}

function parseSymptoms(text) {
  return text
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

async function loadCatalog() {
  const response = await fetch("/api/admin/diseases", {
    headers: {
      "Authorization": AUTH_HEADER
    }
  });
  if (!response.ok) {
    throw new Error("Failed to load disease catalog.");
  }

  const catalog = await response.json();

  if (!catalog.length) {
    catalogContainer.textContent = "No diseases found.";
    return;
  }

  const list = document.createElement("div");
  list.className = "catalog-list";

  for (const item of catalog) {
    const card = document.createElement("article");
    card.className = "catalog-card";
    card.innerHTML = `
      <h3>${item.disease}</h3>
      <p><strong>Specialty:</strong> ${item.specialty} ${item.redFlag ? "· Red Flag" : ""}</p>
      <p><strong>Symptoms:</strong> ${item.symptoms.join(", ")}</p>
      <button class="btn" data-id="${item.id}">Edit</button>
    `;

    card.querySelector("button").addEventListener("click", () => {
      diseaseIdInput.value = String(item.id);
      diseaseNameInput.value = item.disease;
      specialtyInput.value = item.specialty;
      redFlagInput.checked = item.redFlag;
      symptomsInput.value = item.symptoms.join(", ");
      setMessage(`Editing: ${item.disease}`);
      window.scrollTo({ top: 0, behavior: "smooth" });
    });

    list.appendChild(card);
  }

  catalogContainer.innerHTML = "";
  catalogContainer.appendChild(list);
}

async function saveDisease(event) {
  event.preventDefault();

  const id = diseaseIdInput.value.trim();
  const payload = {
    disease: diseaseNameInput.value.trim(),
    specialty: specialtyInput.value.trim(),
    redFlag: redFlagInput.checked,
    symptoms: parseSymptoms(symptomsInput.value),
  };

  if (!payload.disease || !payload.specialty || payload.symptoms.length === 0) {
    setMessage("Please provide disease, specialty, and at least one symptom.", true);
    return;
  }

  try {
    const isEdit = Boolean(id);
    const url = isEdit ? `/api/admin/diseases/${id}` : "/api/admin/diseases";
    const method = isEdit ? "PUT" : "POST";

    setMessage("Saving...", false);

    const response = await fetch(url, {
      method,
      headers: { 
        "Content-Type": "application/json",
        "Authorization": AUTH_HEADER
      },
      body: JSON.stringify(payload),
    });

    const data = await response.json();
    
    if (!response.ok) {
      setMessage(data.message || `Save failed (${response.status})`, true);
      return;
    }

    setMessage(data.message || "Saved successfully!", false);
    resetForm();
    await loadCatalog();
  } catch (error) {
    console.error("Save error:", error);
    setMessage("Network error: " + error.message, true);
  }
}

clearBtn.addEventListener("click", () => {
  resetForm();
  setMessage("Form cleared.");
});

diseaseForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  console.log("Form submitted");
  try {
    await saveDisease(event);
  } catch (error) {
    console.error("Form submission error:", error);
    setMessage("Error: " + error.message, true);
  }
});

(async function initializeAdmin() {
  try {
    setMessage("Loading catalog...", false);
    await loadCatalog();
    setMessage(""); // Clear the loading message after catalog loads
  } catch (error) {
    console.error("Admin initialization error:", error);
    setMessage("Failed to load catalog: " + error.message, true);
  }
})();
