const bcrypt = require("bcryptjs");

const PUBLIC_REGISTER_ROLES = ["clinician", "dho"];
const ADMIN_ASSIGNABLE_ROLES = ["clinician", "dho", "admin"];

function toSessionUser(row) {
  if (!row) {
    return null;
  }

  const user = {
    id: row.id,
    email: row.email,
    role: row.role,
    name: row.name,
  };

  if (row.clinic) {
    user.clinic = row.clinic;
  }
  if (row.district) {
    user.district = row.district;
  }

  return user;
}

function normalizeEmail(email) {
  return String(email || "")
    .trim()
    .toLowerCase();
}

async function hashPassword(password) {
  return bcrypt.hash(password, 10);
}

async function verifyPassword(password, passwordHash) {
  if (!passwordHash) {
    return false;
  }
  return bcrypt.compare(password, passwordHash);
}

async function findUserByEmail(db, email) {
  return db.get("SELECT * FROM users WHERE email = ?", [normalizeEmail(email)]);
}

async function findUserByGoogleId(db, googleId) {
  return db.get("SELECT * FROM users WHERE google_id = ?", [googleId]);
}

async function createLocalUser(db, { email, password, name, role, clinic, district }) {
  const normalizedEmail = normalizeEmail(email);
  const passwordHash = await hashPassword(password);

  const result = await db.run(
    `INSERT INTO users (email, password_hash, name, role, clinic, district, auth_provider)
     VALUES (?, ?, ?, ?, ?, ?, 'local')`,
    [normalizedEmail, passwordHash, name.trim(), role, clinic || null, district || null]
  );

  return db.get("SELECT * FROM users WHERE id = ?", [result.lastID]);
}

async function authenticateLocalUser(db, email, password) {
  const user = await findUserByEmail(db, email);
  if (!user || !user.password_hash) {
    return null;
  }

  const valid = await verifyPassword(password, user.password_hash);
  return valid ? user : null;
}

async function findOrCreateGoogleUser(db, { googleId, email, name }) {
  const normalizedEmail = normalizeEmail(email);
  let user = await findUserByGoogleId(db, googleId);

  if (!user && normalizedEmail) {
    user = await findUserByEmail(db, normalizedEmail);
    if (user) {
      await db.run(
        "UPDATE users SET google_id = ?, auth_provider = 'google' WHERE id = ?",
        [googleId, user.id]
      );
      user = await db.get("SELECT * FROM users WHERE id = ?", [user.id]);
      return user;
    }
  }

  if (user) {
    return user;
  }

  const displayName = String(name || normalizedEmail || "MediQueue User").trim();
  const result = await db.run(
    `INSERT INTO users (email, name, role, google_id, auth_provider)
     VALUES (?, ?, 'clinician', ?, 'google')`,
    [normalizedEmail || `${googleId}@google.oauth`, displayName, googleId]
  );

  return db.get("SELECT * FROM users WHERE id = ?", [result.lastID]);
}

function validateRegistrationInput({ name, email, password, role, clinic, district }) {
  const trimmedName = String(name || "").trim();
  const normalizedEmail = normalizeEmail(email);
  const chosenRole = String(role || "clinician").trim().toLowerCase();

  if (!trimmedName || trimmedName.length < 2) {
    return { ok: false, message: "Please enter your full name." };
  }

  if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    return { ok: false, message: "Please enter a valid work email." };
  }

  if (!password || password.length < 8) {
    return { ok: false, message: "Password must be at least 8 characters." };
  }

  if (!PUBLIC_REGISTER_ROLES.includes(chosenRole)) {
    return { ok: false, message: "Invalid role selected." };
  }

  if (chosenRole === "clinician" && !String(clinic || "").trim()) {
    return { ok: false, message: "Clinic assignment is required for clinicians." };
  }

  if (chosenRole === "dho" && !String(district || "").trim()) {
    return { ok: false, message: "District assignment is required for DHO accounts." };
  }

  return {
    ok: true,
    data: {
      name: trimmedName,
      email: normalizedEmail,
      password,
      role: chosenRole,
      clinic: chosenRole === "clinician" ? String(clinic).trim() : null,
      district: chosenRole === "dho" ? String(district).trim() : null,
    },
  };
}

async function listUsers(db) {
  return db.all(
    `SELECT id, email, name, role, clinic, district, auth_provider, created_at
     FROM users
     ORDER BY created_at DESC, id DESC`
  );
}

async function countAdmins(db) {
  const row = await db.get("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'");
  return row?.count || 0;
}

function validateAdminUserInput(body, { isEdit = false } = {}) {
  const trimmedName = String(body?.name || "").trim();
  const normalizedEmail = normalizeEmail(body?.email);
  const chosenRole = String(body?.role || "clinician").trim().toLowerCase();
  const password = body?.password ? String(body.password) : "";
  const clinic = String(body?.clinic || "").trim();
  const district = String(body?.district || "").trim();

  if (!trimmedName || trimmedName.length < 2) {
    return { ok: false, message: "Please enter the user's full name." };
  }

  if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    return { ok: false, message: "Please enter a valid email address." };
  }

  if (!ADMIN_ASSIGNABLE_ROLES.includes(chosenRole)) {
    return { ok: false, message: "Invalid role selected." };
  }

  if (!isEdit && (!password || password.length < 8)) {
    return { ok: false, message: "Password must be at least 8 characters." };
  }

  if (isEdit && password && password.length < 8) {
    return { ok: false, message: "Password must be at least 8 characters." };
  }

  if (chosenRole === "clinician" && !clinic) {
    return { ok: false, message: "Clinic assignment is required for clinicians." };
  }

  if (chosenRole === "dho" && !district) {
    return { ok: false, message: "District assignment is required for DHO accounts." };
  }

  return {
    ok: true,
    data: {
      name: trimmedName,
      email: normalizedEmail,
      password,
      role: chosenRole,
      clinic: chosenRole === "clinician" ? clinic : null,
      district: chosenRole === "dho" ? district : null,
    },
  };
}

async function adminCreateUser(db, { email, password, name, role, clinic, district }) {
  const normalizedEmail = normalizeEmail(email);
  const passwordHash = await hashPassword(password);

  const result = await db.run(
    `INSERT INTO users (email, password_hash, name, role, clinic, district, auth_provider)
     VALUES (?, ?, ?, ?, ?, ?, 'local')`,
    [normalizedEmail, passwordHash, name.trim(), role, clinic || null, district || null]
  );

  return db.get("SELECT * FROM users WHERE id = ?", [result.lastID]);
}

async function adminUpdateUser(db, id, { email, password, name, role, clinic, district }) {
  const normalizedEmail = normalizeEmail(email);

  await db.run(
    `UPDATE users
     SET email = ?, name = ?, role = ?, clinic = ?, district = ?
     WHERE id = ?`,
    [normalizedEmail, name.trim(), role, clinic || null, district || null, id]
  );

  if (password) {
    const passwordHash = await hashPassword(password);
    await db.run("UPDATE users SET password_hash = ? WHERE id = ?", [passwordHash, id]);
  }

  return db.get("SELECT * FROM users WHERE id = ?", [id]);
}

async function deleteUser(db, id) {
  await db.run("DELETE FROM users WHERE id = ?", [id]);
}

module.exports = {
  PUBLIC_REGISTER_ROLES,
  ADMIN_ASSIGNABLE_ROLES,
  toSessionUser,
  normalizeEmail,
  findUserByEmail,
  findUserByGoogleId,
  createLocalUser,
  authenticateLocalUser,
  findOrCreateGoogleUser,
  validateRegistrationInput,
  listUsers,
  countAdmins,
  validateAdminUserInput,
  adminCreateUser,
  adminUpdateUser,
  deleteUser,
};
