const diseaseForm = document.getElementById("diseaseForm");
const diseaseIdInput = document.getElementById("diseaseId");
const diseaseNameInput = document.getElementById("diseaseName");
const specialtyInput = document.getElementById("specialty");
const redFlagInput = document.getElementById("redFlag");
const symptomsInput = document.getElementById("symptoms");
const clearBtn = document.getElementById("clearBtn");
const messageEl = document.getElementById("adminMessage");
const catalogContainer = document.getElementById("catalogContainer");

// Session auth handled by auth.js and server middleware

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
    credentials: "include",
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
      },
      credentials: "include",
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

// ===== Tab switching =====
const tabButtons = document.querySelectorAll(".admin-tab");
const tabPanels = document.querySelectorAll(".admin-tab-panel");

function activateTab(tabId) {
  tabButtons.forEach((button) => {
    const isActive = button.dataset.tab === tabId;
    button.classList.toggle("active", isActive);
    button.setAttribute("aria-selected", String(isActive));
  });

  tabPanels.forEach((panel) => {
    const isActive = panel.id === `tab-${tabId}`;
    panel.classList.toggle("active", isActive);
    panel.hidden = !isActive;
  });
}

tabButtons.forEach((button) => {
  button.addEventListener("click", () => activateTab(button.dataset.tab));
});

// ===== User management =====
const userForm = document.getElementById("userForm");
const userIdInput = document.getElementById("userId");
const userNameInput = document.getElementById("userName");
const userEmailInput = document.getElementById("userEmail");
const userRoleInput = document.getElementById("userRole");
const userClinicInput = document.getElementById("userClinic");
const userDistrictInput = document.getElementById("userDistrict");
const userPasswordInput = document.getElementById("userPassword");
const clinicField = document.getElementById("clinicField");
const districtField = document.getElementById("districtField");
const passwordHint = document.getElementById("passwordHint");
const clearUserBtn = document.getElementById("clearUserBtn");
const userFormTitle = document.getElementById("userFormTitle");
const userMessageEl = document.getElementById("userMessage");
const usersContainer = document.getElementById("usersContainer");

const ROLE_LABELS = {
  clinician: "Clinician",
  dho: "District Health Officer",
  admin: "Administrator",
};

let currentUserId = null;

function setUserMessage(message, isError = false) {
  userMessageEl.textContent = message;
  userMessageEl.className = "message-box";
  if (isError) {
    userMessageEl.classList.add("error");
  } else if (message) {
    userMessageEl.classList.add("success");
  }
  userMessageEl.style.display = message ? "block" : "none";
}

function updateRoleFields() {
  const role = userRoleInput.value;
  clinicField.hidden = role !== "clinician";
  districtField.hidden = role !== "dho";
}

function resetUserForm() {
  userIdInput.value = "";
  userNameInput.value = "";
  userEmailInput.value = "";
  userRoleInput.value = "clinician";
  userClinicInput.value = "";
  userDistrictInput.value = "";
  userPasswordInput.value = "";
  userFormTitle.textContent = "Add User";
  passwordHint.textContent = "Required for new users.";
  updateRoleFields();
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => {
    const map = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
    return map[char];
  });
}

function beginEditUser(user) {
  userIdInput.value = String(user.id);
  userNameInput.value = user.name || "";
  userEmailInput.value = user.email || "";
  userRoleInput.value = user.role || "clinician";
  userClinicInput.value = user.clinic || "";
  userDistrictInput.value = user.district || "";
  userPasswordInput.value = "";
  userFormTitle.textContent = `Editing: ${user.name}`;
  passwordHint.textContent = "Leave blank to keep the current password.";
  updateRoleFields();
  setUserMessage("");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function loadUsers() {
  const response = await fetch("/api/admin/users", { credentials: "include" });
  if (!response.ok) {
    throw new Error("Failed to load users.");
  }

  const data = await response.json();
  const users = data.users || [];

  if (!users.length) {
    usersContainer.textContent = "No users found.";
    return;
  }

  const table = document.createElement("table");
  table.className = "users-table";
  table.innerHTML = `
    <thead>
      <tr>
        <th>Name</th>
        <th>Email</th>
        <th>Role</th>
        <th>Assignment</th>
        <th>Provider</th>
        <th class="users-table-actions">Actions</th>
      </tr>
    </thead>
    <tbody></tbody>
  `;

  const tbody = table.querySelector("tbody");

  for (const user of users) {
    const assignment = user.clinic || user.district || "—";
    const isSelf = user.id === currentUserId;
    const row = document.createElement("tr");
    row.innerHTML = `
      <td>${escapeHtml(user.name)}${isSelf ? ' <span class="user-self-tag">You</span>' : ""}</td>
      <td>${escapeHtml(user.email)}</td>
      <td><span class="role-badge role-badge-${escapeHtml(user.role)}">${ROLE_LABELS[user.role] || escapeHtml(user.role)}</span></td>
      <td>${escapeHtml(assignment)}</td>
      <td>${escapeHtml(user.auth_provider)}</td>
      <td class="users-table-actions">
        <button class="btn btn-sm btn-secondary" data-action="edit">Edit</button>
        <button class="btn btn-sm btn-danger" data-action="delete" ${isSelf ? "disabled" : ""}>Delete</button>
      </td>
    `;

    row.querySelector('[data-action="edit"]').addEventListener("click", () => beginEditUser(user));
    row.querySelector('[data-action="delete"]').addEventListener("click", () => deleteUserAccount(user));

    tbody.appendChild(row);
  }

  usersContainer.innerHTML = "";
  usersContainer.appendChild(table);
}

async function saveUser(event) {
  event.preventDefault();

  const id = userIdInput.value.trim();
  const isEdit = Boolean(id);
  const payload = {
    name: userNameInput.value.trim(),
    email: userEmailInput.value.trim(),
    role: userRoleInput.value,
    clinic: userClinicInput.value.trim(),
    district: userDistrictInput.value.trim(),
    password: userPasswordInput.value,
  };

  try {
    setUserMessage("Saving...", false);
    const url = isEdit ? `/api/admin/users/${id}` : "/api/admin/users";
    const method = isEdit ? "PUT" : "POST";

    const response = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(payload),
    });

    const data = await response.json();

    if (!response.ok || !data.success) {
      setUserMessage(data.message || `Save failed (${response.status})`, true);
      return;
    }

    setUserMessage(data.message || "Saved successfully!", false);
    resetUserForm();
    await loadUsers();
  } catch (error) {
    console.error("Save user error:", error);
    setUserMessage("Network error: " + error.message, true);
  }
}

async function deleteUserAccount(user) {
  const confirmed = window.confirm(`Delete ${user.name} (${user.email})? This cannot be undone.`);
  if (!confirmed) return;

  try {
    const response = await fetch(`/api/admin/users/${user.id}`, {
      method: "DELETE",
      credentials: "include",
    });

    const data = await response.json();

    if (!response.ok || !data.success) {
      setUserMessage(data.message || `Delete failed (${response.status})`, true);
      return;
    }

    setUserMessage(data.message || "User deleted.", false);
    if (userIdInput.value === String(user.id)) {
      resetUserForm();
    }
    await loadUsers();
  } catch (error) {
    console.error("Delete user error:", error);
    setUserMessage("Network error: " + error.message, true);
  }
}

userRoleInput.addEventListener("change", updateRoleFields);
clearUserBtn.addEventListener("click", () => {
  resetUserForm();
  setUserMessage("Form cleared.");
});
userForm.addEventListener("submit", saveUser);

// ===== Clinics management (DHO map facilities) =====
const clinicForm = document.getElementById("clinicForm");
const clinicIdInput = document.getElementById("clinicId");
const clinicNameInput = document.getElementById("clinicName");
const clinicDistrictInput = document.getElementById("clinicDistrict");
const clinicTypeInput = document.getElementById("clinicType");
const clinicLatInput = document.getElementById("clinicLat");
const clinicLngInput = document.getElementById("clinicLng");
const clinicFormTitle = document.getElementById("clinicFormTitle");
const clearClinicBtn = document.getElementById("clearClinicBtn");
const clinicMessageEl = document.getElementById("clinicMessage");
const clinicsContainer = document.getElementById("clinicsContainer");

let clinicsCache = [];

function setClinicMessage(message, isError = false) {
  clinicMessageEl.textContent = message;
  clinicMessageEl.className = "message-box";
  if (isError) clinicMessageEl.classList.add("error");
  else if (message) clinicMessageEl.classList.add("success");
  clinicMessageEl.style.display = message ? "block" : "none";
}

function resetClinicForm() {
  clinicIdInput.value = "";
  clinicNameInput.value = "";
  clinicDistrictInput.value = "";
  clinicTypeInput.value = "";
  clinicLatInput.value = "";
  clinicLngInput.value = "";
  clinicFormTitle.textContent = "Add Clinic";
}

function beginEditClinic(clinic) {
  clinicIdInput.value = String(clinic.id);
  clinicNameInput.value = clinic.name || "";
  clinicDistrictInput.value = clinic.district || "";
  clinicTypeInput.value = clinic.type || "";
  clinicLatInput.value = clinic.lat;
  clinicLngInput.value = clinic.lng;
  clinicFormTitle.textContent = `Editing: ${clinic.name}`;
  setClinicMessage("");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function loadClinics() {
  const response = await fetch("/api/admin/clinics", { credentials: "include" });
  if (!response.ok) throw new Error("Failed to load clinics.");

  const data = await response.json();
  clinicsCache = data.clinics || [];
  populateStockClinics();

  if (!clinicsCache.length) {
    clinicsContainer.textContent = "No clinics found.";
    return;
  }

  const table = document.createElement("table");
  table.className = "users-table";
  table.innerHTML = `
    <thead>
      <tr>
        <th>Name</th>
        <th>District</th>
        <th>Type</th>
        <th>Coordinates</th>
        <th class="users-table-actions">Actions</th>
      </tr>
    </thead>
    <tbody></tbody>
  `;

  const tbody = table.querySelector("tbody");
  for (const clinic of clinicsCache) {
    const row = document.createElement("tr");
    row.innerHTML = `
      <td>${escapeHtml(clinic.name)}</td>
      <td>${escapeHtml(clinic.district)}</td>
      <td>${escapeHtml(clinic.type)}</td>
      <td>${Number(clinic.lat).toFixed(4)}, ${Number(clinic.lng).toFixed(4)}</td>
      <td class="users-table-actions">
        <button class="btn btn-sm btn-secondary" data-action="edit">Edit</button>
        <button class="btn btn-sm btn-danger" data-action="delete">Delete</button>
      </td>
    `;
    row.querySelector('[data-action="edit"]').addEventListener("click", () => beginEditClinic(clinic));
    row.querySelector('[data-action="delete"]').addEventListener("click", () => deleteClinic(clinic));
    tbody.appendChild(row);
  }

  clinicsContainer.innerHTML = "";
  clinicsContainer.appendChild(table);
}

async function saveClinic(event) {
  event.preventDefault();

  const id = clinicIdInput.value.trim();
  const isEdit = Boolean(id);
  const payload = {
    name: clinicNameInput.value.trim(),
    district: clinicDistrictInput.value.trim(),
    type: clinicTypeInput.value.trim(),
    lat: clinicLatInput.value,
    lng: clinicLngInput.value,
  };

  try {
    setClinicMessage("Saving...", false);
    const url = isEdit ? `/api/admin/clinics/${id}` : "/api/admin/clinics";
    const method = isEdit ? "PUT" : "POST";

    const response = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(payload),
    });

    const data = await response.json();
    if (!response.ok || !data.success) {
      setClinicMessage(data.message || `Save failed (${response.status})`, true);
      return;
    }

    setClinicMessage(data.message || "Saved successfully!", false);
    resetClinicForm();
    await loadClinics();
  } catch (error) {
    console.error("Save clinic error:", error);
    setClinicMessage("Network error: " + error.message, true);
  }
}

async function deleteClinic(clinic) {
  const confirmed = window.confirm(`Delete ${clinic.name}? Its stock records will also be removed.`);
  if (!confirmed) return;

  try {
    const response = await fetch(`/api/admin/clinics/${clinic.id}`, {
      method: "DELETE",
      credentials: "include",
    });
    const data = await response.json();
    if (!response.ok || !data.success) {
      setClinicMessage(data.message || `Delete failed (${response.status})`, true);
      return;
    }

    setClinicMessage(data.message || "Clinic deleted.", false);
    if (clinicIdInput.value === String(clinic.id)) resetClinicForm();
    await loadClinics();
  } catch (error) {
    console.error("Delete clinic error:", error);
    setClinicMessage("Network error: " + error.message, true);
  }
}

clearClinicBtn.addEventListener("click", () => {
  resetClinicForm();
  setClinicMessage("Form cleared.");
});
clinicForm.addEventListener("submit", saveClinic);

// ===== Inventory management (medicines + clinic stock) =====
const medicineForm = document.getElementById("medicineForm");
const medicineNameInput = document.getElementById("medicineName");
const medicineCategoryInput = document.getElementById("medicineCategory");
const medicineDoseInput = document.getElementById("medicineDose");
const medicineMessageEl = document.getElementById("medicineMessage");
const medicinesContainer = document.getElementById("medicinesContainer");
const stockClinicSelect = document.getElementById("stockClinicSelect");
const stockEditor = document.getElementById("stockEditor");
const saveStockBtn = document.getElementById("saveStockBtn");
const stockMessageEl = document.getElementById("stockMessage");

function setMedicineMessage(message, isError = false) {
  medicineMessageEl.textContent = message;
  medicineMessageEl.className = "message-box";
  if (isError) medicineMessageEl.classList.add("error");
  else if (message) medicineMessageEl.classList.add("success");
  medicineMessageEl.style.display = message ? "block" : "none";
}

function setStockMessage(message, isError = false) {
  stockMessageEl.textContent = message;
  stockMessageEl.className = "message-box";
  if (isError) stockMessageEl.classList.add("error");
  else if (message) stockMessageEl.classList.add("success");
  stockMessageEl.style.display = message ? "block" : "none";
}

async function loadMedicines() {
  const response = await fetch("/api/admin/medicines", { credentials: "include" });
  if (!response.ok) throw new Error("Failed to load medicines.");

  const data = await response.json();
  const medicines = data.medicines || [];

  if (!medicines.length) {
    medicinesContainer.innerHTML = '<p class="stock-hint">No medicines yet. Add one above.</p>';
    return;
  }

  const table = document.createElement("table");
  table.className = "users-table";
  table.innerHTML = `
    <thead>
      <tr>
        <th>Name</th>
        <th>Category</th>
        <th>Dose</th>
        <th class="users-table-actions">Actions</th>
      </tr>
    </thead>
    <tbody></tbody>
  `;

  const tbody = table.querySelector("tbody");
  for (const medicine of medicines) {
    const row = document.createElement("tr");
    row.innerHTML = `
      <td>${escapeHtml(medicine.name)}</td>
      <td>${escapeHtml(medicine.category || "—")}</td>
      <td>${escapeHtml(medicine.standardDose)}</td>
      <td class="users-table-actions">
        <button class="btn btn-sm btn-danger" data-action="delete">Delete</button>
      </td>
    `;
    row.querySelector('[data-action="delete"]').addEventListener("click", () => deleteMedicine(medicine));
    tbody.appendChild(row);
  }

  medicinesContainer.innerHTML = "";
  medicinesContainer.appendChild(table);
}

async function saveMedicine(event) {
  event.preventDefault();

  const payload = {
    name: medicineNameInput.value.trim(),
    category: medicineCategoryInput.value.trim(),
    standardDose: medicineDoseInput.value,
  };

  try {
    setMedicineMessage("Saving...", false);
    const response = await fetch("/api/admin/medicines", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(payload),
    });

    const data = await response.json();
    if (!response.ok || !data.success) {
      setMedicineMessage(data.message || `Save failed (${response.status})`, true);
      return;
    }

    setMedicineMessage(data.message || "Medicine added.", false);
    medicineForm.reset();
    await loadMedicines();
    await refreshStockEditor();
  } catch (error) {
    console.error("Save medicine error:", error);
    setMedicineMessage("Network error: " + error.message, true);
  }
}

async function deleteMedicine(medicine) {
  const confirmed = window.confirm(`Delete ${medicine.name}? It will be removed from all clinic stock.`);
  if (!confirmed) return;

  try {
    const response = await fetch(`/api/admin/medicines/${medicine.id}`, {
      method: "DELETE",
      credentials: "include",
    });
    const data = await response.json();
    if (!response.ok || !data.success) {
      setMedicineMessage(data.message || `Delete failed (${response.status})`, true);
      return;
    }

    setMedicineMessage(data.message || "Medicine deleted.", false);
    await loadMedicines();
    await refreshStockEditor();
  } catch (error) {
    console.error("Delete medicine error:", error);
    setMedicineMessage("Network error: " + error.message, true);
  }
}

function populateStockClinics() {
  const previous = stockClinicSelect.value;
  stockClinicSelect.innerHTML =
    '<option value="">Select a clinic…</option>' +
    clinicsCache
      .map((clinic) => `<option value="${escapeHtml(clinic.name)}">${escapeHtml(clinic.name)}</option>`)
      .join("");

  if (previous && clinicsCache.some((clinic) => clinic.name === previous)) {
    stockClinicSelect.value = previous;
  }
}

async function refreshStockEditor() {
  const clinic = stockClinicSelect.value;
  if (!clinic) {
    stockEditor.innerHTML = '<p class="stock-hint">Select a clinic to edit its stock levels.</p>';
    saveStockBtn.disabled = true;
    return;
  }

  try {
    const response = await fetch(`/api/admin/stock?clinic=${encodeURIComponent(clinic)}`, {
      credentials: "include",
    });
    if (!response.ok) throw new Error("Failed to load stock.");

    const data = await response.json();
    const items = data.items || [];

    if (!items.length) {
      stockEditor.innerHTML = '<p class="stock-hint">No medicines in the catalog. Add one first.</p>';
      saveStockBtn.disabled = true;
      return;
    }

    stockEditor.innerHTML = items
      .map(
        (item) => `
        <div class="stock-row" data-medicine-id="${item.medicineId}">
          <span class="stock-row-name">${escapeHtml(item.medicine)}</span>
          <input type="number" min="0" step="1" class="form-input stock-input" value="${item.quantity}" />
        </div>
      `
      )
      .join("");
    saveStockBtn.disabled = false;
  } catch (error) {
    console.error("Load stock error:", error);
    stockEditor.innerHTML = '<p class="stock-hint">Could not load stock for this clinic.</p>';
    saveStockBtn.disabled = true;
  }
}

async function saveStock() {
  const clinic = stockClinicSelect.value;
  if (!clinic) return;

  const items = [...stockEditor.querySelectorAll(".stock-row")].map((row) => ({
    medicineId: Number(row.dataset.medicineId),
    quantity: Number(row.querySelector(".stock-input").value),
  }));

  try {
    setStockMessage("Saving...", false);
    saveStockBtn.disabled = true;
    const response = await fetch("/api/admin/stock", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ clinic, items }),
    });

    const data = await response.json();
    if (!response.ok || !data.success) {
      setStockMessage(data.message || `Save failed (${response.status})`, true);
      return;
    }

    setStockMessage(data.message || "Stock updated.", false);
  } catch (error) {
    console.error("Save stock error:", error);
    setStockMessage("Network error: " + error.message, true);
  } finally {
    saveStockBtn.disabled = false;
  }
}

medicineForm.addEventListener("submit", saveMedicine);
stockClinicSelect.addEventListener("change", () => {
  setStockMessage("");
  refreshStockEditor();
});
saveStockBtn.addEventListener("click", saveStock);

MediQueueAuth.ready.then(async (user) => {
  if (!user) return;
  currentUserId = user.id ?? null;
  try {
    setMessage("Loading catalog...", false);
    await loadCatalog();
    setMessage("");
  } catch (error) {
    console.error("Admin initialization error:", error);
    setMessage("Failed to load catalog: " + error.message, true);
  }

  try {
    await loadUsers();
  } catch (error) {
    console.error("Failed to load users:", error);
    usersContainer.textContent = "Failed to load users: " + error.message;
  }

  try {
    await loadClinics();
  } catch (error) {
    console.error("Failed to load clinics:", error);
    clinicsContainer.textContent = "Failed to load clinics: " + error.message;
  }

  try {
    await loadMedicines();
  } catch (error) {
    console.error("Failed to load medicines:", error);
    medicinesContainer.textContent = "Failed to load medicines: " + error.message;
  }
});
