const path = require("path");
const { open } = require("sqlite");
const sqlite3 = require("sqlite3");
const bcrypt = require("bcryptjs");

const dbPath = path.join(__dirname, "triage.db");

const seedDiseases = [
  {
    disease: "Acute Coronary Syndrome",
    specialty: "Cardiology",
    redFlag: 1,
    symptoms: ["Chest Pain", "Shortness of Breath", "Nausea/Vomiting", "Fatigue", "Palpitations"],
  },
  {
    disease: "Pulmonary Embolism",
    specialty: "Pulmonology",
    redFlag: 1,
    symptoms: ["Chest Pain", "Shortness of Breath", "Dizziness", "Palpitations"],
  },
  {
    disease: "Asthma Exacerbation",
    specialty: "Pulmonology",
    redFlag: 0,
    symptoms: ["Shortness of Breath", "Cough", "Chest Pain", "Fatigue"],
  },
  {
    disease: "Community-Acquired Pneumonia",
    specialty: "Pulmonology",
    redFlag: 0,
    symptoms: ["Fever", "Cough", "Shortness of Breath", "Fatigue", "Chest Pain"],
  },
  {
    disease: "Migraine",
    specialty: "Neurology",
    redFlag: 0,
    symptoms: ["Severe Headache", "Nausea/Vomiting", "Dizziness"],
  },
  {
    disease: "Possible Stroke",
    specialty: "Neurology",
    redFlag: 1,
    symptoms: ["Severe Headache", "Dizziness", "Chest Pain"],
  },
  {
    disease: "Gastroenteritis",
    specialty: "Internal Medicine",
    redFlag: 0,
    symptoms: ["Fever", "Nausea/Vomiting", "Abdominal Pain", "Fatigue"],
  },
  {
    disease: "Acute Appendicitis",
    specialty: "General Surgery",
    redFlag: 1,
    symptoms: ["Abdominal Pain", "Fever", "Nausea/Vomiting"],
  },
  {
    disease: "Upper Respiratory Tract Infection",
    specialty: "Internal Medicine",
    redFlag: 0,
    symptoms: ["Fever", "Cough", "Sore Throat", "Fatigue"],
  },
  {
    disease: "Cardiac Arrhythmia",
    specialty: "Cardiology",
    redFlag: 1,
    symptoms: ["Palpitations", "Dizziness", "Chest Pain", "Shortness of Breath"],
  },
  {
    disease: "Malaria",
    specialty: "Internal Medicine",
    redFlag: 1,
    symptoms: ["Fever", "Chills", "Sweating", "Headache", "Fatigue", "Nausea/Vomiting"],
  },
  {
    disease: "Typhoid Fever",
    specialty: "Internal Medicine",
    redFlag: 1,
    symptoms: ["Fever", "Abdominal Pain", "Headache", "Fatigue", "Diarrhea", "Nausea/Vomiting"],
  },
  {
    disease: "Cholera",
    specialty: "Internal Medicine",
    redFlag: 1,
    symptoms: ["Watery Diarrhea", "Vomiting", "Dehydration", "Abdominal Cramps", "Fatigue"],
  },
  {
    disease: "Acute Infectious Diarrhea",
    specialty: "Internal Medicine",
    redFlag: 0,
    symptoms: ["Diarrhea", "Abdominal Pain", "Fever", "Nausea/Vomiting", "Dehydration"],
  },
  {
    disease: "Dengue Fever",
    specialty: "Internal Medicine",
    redFlag: 1,
    symptoms: ["High Fever", "Severe Headache", "Muscle Pain", "Joint Pain", "Nausea/Vomiting", "Fatigue"],
  },
  {
    disease: "Tuberculosis (Pulmonary)",
    specialty: "Pulmonology",
    redFlag: 1,
    symptoms: ["Cough", "Fever", "Weight Loss", "Night Sweats", "Chest Pain", "Fatigue"],
  },
];

const seedClinics = [
  { name: "Kiwenda HC III", district: "Wakiso", lat: 0.4124, lng: 32.6781, type: "HC III" },
  { name: "Namataba HC II", district: "Mukono", lat: 0.3582, lng: 32.7456, type: "HC II" },
  { name: "Kasangati HC IV", district: "Wakiso", lat: 0.4381, lng: 32.5923, type: "HC IV" },
  { name: "Seeta HC III", district: "Mukono", lat: 0.3356, lng: 32.6984, type: "HC III" },
  { name: "Namanve HC II", district: "Wakiso", lat: 0.3189, lng: 32.7127, type: "HC II" },
];

const seedMedicines = [
  { name: "Coartem", category: "Antimalarial", standardDose: 10 },
  { name: "Ciprofloxacin", category: "Antibiotic", standardDose: 20 },
  { name: "Amoxicillin", category: "Antibiotic", standardDose: 15 },
  { name: "Paracetamol", category: "Analgesic", standardDose: 20 },
];

const INVENTORY_CLINIC_NAME = "Kiwenda HC III";

const seedClinicStock = [
  { medicine: "Paracetamol", quantity: 150 },
  { medicine: "Amoxicillin", quantity: 80 },
  { medicine: "Coartem", quantity: 15 },
  { medicine: "Ciprofloxacin", quantity: 40 },
];

const seedClinicalGuidelines = [
  {
    diseaseName: "Malaria",
    protocolText:
      "Confirm malaria with RDT or microscopy before treatment. Uncomplicated malaria: treat with artemether-lumefantrine (Coartem) weight-based for 3 days. Counsel on completion of full course and use of insecticide-treated nets. Severe malaria: administer IV artesunate and refer immediately to a higher-level facility. Reassess at 24, 48, and 72 hours; repeat RDT only if symptoms persist after completed treatment.",
    redFlags: [
      "Convulsions or impaired consciousness",
      "Unable to drink or breastfeed",
      "Persistent vomiting",
      "Severe anemia or pallor",
      "Respiratory distress",
      "Jaundice",
    ],
  },
  {
    diseaseName: "Typhoid",
    protocolText:
      "Suspect typhoid in prolonged fever with abdominal symptoms; confirm with blood culture where available. Uncomplicated typhoid: oral ciprofloxacin per Uganda clinical guidelines for appropriate duration, with hydration and paracetamol for fever. Ensure safe water, food hygiene, and contact education. Monitor for clinical improvement within 48–72 hours. Escalate to injectable ceftriaxone and referral if no improvement, severe illness, or complications.",
    redFlags: [
      "Signs of intestinal perforation (severe abdominal pain, rigidity)",
      "Severe dehydration or shock",
      "Altered consciousness",
      "Persistent high fever beyond 5 days on treatment",
      "Significant bleeding",
    ],
  },
  {
    diseaseName: "Pneumonia",
    protocolText:
      "Assess for pneumonia using IMCI/WHO criteria: cough with fast breathing and chest indrawing. Non-severe community-acquired pneumonia: first-line oral amoxicillin weight-based for 5 days. Provide paracetamol for fever, encourage fluids, and schedule follow-up at 48 hours. Severe or very severe pneumonia: give first dose of antibiotics at facility and refer urgently for oxygen and inpatient care. Reassess at 48 hours; switch therapy if no improvement.",
    redFlags: [
      "Chest indrawing or severe respiratory distress",
      "Central cyanosis or SpO2 below 90%",
      "Inability to feed or drink",
      "Convulsions or lethargy/unconsciousness",
      "Stridor in calm child",
    ],
  },
];

let db;
let dbInitPromise;

async function initializeDatabase() {
  if (db) {
    return db;
  }

  if (!dbInitPromise) {
    dbInitPromise = (async () => {
      const connection = await open({
        filename: dbPath,
        driver: sqlite3.Database,
      });

      await connection.exec("PRAGMA foreign_keys = ON");

      await connection.exec(`
    CREATE TABLE IF NOT EXISTS diseases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      disease TEXT NOT NULL UNIQUE,
      specialty TEXT NOT NULL,
      red_flag INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS disease_symptoms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      disease_id INTEGER NOT NULL,
      symptom TEXT NOT NULL,
      UNIQUE(disease_id, symptom),
      FOREIGN KEY(disease_id) REFERENCES diseases(id)
    );

    CREATE TABLE IF NOT EXISTS triage_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_name TEXT NOT NULL,
      selected_symptoms TEXT NOT NULL,
      urgency_label TEXT NOT NULL,
      urgency_score INTEGER NOT NULL,
      assigned_doctor TEXT NOT NULL,
      assigned_specialty TEXT NOT NULL,
      likely_conditions TEXT NOT NULL,
      patient_profile TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS ai_decisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      log_id INTEGER NOT NULL UNIQUE,
      confidence INTEGER NOT NULL,
      escalation_required INTEGER NOT NULL,
      trace_payload TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(log_id) REFERENCES triage_logs(id)
    );

    CREATE TABLE IF NOT EXISTS clinics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      district TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      type TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS medicines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      category TEXT,
      standard_dose INTEGER
    );

    CREATE TABLE IF NOT EXISTS clinic_stock (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      medicine_id INTEGER,
      clinic_name TEXT,
      quantity INTEGER DEFAULT 0,
      FOREIGN KEY(medicine_id) REFERENCES medicines(id)
    );

    CREATE TABLE IF NOT EXISTS prescriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      triage_log_id INTEGER NOT NULL,
      medicine_id INTEGER NOT NULL,
      quantity_dispensed INTEGER NOT NULL,
      dispensed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(triage_log_id) REFERENCES triage_logs(id),
      FOREIGN KEY(medicine_id) REFERENCES medicines(id)
    );

    CREATE TABLE IF NOT EXISTS clinical_guidelines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      disease_name TEXT NOT NULL,
      protocol_text TEXT NOT NULL,
      red_flags_json TEXT NOT NULL DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'clinician',
      clinic TEXT,
      district TEXT,
      google_id TEXT UNIQUE,
      auth_provider TEXT NOT NULL DEFAULT 'local',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

      db = connection;

      await migrateInventorySchema();
      await migrateUsersSchema();
      await migrateTriageLogsSchema();
      await syncSeedDiseases();
      await syncClinicReferenceData();
      await syncInventorySeed();
      await syncDemoUsers();

      return db;
    })().catch((error) => {
      dbInitPromise = null;
      db = null;
      throw error;
    });
  }

  return dbInitPromise;
}

async function migrateUsersSchema() {
  const tableInfo = await db.get(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'"
  );

  if (!tableInfo?.sql) {
    return;
  }

  const needsMigration =
    tableInfo.sql.includes("CHECK(role IN ('clinician', 'dho'))") ||
    tableInfo.sql.includes("DEFAULT 'email'");

  if (!needsMigration) {
    return;
  }

  await db.exec(`
    CREATE TABLE users_migrated (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'clinician',
      clinic TEXT,
      district TEXT,
      google_id TEXT UNIQUE,
      auth_provider TEXT NOT NULL DEFAULT 'local',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    INSERT INTO users_migrated (
      id, email, password_hash, name, role, clinic, district, google_id, auth_provider, created_at
    )
    SELECT
      id,
      email,
      password_hash,
      name,
      role,
      clinic,
      district,
      google_id,
      CASE WHEN auth_provider = 'email' THEN 'local' ELSE auth_provider END,
      created_at
    FROM users;

    DROP TABLE users;
    ALTER TABLE users_migrated RENAME TO users;
  `);
}

async function migrateTriageLogsSchema() {
  const columns = await db.all("PRAGMA table_info(triage_logs)");
  if (!columns.some((column) => column.name === "patient_profile")) {
    await db.exec("ALTER TABLE triage_logs ADD COLUMN patient_profile TEXT");
  }
}

async function migrateInventorySchema() {
  const medicineColumns = await db.all("PRAGMA table_info(medicines)");
  const stockColumns = await db.all("PRAGMA table_info(clinic_stock)");

  const medicinesNeedsReset =
    medicineColumns.length > 0 && !medicineColumns.some((column) => column.name === "standard_dose");
  const stockNeedsReset =
    stockColumns.length > 0 && !stockColumns.some((column) => column.name === "clinic_name");

  if (!medicinesNeedsReset && !stockNeedsReset) {
    return;
  }

  await db.exec("DELETE FROM prescriptions");
  await db.exec("DROP TABLE IF EXISTS clinic_stock");
  await db.exec("DROP TABLE IF EXISTS medicines");

  await db.exec(`
    CREATE TABLE IF NOT EXISTS medicines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      category TEXT,
      standard_dose INTEGER
    );

    CREATE TABLE IF NOT EXISTS clinic_stock (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      medicine_id INTEGER,
      clinic_name TEXT,
      quantity INTEGER DEFAULT 0,
      FOREIGN KEY(medicine_id) REFERENCES medicines(id)
    );
  `);
}

async function syncSeedDiseases() {
  for (const entry of seedDiseases) {
    const existing = await db.get("SELECT id FROM diseases WHERE disease = ?", [entry.disease]);
    let diseaseId;

    if (existing) {
      diseaseId = existing.id;
      await db.run("UPDATE diseases SET specialty = ?, red_flag = ? WHERE id = ?", [
        entry.specialty,
        entry.redFlag,
        diseaseId,
      ]);
      await db.run("DELETE FROM disease_symptoms WHERE disease_id = ?", [diseaseId]);
    } else {
      const inserted = await db.run(
        "INSERT INTO diseases (disease, specialty, red_flag) VALUES (?, ?, ?)",
        [entry.disease, entry.specialty, entry.redFlag]
      );
      diseaseId = inserted.lastID;
    }

    const uniqueSymptoms = [...new Set(entry.symptoms)];
    for (const symptom of uniqueSymptoms) {
      await db.run("INSERT INTO disease_symptoms (disease_id, symptom) VALUES (?, ?)", [diseaseId, symptom]);
    }
  }
}

async function syncInventorySeed() {
  try {
    for (const medicine of seedMedicines) {
      await db.run(
        "INSERT OR IGNORE INTO medicines (name, category, standard_dose) VALUES (?, ?, ?)",
        [medicine.name, medicine.category, medicine.standardDose]
      );
    }

    const clinicianClinics = await db.all(
      "SELECT DISTINCT clinic FROM users WHERE clinic IS NOT NULL AND TRIM(clinic) != ''"
    );
    const clinicNames = new Set([INVENTORY_CLINIC_NAME]);
    for (const row of clinicianClinics) {
      clinicNames.add(row.clinic);
    }

    for (const clinicName of clinicNames) {
      for (const stockEntry of seedClinicStock) {
        const medicine = await db.get("SELECT id FROM medicines WHERE name = ?", [stockEntry.medicine]);
        if (!medicine) {
          continue;
        }

        const existing = await db.get(
          "SELECT id FROM clinic_stock WHERE clinic_name = ? AND medicine_id = ?",
          [clinicName, medicine.id]
        );

        if (existing) {
          await db.run("UPDATE clinic_stock SET quantity = ? WHERE id = ?", [
            stockEntry.quantity,
            existing.id,
          ]);
        } else {
          await db.run(
            "INSERT INTO clinic_stock (medicine_id, clinic_name, quantity) VALUES (?, ?, ?)",
            [medicine.id, clinicName, stockEntry.quantity]
          );
        }
      }
    }

    console.log("Inventory seed data synced.");
  } catch (error) {
    console.error("Failed to sync inventory seed data:", error);
  }
}

async function syncClinicReferenceData() {
  for (const clinic of seedClinics) {
    const existing = await db.get("SELECT id FROM clinics WHERE name = ?", [clinic.name]);

    if (existing) {
      await db.run("UPDATE clinics SET district = ?, lat = ?, lng = ?, type = ? WHERE id = ?", [
        clinic.district,
        clinic.lat,
        clinic.lng,
        clinic.type,
        existing.id,
      ]);
    } else {
      await db.run(
        "INSERT INTO clinics (name, district, lat, lng, type) VALUES (?, ?, ?, ?, ?)",
        [clinic.name, clinic.district, clinic.lat, clinic.lng, clinic.type]
      );
    }
  }

  for (const guideline of seedClinicalGuidelines) {
    const redFlagsJson = JSON.stringify(guideline.redFlags);
    const existing = await db.get("SELECT id FROM clinical_guidelines WHERE disease_name = ?", [
      guideline.diseaseName,
    ]);

    if (existing) {
      await db.run(
        "UPDATE clinical_guidelines SET protocol_text = ?, red_flags_json = ? WHERE id = ?",
        [guideline.protocolText, redFlagsJson, existing.id]
      );
    } else {
      await db.run(
        "INSERT INTO clinical_guidelines (disease_name, protocol_text, red_flags_json) VALUES (?, ?, ?)",
        [guideline.diseaseName, guideline.protocolText, redFlagsJson]
      );
    }
  }
}

const seedDemoUsers = [
  {
    email: "clinician@mediqueue.demo",
    password: "demo123",
    name: "Dr. Sarah Nakato",
    role: "clinician",
    clinic: "Kiwenda HC III",
  },
  {
    email: "dho@mediqueue.demo",
    password: "demo123",
    name: "Dr. James Okello",
    role: "dho",
    district: "Wakiso",
  },
  {
    email: "admin@mediqueue.demo",
    password: "demo123",
    name: "System Administrator",
    role: "admin",
  },
];

async function syncDemoUsers() {
  for (const demo of seedDemoUsers) {
    const existing = await db.get("SELECT id FROM users WHERE email = ?", [demo.email]);
    if (existing) {
      continue;
    }

    const passwordHash = await bcrypt.hash(demo.password, 10);
    await db.run(
      `INSERT INTO users (email, password_hash, name, role, clinic, district, auth_provider)
       VALUES (?, ?, ?, ?, ?, ?, 'local')`,
      [
        demo.email,
        passwordHash,
        demo.name,
        demo.role,
        demo.clinic || null,
        demo.district || null,
      ]
    );
  }
}

module.exports = {
  initializeDatabase,
};
