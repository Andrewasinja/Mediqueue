require('dotenv').config();

const path = require("path");
const express = require("express");
const session = require("express-session");
const passport = require("passport");
const GoogleStrategy = require("passport-google-oauth20").Strategy;
const { initializeDatabase } = require("./db");
const {
  toSessionUser,
  authenticateLocalUser,
  createLocalUser,
  findUserByEmail,
  findOrCreateGoogleUser,
  validateRegistrationInput,
  listUsers,
  countAdmins,
  validateAdminUserInput,
  adminCreateUser,
  adminUpdateUser,
  deleteUser,
} = require("./userAuth");
const { HfInference } = require("@huggingface/inference");
const Groq = require("groq-sdk");

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || "admin";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "admin123";
const HF_API_KEY = process.env.HF_API_KEY || null;
const GROQ_API_KEY = process.env.GROQ_API_KEY || null;
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || "";
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || "";
const GOOGLE_CALLBACK_URL =
  process.env.GOOGLE_CALLBACK_URL || `http://localhost:${PORT}/api/auth/google/callback`;
const googleAuthEnabled = Boolean(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET);

// Initialize Hugging Face client if API key is available
const hf = HF_API_KEY ? new HfInference(HF_API_KEY) : null;
const groq = GROQ_API_KEY ? new Groq({ apiKey: GROQ_API_KEY }) : null;
console.log("HF API Key loaded:", HF_API_KEY ? "Yes (length: " + HF_API_KEY.length + ")" : "No");
console.log("Groq API Key loaded:", GROQ_API_KEY ? "Yes (length: " + GROQ_API_KEY.length + ")" : "No");
console.log("Google OAuth:", googleAuthEnabled ? "Enabled" : "Disabled (set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET)");

function parseBasicAuthHeader(authHeader) {
  if (!authHeader || !authHeader.startsWith("Basic ")) {
    return null;
  }

  const base64 = authHeader.slice(6).trim();
  const decoded = Buffer.from(base64, "base64").toString("utf8");
  const separatorIndex = decoded.indexOf(":");

  if (separatorIndex === -1) {
    return null;
  }

  return {
    username: decoded.slice(0, separatorIndex),
    password: decoded.slice(separatorIndex + 1),
  };
}

function requireAdminAuth(req, res, next) {
  const credentials = parseBasicAuthHeader(req.headers.authorization);

  if (!credentials || credentials.username !== ADMIN_USERNAME || credentials.password !== ADMIN_PASSWORD) {
    res.set("WWW-Authenticate", 'Basic realm="MediQueue Admin"');
    return res.status(401).json({ message: "Admin authentication required." });
  }

  next();
}

app.use(express.json());
app.use(
  session({
    secret: "mediqueue-demo-secret-key-2024",
    resave: false,
    saveUninitialized: false,
    cookie: { secure: false, maxAge: 24 * 60 * 60 * 1000 },
  })
);

function requireAuth(req, res, next) {
  if (!req.session?.user) {
    return res.status(401).json({ success: false, message: "Authentication required." });
  }
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.session?.user) {
      return res.status(401).json({ success: false, message: "Authentication required." });
    }
    if (!roles.includes(req.session.user.role)) {
      return res.status(403).json({ success: false, message: "Forbidden." });
    }
    next();
  };
}

const clinicianOrAdmin = [requireAuth, requireRole("clinician", "admin")];
const dhoOrAdmin = [requireAuth, requireRole("dho", "admin")];
const clinicianDhoOrAdmin = [requireAuth, requireRole("clinician", "dho", "admin")];
const adminOnly = [requireAuth, requireRole("admin")];

const PAGE_HOME_BY_ROLE = {
  clinician: "/intake.html",
  dho: "/dho-dashboard.html",
  admin: "/admin.html",
};

function establishSession(req, res, userRow) {
  req.session.user = toSessionUser(userRow);
  return res.json({ success: true, user: req.session.user });
}

app.get("/api/auth/providers", (req, res) => {
  res.json({
    google: googleAuthEnabled,
  });
});

app.post("/api/auth/register", async (req, res) => {
  try {
    const validation = validateRegistrationInput(req.body);
    if (!validation.ok) {
      return res.status(400).json({ success: false, message: validation.message });
    }

    const db = await initializeDatabase();
    const existing = await findUserByEmail(db, validation.data.email);
    if (existing) {
      return res.status(409).json({
        success: false,
        message: "An account with this email already exists. Sign in instead.",
      });
    }

    const user = await createLocalUser(db, validation.data);
    return establishSession(req, res, user);
  } catch (error) {
    console.error("Registration failed:", error);
    return res.status(500).json({ success: false, message: "Could not create account." });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const email = String(req.body.email || "").trim();
    const password = String(req.body.password || "");

    if (!email || !password) {
      return res.status(401).json({ success: false, message: "Invalid email or password." });
    }

    const db = await initializeDatabase();
    const user = await authenticateLocalUser(db, email, password);

    if (!user) {
      return res.status(401).json({ success: false, message: "Invalid email or password." });
    }

    return establishSession(req, res, user);
  } catch (error) {
    console.error("Login failed:", error);
    return res.status(500).json({ success: false, message: "Login failed." });
  }
});

app.post("/api/auth/logout", (req, res) => {
  req.session.destroy((error) => {
    if (error) {
      console.error("Logout failed:", error);
      return res.status(500).json({ success: false, message: "Failed to log out." });
    }
    res.clearCookie("connect.sid");
    res.json({ success: true });
  });
});

app.get("/api/auth/me", (req, res) => {
  if (!req.session?.user) {
    return res.status(401).json({ success: false, message: "Not authenticated." });
  }
  res.json({ success: true, user: req.session.user });
});

if (googleAuthEnabled) {
  app.use(passport.initialize());

  passport.use(
    new GoogleStrategy(
      {
        clientID: GOOGLE_CLIENT_ID,
        clientSecret: GOOGLE_CLIENT_SECRET,
        callbackURL: GOOGLE_CALLBACK_URL,
      },
      async (accessToken, refreshToken, profile, done) => {
        try {
          const db = await initializeDatabase();
          const user = await findOrCreateGoogleUser(db, {
            googleId: profile.id,
            email: profile.emails?.[0]?.value,
            name: profile.displayName,
          });
          done(null, toSessionUser(user));
        } catch (error) {
          done(error);
        }
      }
    )
  );

  app.get(
    "/api/auth/google",
    passport.authenticate("google", { scope: ["profile", "email"], session: false })
  );

  app.get(
    "/api/auth/google/callback",
    passport.authenticate("google", {
      failureRedirect: "/login.html?error=google",
      session: false,
    }),
    (req, res) => {
      req.session.user = req.user;
      const destination = PAGE_HOME_BY_ROLE[req.user.role] || "/login.html";
      res.redirect(destination);
    }
  );
} else {
  app.get("/api/auth/google", (req, res) => {
    res.redirect("/login.html?error=google_disabled");
  });
}

function requirePageRole(...roles) {
  return (req, res, next) => {
    const user = req.session?.user;
    if (!user) {
      return res.redirect("/login.html");
    }
    if (!roles.includes(user.role)) {
      return res.redirect(PAGE_HOME_BY_ROLE[user.role] || "/login.html");
    }
    next();
  };
}

function sendPage(filename) {
  return (req, res) => {
    res.sendFile(path.join(__dirname, filename));
  };
}

function sendGuestHome(req, res) {
  const user = req.session?.user;
  if (user) {
    return res.redirect(PAGE_HOME_BY_ROLE[user.role] || "/login.html");
  }
  res.sendFile(path.join(__dirname, "home.html"));
}

app.get("/", sendGuestHome);
app.get("/home.html", sendGuestHome);

app.get("/intake.html", requirePageRole("clinician", "admin"), sendPage("intake.html"));
app.get("/diagnosis.html", requirePageRole("clinician", "admin"), sendPage("diagnosis.html"));
app.get("/dashboard.html", requirePageRole("clinician", "admin"), sendPage("dashboard.html"));
app.get("/dho-dashboard.html", requirePageRole("dho", "admin"), sendPage("dho-dashboard.html"));
app.get("/admin.html", requirePageRole("admin"), sendPage("admin.html"));
app.get("/admin.js", requirePageRole("admin"), sendPage("admin.js"));

app.use(express.static(__dirname));

const doctorBySpecialty = {
  Cardiology: "Dr. Smith",
  Pulmonology: "Dr. Ahmed",
  Neurology: "Dr. Rao",
  "General Surgery": "Dr. Kim",
  "Internal Medicine": "Dr. Li",
};

const DISEASE_MEDICINE_MAP = {
  Malaria: "Coartem",
  "Typhoid Fever": "Ciprofloxacin",
  Gastroenteritis: "Amoxicillin",
  Migraine: "Paracetamol",
  "Community-Acquired Pneumonia": "Amoxicillin",
  "Upper Respiratory Tract Infection": "Amoxicillin",
  Cholera: "Ciprofloxacin",
  "Acute Infectious Diarrhea": "Ciprofloxacin",
  "Dengue Fever": "Paracetamol",
};

const DEFAULT_CLINIC_NAME = "Kiwenda HC III";
const LOW_STOCK_THRESHOLD = 20;

const symptomLexicon = {
  fever: "Fever",
  "high fever": "High Fever",
  cough: "Cough",
  "sore throat": "Sore Throat",
  chills: "Chills",
  sweating: "Sweating",
  headache: "Headache",
  "severe headache": "Severe Headache",
  dizziness: "Dizziness",
  fatigue: "Fatigue",
  "shortness of breath": "Shortness of Breath",
  breathless: "Shortness of Breath",
  "chest pain": "Chest Pain",
  palpitations: "Palpitations",
  vomiting: "Vomiting",
  nausea: "Nausea/Vomiting",
  diarrhea: "Diarrhea",
  "watery diarrhea": "Watery Diarrhea",
  "abdominal pain": "Abdominal Pain",
  "abdominal cramps": "Abdominal Cramps",
  dehydration: "Dehydration",
  "weight loss": "Weight Loss",
  "night sweats": "Night Sweats",
  "joint pain": "Joint Pain",
  "muscle pain": "Muscle Pain",
};

function normalizeSymptoms(rawSymptoms) {
  const asArray = Array.isArray(rawSymptoms)
    ? rawSymptoms
    : String(rawSymptoms || "")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);

  return [...new Set(asArray.map((item) => item.trim()).filter(Boolean))];
}

async function getDiseaseCatalog(db) {
  const rows = await db.all(
    `SELECT d.id, d.disease, d.specialty, d.red_flag, ds.symptom
     FROM diseases d
     LEFT JOIN disease_symptoms ds ON ds.disease_id = d.id
     ORDER BY d.disease ASC, ds.symptom ASC`
  );

  const grouped = new Map();
  for (const row of rows) {
    if (!grouped.has(row.id)) {
      grouped.set(row.id, {
        id: row.id,
        disease: row.disease,
        specialty: row.specialty,
        redFlag: row.red_flag === 1,
        symptoms: [],
      });
    }

    if (row.symptom) {
      grouped.get(row.id).symptoms.push(row.symptom);
    }
  }

  return [...grouped.values()];
}

function computeUrgency(likelyConditions, symptoms) {
  const topCondition = likelyConditions[0];
  const symptomCount = symptoms.length;
  const topConfidence = topCondition?.confidence || 0;
  const matchedSignals = topCondition?.matchedSymptoms?.length || 0;
  const redFlagBoost = topCondition?.redFlag ? 1 : 0;

  const weightedScore =
    1 +
    symptomCount * 0.45 +
    matchedSignals * 0.55 +
    topConfidence * 0.018 +
    redFlagBoost * 0.8;

  const score = Math.max(1, Math.min(5, Math.round(weightedScore)));

  if (score >= 5) return { score: 5, label: "Urgent", className: "priority-high" };
  if (score === 4) return { score: 4, label: "High Priority", className: "priority-high" };
  if (score === 3) return { score: 3, label: "Priority", className: "priority-medium" };
  if (score === 2) return { score: 2, label: "Moderate", className: "priority-medium" };
  return { score: 1, label: "Standard", className: "priority-low" };
}

function getConfidence(likelyConditions, symptomCount) {
  const topConfidence = likelyConditions[0]?.confidence || 0;
  const signalStrength = Math.min(100, symptomCount * 15);
  return Math.round(topConfidence * 0.7 + signalStrength * 0.3);
}

function shouldEscalate(urgency, confidence, symptoms, likelyConditions) {
  if (urgency.score >= 5) return true;
  if (confidence < 35) return true;
  if (likelyConditions.length === 0) return true;
  const redFlagDetected = likelyConditions.some((entry) => entry.redFlag && entry.matchedSymptoms.length >= 2);
  if (redFlagDetected) return true;
  return symptoms.length >= 5;
}

function buildExplanation({ symptoms, likelyConditions, urgency, assignment, confidence, escalationRequired }) {
  const topCondition = likelyConditions[0]?.disease || "No dominant condition";
  const matched = likelyConditions[0]?.matchedSymptoms || [];

  return {
    summary: `Urgency is ${urgency.label} (${urgency.score}/5) with ${confidence}% confidence; routed to ${assignment.doctor}.`,
    matchedSignals: matched,
    topCondition,
    rationale: [
      `Selected symptoms: ${symptoms.join(", ") || "none"}`,
      `Top matched condition: ${topCondition}`,
      `Assigned specialty: ${assignment.specialty}`,
      escalationRequired
        ? "Escalation triggered: clinician review recommended before final action."
        : "No escalation trigger detected.",
    ],
  };
}

function buildAgentTrace({ patientName, symptoms, likelyConditions, urgency, assignment, confidence, escalationRequired }) {
  const topCondition = likelyConditions[0]?.disease || "No dominant condition";
  const matched = likelyConditions[0]?.matchedSymptoms || [];
  const plannerSignals = symptoms.length
    ? `Received ${symptoms.length} normalized symptoms: ${symptoms.join(", ")}.`
    : "No symptoms provided.";

  return {
    version: "1.0",
    generatedAt: new Date().toISOString(),
    patientName,
    steps: [
      {
        stage: "Planner",
        decision: "Created clinical prioritization task from intake payload.",
        evidence: plannerSignals,
      },
      {
        stage: "Extractor",
        decision: `Mapped symptoms to disease graph and found ${likelyConditions.length} candidate conditions.`,
        evidence: matched.length
          ? `Top overlap: ${matched.join(", ")}`
          : "No strong overlap signals from known disease patterns.",
      },
      {
        stage: "Reasoner",
        decision: `Top condition: ${topCondition}; urgency scored ${urgency.score}/5 (${urgency.label}).`,
        evidence: `Model confidence estimated at ${confidence}%.`,
      },
      {
        stage: "Allocator",
        decision: `Assigned ${assignment.doctor} (${assignment.specialty}) based on top specialty fit.`,
        evidence: `Specialty route resolved from ranked condition: ${assignment.specialty}.`,
      },
      {
        stage: "Guardrail",
        decision: escalationRequired ? "Escalation required." : "Escalation not required.",
        evidence: escalationRequired
          ? "Trigger criteria met (high urgency, low confidence, red-flag match, or broad uncertainty)."
          : "No safety trigger threshold reached.",
      },
    ],
  };
}

// ML-powered symptom extraction using Biomedical NER
async function extractSymptomsWithML(text, allowedSymptoms) {
  if (!hf || !text || !text.trim()) {
    return null; // Return null to indicate ML is unavailable
  }

  try {
    // Use d4data/biomedical-ner-all for medical entity extraction
    const result = await hf.tokenClassification({
      model: "d4data/biomedical-ner-all",
      inputs: text
    });

    // Extract medical entities and map them to our symptom database
    const extractedEntities = new Set();
    
    for (const entity of result) {
      const entityText = entity.word.replace(/##/g, '').toLowerCase().trim();
      
      // Check if the entity matches any allowed symptom
      for (const symptom of allowedSymptoms) {
        if (entityText.includes(symptom.toLowerCase()) || 
            symptom.toLowerCase().includes(entityText)) {
          extractedEntities.add(symptom);
        }
      }
      
      // Also check symptom lexicon for synonyms
      for (const [phrase, canonical] of Object.entries(symptomLexicon)) {
        if (entityText.includes(phrase.toLowerCase()) || 
            phrase.toLowerCase().includes(entityText)) {
          if (allowedSymptoms.has(canonical)) {
            extractedEntities.add(canonical);
          }
        }
      }
    }

    return Array.from(extractedEntities);
  } catch (error) {
    console.error("ML extraction failed:", error.message);
    console.error("Full error:", error);
    return null; // Fall back to rule-based
  }
}

function extractSymptomsFromText(text, allowedSymptoms) {
  const normalized = String(text || "").toLowerCase();
  if (!normalized.trim()) return [];

  const found = new Set();
  for (const [phrase, canonical] of Object.entries(symptomLexicon)) {
    if (normalized.includes(phrase.toLowerCase())) {
      found.add(canonical);
    }
  }

  return [...found].filter((symptom) => allowedSymptoms.has(symptom));
}

function getResourceAwareQueue(rows) {
  const doctorLoad = rows.reduce((acc, row) => {
    const key = row.assigned_doctor || "Unassigned";
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});

  const enriched = rows.map((row) => {
    const waitMinutes = Math.max(0, Math.round((Date.now() - new Date(row.created_at).getTime()) / 60000));
    const load = doctorLoad[row.assigned_doctor] || 0;
    const priorityIndex = row.urgency_score * 100 + waitMinutes * 0.6 - load * 4;

    return {
      ...row,
      waitMinutes,
      doctorLoad: load,
      priorityIndex,
    };
  });

  enriched.sort((a, b) => b.priorityIndex - a.priorityIndex || b.urgency_score - a.urgency_score || a.id - b.id);
  return enriched;
}

async function buildDispenseRecommendation(db, clinicName, topCondition) {
  const topDisease = topCondition?.disease;
  if (!topDisease) {
    return { status: "none", disease: null, medicine: null };
  }

  const medicineName = DISEASE_MEDICINE_MAP[topDisease];
  if (!medicineName) {
    return {
      status: "unavailable",
      disease: topDisease,
      medicine: null,
      suggestedQuantity: 0,
      availableStock: 0,
      canDispense: false,
      lowStock: false,
    };
  }

  const stock = await db.get(
    `SELECT cs.quantity, m.standard_dose
     FROM medicines m
     LEFT JOIN clinic_stock cs ON cs.medicine_id = m.id AND cs.clinic_name = ?
     WHERE m.name = ?`,
    [clinicName, medicineName]
  );

  const availableStock = stock?.quantity ?? 0;
  const suggestedQuantity = stock?.standard_dose ?? 0;
  const canDispense = suggestedQuantity > 0 && availableStock >= suggestedQuantity;
  const lowStock = availableStock < LOW_STOCK_THRESHOLD;

  return {
    status: canDispense ? "pending" : "unavailable",
    disease: topDisease,
    medicine: medicineName,
    suggestedQuantity,
    availableStock,
    canDispense,
    lowStock,
  };
}

async function dispenseMedicine(db, { clinicName, triageLogId, quantity }) {
  const existing = await db.get("SELECT id FROM prescriptions WHERE triage_log_id = ?", [triageLogId]);
  if (existing) {
    return { error: "ALREADY_DISPENSED", message: "Medicine already dispensed for this patient." };
  }

  const log = await db.get("SELECT likely_conditions FROM triage_logs WHERE id = ?", [triageLogId]);
  if (!log) {
    return { error: "NOT_FOUND", message: "Patient record not found." };
  }

  const likelyConditions = JSON.parse(log.likely_conditions);
  const topDisease = likelyConditions[0]?.disease;
  const medicineName = topDisease ? DISEASE_MEDICINE_MAP[topDisease] : null;

  if (!medicineName) {
    return { error: "NO_MEDICINE", message: "No medicine mapped for this diagnosis." };
  }

  const stock = await db.get(
    `SELECT cs.id AS stockId, cs.quantity, m.id AS medicineId, m.standard_dose
     FROM medicines m
     LEFT JOIN clinic_stock cs ON cs.medicine_id = m.id AND cs.clinic_name = ?
     WHERE m.name = ?`,
    [clinicName, medicineName]
  );

  if (!stock?.stockId) {
    return { error: "NO_STOCK", message: `${medicineName} is not in clinic inventory.` };
  }

  const dispenseQty = quantity != null ? Number(quantity) : stock.standard_dose;
  if (!Number.isFinite(dispenseQty) || dispenseQty <= 0) {
    return { error: "INVALID_QUANTITY", message: "Quantity must be greater than zero." };
  }

  if (stock.quantity < dispenseQty) {
    return {
      error: "INSUFFICIENT_STOCK",
      message: `Only ${stock.quantity} units of ${medicineName} available.`,
    };
  }

  const remainingStock = stock.quantity - dispenseQty;

  await db.exec("BEGIN TRANSACTION");
  try {
    await db.run("UPDATE clinic_stock SET quantity = ? WHERE id = ?", [remainingStock, stock.stockId]);
    await db.run(
      "INSERT INTO prescriptions (triage_log_id, medicine_id, quantity_dispensed) VALUES (?, ?, ?)",
      [triageLogId, stock.medicineId, dispenseQty]
    );
    await db.exec("COMMIT");
  } catch (error) {
    await db.exec("ROLLBACK");
    throw error;
  }

  return {
    prescription: {
      medicine: medicineName,
      dispensed: dispenseQty,
      remainingStock,
      status: "dispensed",
    },
  };
}

function resolveClinicName(req) {
  return req.session?.user?.clinic || DEFAULT_CLINIC_NAME;
}

const OUTBREAK_THRESHOLD = 10;

function categorizeInventoryStatus(quantity) {
  if (quantity < 20) return "critical";
  if (quantity < 50) return "warning";
  return "healthy";
}

async function buildDhoMetrics(db) {
  const [clinicRows, inventoryRows, recentTriageRow, outbreakLogRows] = await Promise.all([
    db.all("SELECT id, name, lat, lng FROM clinics ORDER BY name ASC"),
    db.all(
      `SELECT c.id AS clinicId, m.name AS medicine, COALESCE(cs.quantity, 0) AS quantity
       FROM clinics c
       CROSS JOIN medicines m
       LEFT JOIN clinic_stock cs ON cs.clinic_name = c.name AND cs.medicine_id = m.id
       ORDER BY c.id ASC, m.name ASC`
    ),
    db.get(
      `SELECT COUNT(*) AS count
       FROM triage_logs
       WHERE datetime(created_at) >= datetime('now', '-24 hours')`
    ),
    db.all(
      `SELECT likely_conditions
       FROM triage_logs
       WHERE datetime(created_at) >= datetime('now', '-48 hours')`
    ),
  ]);

  const inventoryByClinicId = new Map();
  for (const row of inventoryRows) {
    if (!inventoryByClinicId.has(row.clinicId)) {
      inventoryByClinicId.set(row.clinicId, []);
    }

    inventoryByClinicId.get(row.clinicId).push({
      medicine: row.medicine,
      quantity: row.quantity,
      status: categorizeInventoryStatus(row.quantity),
    });
  }

  const clinics = clinicRows.map((clinic) => ({
    id: clinic.id,
    name: clinic.name,
    lat: clinic.lat,
    lng: clinic.lng,
    inventory: inventoryByClinicId.get(clinic.id) || [],
  }));

  const diseaseCounts = new Map();
  for (const row of outbreakLogRows) {
    const likelyConditions = JSON.parse(row.likely_conditions);
    const topDisease = likelyConditions[0]?.disease;
    if (!topDisease) continue;
    diseaseCounts.set(topDisease, (diseaseCounts.get(topDisease) || 0) + 1);
  }

  const outbreakAlerts = [...diseaseCounts.entries()]
    .filter(([, count]) => count > OUTBREAK_THRESHOLD)
    .map(([disease, count]) => ({
      disease,
      count,
      message: "Suspected outbreak in sector",
    }))
    .sort((a, b) => b.count - a.count);

  return {
    clinics,
    recentTriageCount: recentTriageRow?.count || 0,
    outbreakAlerts,
  };
}

function rankConditions(diseaseRows, selectedSymptoms) {
  const grouped = new Map();

  for (const row of diseaseRows) {
    if (!grouped.has(row.disease)) {
      grouped.set(row.disease, {
        disease: row.disease,
        specialty: row.specialty,
        redFlag: row.red_flag === 1,
        symptoms: [],
      });
    }
    grouped.get(row.disease).symptoms.push(row.symptom);
  }

  return [...grouped.values()]
    .map((entry) => {
      const matchedSymptoms = entry.symptoms.filter((symptom) => selectedSymptoms.includes(symptom));
      const coverage = matchedSymptoms.length / Math.max(entry.symptoms.length, 1);
      const confidence = Math.round(coverage * 100);
      const score = matchedSymptoms.length + (entry.redFlag && matchedSymptoms.length > 1 ? 1 : 0);

      return {
        disease: entry.disease,
        specialty: entry.specialty,
        redFlag: entry.redFlag,
        matchedSymptoms,
        confidence,
        score,
      };
    })
    .filter((entry) => entry.matchedSymptoms.length > 0)
    .sort((a, b) => b.score - a.score || b.confidence - a.confidence)
    .slice(0, 3);
}

app.get("/api/symptoms", ...clinicianOrAdmin, async (req, res) => {
  const db = await initializeDatabase();
  const rows = await db.all("SELECT DISTINCT symptom FROM disease_symptoms ORDER BY symptom ASC");
  res.json(rows.map((row) => row.symptom));
});

app.post("/api/extract", ...clinicianOrAdmin, async (req, res) => {
  const db = await initializeDatabase();
  const text = String(req.body.text || "");
  const rows = await db.all("SELECT DISTINCT symptom FROM disease_symptoms");
  const allowedSymptoms = new Set(rows.map((row) => row.symptom));

  let extractedSymptoms = [];
  let method = "rule-based";
  
  // Try ML extraction first if HF API key is available
  if (hf) {
    const mlSymptoms = await extractSymptomsWithML(text, allowedSymptoms);
    if (mlSymptoms && mlSymptoms.length > 0) {
      extractedSymptoms = mlSymptoms;
      method = "ML (Biomedical NER)";
    }
  }
  
  // Fall back to rule-based if ML didn't work or found nothing
  if (extractedSymptoms.length === 0) {
    extractedSymptoms = extractSymptomsFromText(text, allowedSymptoms);
    method = "rule-based";
  }

  res.json({
    symptoms: extractedSymptoms,
    confidence: extractedSymptoms.length >= 3 ? 80 : extractedSymptoms.length >= 1 ? 55 : 20,
    message: extractedSymptoms.length 
      ? `Symptoms extracted using ${method} extraction.` 
      : "No symptoms recognized from text.",
    method: method, // Include method in response for transparency
  });
});

app.get("/api/diseases", async (req, res) => {
  const db = await initializeDatabase();
  const catalog = await getDiseaseCatalog(db);
  res.json(catalog);
});

app.get("/api/admin/diseases", ...adminOnly, async (req, res) => {
  const db = await initializeDatabase();
  const catalog = await getDiseaseCatalog(db);
  res.json(catalog);
});

app.post("/api/admin/diseases", ...adminOnly, async (req, res) => {
  const db = await initializeDatabase();

  const disease = String(req.body.disease || "").trim();
  const specialty = String(req.body.specialty || "").trim();
  const redFlag = req.body.redFlag ? 1 : 0;
  const symptoms = normalizeSymptoms(req.body.symptoms);

  if (!disease || !specialty || symptoms.length === 0) {
    return res.status(400).json({ message: "Disease, specialty, and at least one symptom are required." });
  }

  try {
    await db.exec("BEGIN TRANSACTION");
    const inserted = await db.run("INSERT INTO diseases (disease, specialty, red_flag) VALUES (?, ?, ?)", [
      disease,
      specialty,
      redFlag,
    ]);

    for (const symptom of symptoms) {
      await db.run("INSERT INTO disease_symptoms (disease_id, symptom) VALUES (?, ?)", [inserted.lastID, symptom]);
    }

    await db.exec("COMMIT");
    res.status(201).json({ message: "Disease added successfully." });
  } catch (error) {
    await db.exec("ROLLBACK");
    if (String(error.message || "").includes("UNIQUE constraint failed: diseases.disease")) {
      return res.status(409).json({ message: "Disease already exists." });
    }
    res.status(500).json({ message: "Failed to add disease." });
  }
});

app.put("/api/admin/diseases/:id", ...adminOnly, async (req, res) => {
  const db = await initializeDatabase();
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ message: "Invalid disease id." });
  }

  const disease = String(req.body.disease || "").trim();
  const specialty = String(req.body.specialty || "").trim();
  const redFlag = req.body.redFlag ? 1 : 0;
  const symptoms = normalizeSymptoms(req.body.symptoms);

  if (!disease || !specialty || symptoms.length === 0) {
    return res.status(400).json({ message: "Disease, specialty, and at least one symptom are required." });
  }

  try {
    await db.exec("BEGIN TRANSACTION");

    const existing = await db.get("SELECT id FROM diseases WHERE id = ?", [id]);
    if (!existing) {
      await db.exec("ROLLBACK");
      return res.status(404).json({ message: "Disease not found." });
    }

    await db.run("UPDATE diseases SET disease = ?, specialty = ?, red_flag = ? WHERE id = ?", [
      disease,
      specialty,
      redFlag,
      id,
    ]);

    await db.run("DELETE FROM disease_symptoms WHERE disease_id = ?", [id]);
    for (const symptom of symptoms) {
      await db.run("INSERT INTO disease_symptoms (disease_id, symptom) VALUES (?, ?)", [id, symptom]);
    }

    await db.exec("COMMIT");
    res.json({ message: "Disease updated successfully." });
  } catch (error) {
    await db.exec("ROLLBACK");
    if (String(error.message || "").includes("UNIQUE constraint failed: diseases.disease")) {
      return res.status(409).json({ message: "Another disease already has this name." });
    }
    res.status(500).json({ message: "Failed to update disease." });
  }
});

app.get("/api/admin/users", ...adminOnly, async (req, res) => {
  try {
    const db = await initializeDatabase();
    const users = await listUsers(db);
    res.json({ success: true, users });
  } catch (error) {
    console.error("GET /api/admin/users failed:", error);
    res.status(500).json({ success: false, message: "Failed to load users." });
  }
});

app.post("/api/admin/users", ...adminOnly, async (req, res) => {
  try {
    const validation = validateAdminUserInput(req.body, { isEdit: false });
    if (!validation.ok) {
      return res.status(400).json({ success: false, message: validation.message });
    }

    const db = await initializeDatabase();
    const existing = await findUserByEmail(db, validation.data.email);
    if (existing) {
      return res.status(409).json({
        success: false,
        message: "An account with this email already exists.",
      });
    }

    await adminCreateUser(db, validation.data);
    res.status(201).json({ success: true, message: "User created successfully." });
  } catch (error) {
    console.error("POST /api/admin/users failed:", error);
    res.status(500).json({ success: false, message: "Failed to create user." });
  }
});

app.put("/api/admin/users/:id", ...adminOnly, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, message: "Invalid user id." });
    }

    const validation = validateAdminUserInput(req.body, { isEdit: true });
    if (!validation.ok) {
      return res.status(400).json({ success: false, message: validation.message });
    }

    const db = await initializeDatabase();
    const target = await db.get("SELECT id, role FROM users WHERE id = ?", [id]);
    if (!target) {
      return res.status(404).json({ success: false, message: "User not found." });
    }

    const duplicate = await findUserByEmail(db, validation.data.email);
    if (duplicate && duplicate.id !== id) {
      return res.status(409).json({
        success: false,
        message: "Another account already uses this email.",
      });
    }

    if (target.role === "admin" && validation.data.role !== "admin") {
      const adminCount = await countAdmins(db);
      if (adminCount <= 1) {
        return res.status(409).json({
          success: false,
          message: "Cannot change the role of the last remaining admin.",
        });
      }
    }

    await adminUpdateUser(db, id, validation.data);
    res.json({ success: true, message: "User updated successfully." });
  } catch (error) {
    console.error("PUT /api/admin/users/:id failed:", error);
    res.status(500).json({ success: false, message: "Failed to update user." });
  }
});

app.delete("/api/admin/users/:id", ...adminOnly, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, message: "Invalid user id." });
    }

    if (req.session.user.id === id) {
      return res.status(409).json({
        success: false,
        message: "You cannot delete your own account.",
      });
    }

    const db = await initializeDatabase();
    const target = await db.get("SELECT id, role FROM users WHERE id = ?", [id]);
    if (!target) {
      return res.status(404).json({ success: false, message: "User not found." });
    }

    if (target.role === "admin") {
      const adminCount = await countAdmins(db);
      if (adminCount <= 1) {
        return res.status(409).json({
          success: false,
          message: "Cannot delete the last remaining admin.",
        });
      }
    }

    await deleteUser(db, id);
    res.json({ success: true, message: "User deleted successfully." });
  } catch (error) {
    console.error("DELETE /api/admin/users/:id failed:", error);
    res.status(500).json({ success: false, message: "Failed to delete user." });
  }
});

// ===== Admin: Clinics (DHO map facilities) =====
function parseClinicInput(body) {
  const name = String(body?.name || "").trim();
  const district = String(body?.district || "").trim();
  const type = String(body?.type || "").trim();
  const lat = Number(body?.lat);
  const lng = Number(body?.lng);

  if (!name) return { ok: false, message: "Clinic name is required." };
  if (!district) return { ok: false, message: "District is required." };
  if (!type) return { ok: false, message: "Facility type is required." };
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    return { ok: false, message: "Latitude must be a number between -90 and 90." };
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    return { ok: false, message: "Longitude must be a number between -180 and 180." };
  }

  return { ok: true, data: { name, district, type, lat, lng } };
}

app.get("/api/admin/clinics", ...adminOnly, async (req, res) => {
  try {
    const db = await initializeDatabase();
    const clinics = await db.all(
      "SELECT id, name, district, lat, lng, type FROM clinics ORDER BY name ASC"
    );
    res.json({ success: true, clinics });
  } catch (error) {
    console.error("GET /api/admin/clinics failed:", error);
    res.status(500).json({ success: false, message: "Failed to load clinics." });
  }
});

app.post("/api/admin/clinics", ...adminOnly, async (req, res) => {
  try {
    const validation = parseClinicInput(req.body);
    if (!validation.ok) {
      return res.status(400).json({ success: false, message: validation.message });
    }

    const db = await initializeDatabase();
    const { name, district, type, lat, lng } = validation.data;
    const duplicate = await db.get("SELECT id FROM clinics WHERE name = ?", [name]);
    if (duplicate) {
      return res.status(409).json({ success: false, message: "A clinic with this name already exists." });
    }

    await db.run(
      "INSERT INTO clinics (name, district, lat, lng, type) VALUES (?, ?, ?, ?, ?)",
      [name, district, lat, lng, type]
    );
    res.status(201).json({ success: true, message: "Clinic added successfully." });
  } catch (error) {
    console.error("POST /api/admin/clinics failed:", error);
    res.status(500).json({ success: false, message: "Failed to add clinic." });
  }
});

app.put("/api/admin/clinics/:id", ...adminOnly, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, message: "Invalid clinic id." });
    }

    const validation = parseClinicInput(req.body);
    if (!validation.ok) {
      return res.status(400).json({ success: false, message: validation.message });
    }

    const db = await initializeDatabase();
    const existing = await db.get("SELECT id, name FROM clinics WHERE id = ?", [id]);
    if (!existing) {
      return res.status(404).json({ success: false, message: "Clinic not found." });
    }

    const { name, district, type, lat, lng } = validation.data;
    const duplicate = await db.get("SELECT id FROM clinics WHERE name = ? AND id != ?", [name, id]);
    if (duplicate) {
      return res.status(409).json({ success: false, message: "Another clinic already uses this name." });
    }

    await db.run(
      "UPDATE clinics SET name = ?, district = ?, lat = ?, lng = ?, type = ? WHERE id = ?",
      [name, district, lat, lng, type, id]
    );

    // clinic_stock is keyed by clinic name; keep it in sync when the name changes.
    if (existing.name !== name) {
      await db.run("UPDATE clinic_stock SET clinic_name = ? WHERE clinic_name = ?", [name, existing.name]);
    }

    res.json({ success: true, message: "Clinic updated successfully." });
  } catch (error) {
    console.error("PUT /api/admin/clinics/:id failed:", error);
    res.status(500).json({ success: false, message: "Failed to update clinic." });
  }
});

app.delete("/api/admin/clinics/:id", ...adminOnly, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, message: "Invalid clinic id." });
    }

    const db = await initializeDatabase();
    const existing = await db.get("SELECT id, name FROM clinics WHERE id = ?", [id]);
    if (!existing) {
      return res.status(404).json({ success: false, message: "Clinic not found." });
    }

    await db.run("DELETE FROM clinic_stock WHERE clinic_name = ?", [existing.name]);
    await db.run("DELETE FROM clinics WHERE id = ?", [id]);
    res.json({ success: true, message: "Clinic deleted successfully." });
  } catch (error) {
    console.error("DELETE /api/admin/clinics/:id failed:", error);
    res.status(500).json({ success: false, message: "Failed to delete clinic." });
  }
});

// ===== Admin: Medicines & clinic stock (DHO inventory) =====
function parseMedicineInput(body) {
  const name = String(body?.name || "").trim();
  const category = String(body?.category || "").trim();
  const dose = Number(body?.standardDose);

  if (!name) return { ok: false, message: "Medicine name is required." };
  if (!Number.isFinite(dose) || dose <= 0) {
    return { ok: false, message: "Standard dose must be a positive number." };
  }

  return { ok: true, data: { name, category: category || null, standardDose: Math.round(dose) } };
}

app.get("/api/admin/medicines", ...adminOnly, async (req, res) => {
  try {
    const db = await initializeDatabase();
    const medicines = await db.all(
      "SELECT id, name, category, standard_dose AS standardDose FROM medicines ORDER BY name ASC"
    );
    res.json({ success: true, medicines });
  } catch (error) {
    console.error("GET /api/admin/medicines failed:", error);
    res.status(500).json({ success: false, message: "Failed to load medicines." });
  }
});

app.post("/api/admin/medicines", ...adminOnly, async (req, res) => {
  try {
    const validation = parseMedicineInput(req.body);
    if (!validation.ok) {
      return res.status(400).json({ success: false, message: validation.message });
    }

    const db = await initializeDatabase();
    const { name, category, standardDose } = validation.data;
    try {
      await db.run(
        "INSERT INTO medicines (name, category, standard_dose) VALUES (?, ?, ?)",
        [name, category, standardDose]
      );
    } catch (insertError) {
      if (String(insertError.message || "").includes("UNIQUE")) {
        return res.status(409).json({ success: false, message: "A medicine with this name already exists." });
      }
      throw insertError;
    }
    res.status(201).json({ success: true, message: "Medicine added successfully." });
  } catch (error) {
    console.error("POST /api/admin/medicines failed:", error);
    res.status(500).json({ success: false, message: "Failed to add medicine." });
  }
});

app.delete("/api/admin/medicines/:id", ...adminOnly, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, message: "Invalid medicine id." });
    }

    const db = await initializeDatabase();
    const existing = await db.get("SELECT id FROM medicines WHERE id = ?", [id]);
    if (!existing) {
      return res.status(404).json({ success: false, message: "Medicine not found." });
    }

    const usage = await db.get("SELECT COUNT(*) AS count FROM prescriptions WHERE medicine_id = ?", [id]);
    if (usage.count > 0) {
      return res.status(409).json({
        success: false,
        message: "Cannot delete a medicine that already has dispensing records.",
      });
    }

    await db.run("DELETE FROM clinic_stock WHERE medicine_id = ?", [id]);
    await db.run("DELETE FROM medicines WHERE id = ?", [id]);
    res.json({ success: true, message: "Medicine deleted successfully." });
  } catch (error) {
    console.error("DELETE /api/admin/medicines/:id failed:", error);
    res.status(500).json({ success: false, message: "Failed to delete medicine." });
  }
});

app.get("/api/admin/stock", ...adminOnly, async (req, res) => {
  try {
    const clinic = String(req.query.clinic || "").trim();
    if (!clinic) {
      return res.status(400).json({ success: false, message: "Clinic is required." });
    }

    const db = await initializeDatabase();
    const items = await db.all(
      `SELECT m.id AS medicineId, m.name AS medicine, m.category,
              COALESCE(cs.quantity, 0) AS quantity
       FROM medicines m
       LEFT JOIN clinic_stock cs ON cs.medicine_id = m.id AND cs.clinic_name = ?
       ORDER BY m.name ASC`,
      [clinic]
    );
    res.json({ success: true, clinic, items });
  } catch (error) {
    console.error("GET /api/admin/stock failed:", error);
    res.status(500).json({ success: false, message: "Failed to load stock." });
  }
});

app.put("/api/admin/stock", ...adminOnly, async (req, res) => {
  try {
    const clinic = String(req.body?.clinic || "").trim();
    const items = Array.isArray(req.body?.items) ? req.body.items : [];

    if (!clinic) {
      return res.status(400).json({ success: false, message: "Clinic is required." });
    }
    if (items.length === 0) {
      return res.status(400).json({ success: false, message: "No stock items provided." });
    }

    const db = await initializeDatabase();
    await db.exec("BEGIN TRANSACTION");
    try {
      for (const item of items) {
        const medicineId = Number(item.medicineId);
        const quantity = Number(item.quantity);
        if (!Number.isInteger(medicineId) || medicineId <= 0) continue;
        if (!Number.isFinite(quantity) || quantity < 0) continue;

        const existing = await db.get(
          "SELECT id FROM clinic_stock WHERE clinic_name = ? AND medicine_id = ?",
          [clinic, medicineId]
        );

        if (existing) {
          await db.run("UPDATE clinic_stock SET quantity = ? WHERE id = ?", [Math.round(quantity), existing.id]);
        } else {
          await db.run(
            "INSERT INTO clinic_stock (medicine_id, clinic_name, quantity) VALUES (?, ?, ?)",
            [medicineId, clinic, Math.round(quantity)]
          );
        }
      }
      await db.exec("COMMIT");
    } catch (txError) {
      await db.exec("ROLLBACK");
      throw txError;
    }

    res.json({ success: true, message: "Stock levels updated." });
  } catch (error) {
    console.error("PUT /api/admin/stock failed:", error);
    res.status(500).json({ success: false, message: "Failed to update stock." });
  }
});

app.post("/api/triage", ...clinicianOrAdmin, async (req, res) => {
  try {
    const db = await initializeDatabase();
    const patientName = String(req.body.patientName || "Unknown Patient").trim() || "Unknown Patient";
    const symptoms = Array.isArray(req.body.symptoms)
      ? req.body.symptoms.map((item) => String(item).trim()).filter(Boolean)
      : [];

    if (symptoms.length === 0) {
      return res.status(400).json({ success: false, message: "At least one symptom is required." });
    }

    const rawProfile =
      req.body.patientProfile && typeof req.body.patientProfile === "object"
        ? req.body.patientProfile
        : null;
    const patientProfile = rawProfile
      ? {
          firstName: String(rawProfile.firstName || "").trim(),
          surname: String(rawProfile.surname || "").trim(),
          dateOfBirth: String(rawProfile.dateOfBirth || "").trim(),
          phone: String(rawProfile.phone || "").trim(),
          address: String(rawProfile.address || "").trim(),
          emergencyContact: String(rawProfile.emergencyContact || "").trim(),
          emergencyPhone: String(rawProfile.emergencyPhone || "").trim(),
          emergencyRelationship: String(rawProfile.emergencyRelationship || "").trim(),
        }
      : null;

    const diseaseRows = await db.all(
      `SELECT d.disease, d.specialty, d.red_flag, ds.symptom
       FROM diseases d
       JOIN disease_symptoms ds ON ds.disease_id = d.id`
    );

    const likelyConditions = rankConditions(diseaseRows, symptoms);
    const urgency = computeUrgency(likelyConditions, symptoms);
    const confidence = getConfidence(likelyConditions, symptoms.length);

    const topSpecialty = likelyConditions[0]?.specialty || "Internal Medicine";
    const assignedDoctor = doctorBySpecialty[topSpecialty] || "Dr. Li";
    const assignment = {
      doctor: assignedDoctor,
      specialty: topSpecialty,
    };
    const escalationRequired = shouldEscalate(urgency, confidence, symptoms, likelyConditions);
    const explanation = buildExplanation({
      symptoms,
      likelyConditions,
      urgency,
      assignment,
      confidence,
      escalationRequired,
    });
    const agentTrace = buildAgentTrace({
      patientName,
      symptoms,
      likelyConditions,
      urgency,
      assignment,
      confidence,
      escalationRequired,
    });

    const insertedLog = await db.run(
      `INSERT INTO triage_logs (
        patient_name,
        selected_symptoms,
        urgency_label,
        urgency_score,
        assigned_doctor,
        assigned_specialty,
        likely_conditions,
        patient_profile
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        patientName,
        JSON.stringify(symptoms),
        urgency.label,
        urgency.score,
        assignedDoctor,
        topSpecialty,
        JSON.stringify(likelyConditions),
        patientProfile ? JSON.stringify(patientProfile) : null,
      ]
    );

    await db.run(
      `INSERT INTO ai_decisions (log_id, confidence, escalation_required, trace_payload)
       VALUES (?, ?, ?, ?)`,
      [insertedLog.lastID, confidence, escalationRequired ? 1 : 0, JSON.stringify(agentTrace)]
    );

    let dispenseRecommendation = { status: "none" };
    try {
      const clinicName = resolveClinicName(req);
      dispenseRecommendation = await buildDispenseRecommendation(
        db,
        clinicName,
        likelyConditions[0]
      );
    } catch (inventoryError) {
      console.error("Dispense recommendation error (triage will still complete):", inventoryError);
    }

    res.json({
      success: true,
      logId: insertedLog.lastID,
      patientName,
      symptoms,
      urgency,
      assignment,
      likelyConditions,
      confidence,
      escalationRequired,
      explanation,
      agentTrace,
      dispenseRecommendation,
      disclaimer: "Urgency Evaluation support only. Not a confirmed medical diagnosis.",
    });
  } catch (error) {
    console.error("POST /api/triage failed:", error);
    res.status(500).json({
      success: false,
      message: "Prioritization failed on the server. Please try again.",
    });
  }
});

app.get("/api/clinic/inventory", ...clinicianOrAdmin, async (req, res) => {
  try {
    const db = await initializeDatabase();
    const clinicName = resolveClinicName(req);
    const rows = await db.all(
      `SELECT m.name, m.category, m.standard_dose, COALESCE(cs.quantity, 0) AS quantity
       FROM medicines m
       LEFT JOIN clinic_stock cs ON cs.medicine_id = m.id AND cs.clinic_name = ?
       ORDER BY m.name ASC`,
      [clinicName]
    );

    res.json({
      clinic: clinicName,
      medicines: rows.map((row) => ({
        name: row.name,
        category: row.category,
        quantity: row.quantity,
        standardDose: row.standard_dose,
        status: categorizeInventoryStatus(row.quantity),
      })),
    });
  } catch (error) {
    console.error("GET /api/clinic/inventory failed:", error);
    res.status(500).json({ success: false, message: "Failed to load clinic inventory." });
  }
});

app.post("/api/prescriptions/dispense", ...clinicianOrAdmin, async (req, res) => {
  try {
    const triageLogId = Number(req.body.triageLogId);
    const quantity = req.body.quantity != null ? Number(req.body.quantity) : undefined;

    if (!Number.isInteger(triageLogId) || triageLogId <= 0) {
      return res.status(400).json({ success: false, message: "Invalid triage log id." });
    }

    const db = await initializeDatabase();
    const clinicName = resolveClinicName(req);
    const result = await dispenseMedicine(db, { clinicName, triageLogId, quantity });

    if (result.error) {
      const statusCode =
        result.error === "NOT_FOUND"
          ? 404
          : result.error === "ALREADY_DISPENSED" || result.error === "INSUFFICIENT_STOCK"
            ? 409
            : 400;
      return res.status(statusCode).json({ success: false, message: result.message });
    }

    const log = await db.get("SELECT likely_conditions FROM triage_logs WHERE id = ?", [triageLogId]);
    const likelyConditions = JSON.parse(log.likely_conditions);
    const dispenseRecommendation = await buildDispenseRecommendation(db, clinicName, likelyConditions[0]);

    res.json({
      success: true,
      ...result,
      dispenseRecommendation,
    });
  } catch (error) {
    console.error("POST /api/prescriptions/dispense failed:", error);
    res.status(500).json({ success: false, message: "Failed to dispense medicine." });
  }
});

app.get("/api/trace/:logId", ...clinicianDhoOrAdmin, async (req, res) => {
  const db = await initializeDatabase();
  const logId = Number(req.params.logId);

  if (!Number.isInteger(logId) || logId <= 0) {
    return res.status(400).json({ message: "Invalid log id." });
  }

  const row = await db.get(
    `SELECT log_id, confidence, escalation_required, trace_payload, created_at
     FROM ai_decisions
     WHERE log_id = ?`,
    [logId]
  );

  if (!row) {
    return res.status(404).json({ message: "Trace not found for this case." });
  }

  const tracePayload = JSON.parse(row.trace_payload);

  res.json({
    logId: row.log_id,
    confidence: row.confidence,
    escalationRequired: row.escalation_required === 1,
    steps: tracePayload.steps.map(step => ({
      agent: step.stage,
      action: step.decision,
      output: step.evidence,
    })),
    createdAt: row.created_at,
  });
});

app.get("/api/logs", ...clinicianDhoOrAdmin, async (req, res) => {
  const db = await initializeDatabase();
  const clinicName = resolveClinicName(req);
  const rows = await db.all(
    `SELECT tl.id, tl.patient_name, tl.selected_symptoms, tl.urgency_label, tl.urgency_score,
            tl.assigned_doctor, tl.assigned_specialty, tl.likely_conditions, tl.patient_profile, tl.created_at,
            p.id AS prescription_id, p.quantity_dispensed, p.dispensed_at,
            m.name AS prescribed_medicine
     FROM triage_logs tl
     LEFT JOIN prescriptions p ON p.triage_log_id = tl.id
     LEFT JOIN medicines m ON m.id = p.medicine_id
     ORDER BY tl.id DESC
     LIMIT 50`
  );

  const parsed = await Promise.all(
    rows.map(async (row) => {
      const likelyConditions = JSON.parse(row.likely_conditions);
      const symptoms = JSON.parse(row.selected_symptoms);
      const topCondition = likelyConditions[0];

      let priority = "low";
      if (row.urgency_score >= 4) priority = "high";
      else if (row.urgency_score === 3) priority = "medium";

      const suggestedMedicine = topCondition?.disease
        ? DISEASE_MEDICINE_MAP[topCondition.disease] || null
        : null;

      let dispenseStatus = "none";
      let dispenseRecommendation = { status: "none" };
      let prescription = null;

      if (row.prescription_id) {
        dispenseStatus = "dispensed";
        prescription = {
          medicine: row.prescribed_medicine,
          quantityDispensed: row.quantity_dispensed,
          dispensedAt: row.dispensed_at,
          status: "dispensed",
        };
        dispenseRecommendation = {
          status: "dispensed",
          disease: topCondition?.disease || null,
          medicine: row.prescribed_medicine,
        };
      } else {
        dispenseRecommendation = await buildDispenseRecommendation(db, clinicName, topCondition);
        if (dispenseRecommendation.status === "pending") {
          dispenseStatus = "pending";
        } else if (topCondition?.disease) {
          dispenseStatus = "unavailable";
        }
      }

      return {
        id: row.id,
        patientName: row.patient_name,
        patientProfile: row.patient_profile ? JSON.parse(row.patient_profile) : null,
        symptoms: symptoms.join(", "),
        priority,
        urgencyLabel: row.urgency_label,
        urgencyScore: row.urgency_score,
        doctor: row.assigned_doctor,
        specialty: row.assigned_specialty,
        diagnosis: likelyConditions.map((c) => `${c.disease} (${c.confidence}%)`).join("; "),
        topCondition: topCondition?.disease || null,
        suggestedMedicine,
        dispenseStatus,
        dispenseRecommendation,
        prescription,
        alert: `Please ${row.urgency_label === "Urgent" ? "IMMEDIATELY" : ""} proceed to ${row.assigned_specialty}`,
        explanation: `Based on symptoms analysis, urgency is ${row.urgency_label}.`,
        timestamp: row.created_at,
      };
    })
  );

  res.json(parsed);
});

app.get("/api/queue", async (req, res) => {
  const db = await initializeDatabase();
  const rows = await db.all(
    `SELECT id, patient_name, selected_symptoms, urgency_label, urgency_score,
            assigned_doctor, assigned_specialty, likely_conditions, created_at
     FROM triage_logs
     ORDER BY datetime(created_at) ASC, id ASC
     LIMIT 60`
  );

  const rankedRows = getResourceAwareQueue(rows);

  const queue = rankedRows.map((row, index) => ({
    queuePosition: index + 1,
    id: row.id,
    patientName: row.patient_name,
    selectedSymptoms: JSON.parse(row.selected_symptoms),
    urgencyLabel: row.urgency_label,
    urgencyScore: row.urgency_score,
    assignedDoctor: row.assigned_doctor,
    assignedSpecialty: row.assigned_specialty,
    likelyConditions: JSON.parse(row.likely_conditions),
    createdAt: row.created_at,
    waitMinutes: row.waitMinutes,
    doctorLoad: row.doctorLoad,
    priorityIndex: Math.round(row.priorityIndex),
  }));

  res.json(queue);
});

app.post("/api/simulate", async (req, res) => {
  const db = await initializeDatabase();
  const scenario = String(req.body.surge || "infectious");
  const count = Math.max(3, Math.min(15, Number(req.body.count || 5)));

  const scenarioSymptoms = {
    critical: ["Chest Pain", "Shortness of Breath", "Dizziness"],
    infectious: ["Fever", "Cough", "Fatigue"],
    dehydration: ["Watery Diarrhea", "Nausea/Vomiting", "Dehydration"],
  };

  const symptoms = scenarioSymptoms[scenario] || scenarioSymptoms.infectious;
  const diseaseRows = await db.all(
    `SELECT d.disease, d.specialty, d.red_flag, ds.symptom
     FROM diseases d
     JOIN disease_symptoms ds ON ds.disease_id = d.id`
  );
  const likelyConditions = rankConditions(diseaseRows, symptoms);
  const urgency = computeUrgency(likelyConditions, symptoms);
  const confidence = getConfidence(likelyConditions, symptoms.length);
  const topSpecialty = likelyConditions[0]?.specialty || "Internal Medicine";
  const assignedDoctor = doctorBySpecialty[topSpecialty] || "Dr. Li";
  const escalationRequired = shouldEscalate(urgency, confidence, symptoms, likelyConditions);

  const agentTrace = buildAgentTrace({
    patientName: 'Simulated Patient',
    symptoms,
    likelyConditions,
    urgency,
    assignment: { doctor: assignedDoctor, specialty: topSpecialty },
    confidence,
    escalationRequired,
  });

  // Insert simulated patients
  for (let i = 0; i < count; i += 1) {
    const insertedLog = await db.run(
      `INSERT INTO triage_logs (
        patient_name,
        selected_symptoms,
        urgency_label,
        urgency_score,
        assigned_doctor,
        assigned_specialty,
        likely_conditions
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        `SimPatient-${scenario}-${Date.now()}-${i}`,
        JSON.stringify(symptoms),
        urgency.label,
        urgency.score,
        assignedDoctor,
        topSpecialty,
        JSON.stringify(likelyConditions),
      ]
    );

    await db.run(
      `INSERT INTO ai_decisions (log_id, confidence, escalation_required, trace_payload)
       VALUES (?, ?, ?, ?)`,
      [insertedLog.lastID, confidence, escalationRequired ? 1 : 0, JSON.stringify(agentTrace)]
    );
  }

  res.json({
    success: true,
    scenario,
    count: count,
    message: `Successfully simulated ${count} ${scenario} cases`
  });
});

app.get("/api/dho/metrics", ...dhoOrAdmin, async (req, res) => {
  try {
    const db = await initializeDatabase();
    const metrics = await buildDhoMetrics(db);
    res.json(metrics);
  } catch (error) {
    console.error("Failed to build DHO metrics:", error);
    res.status(500).json({ message: "Failed to load DHO metrics." });
  }
});

app.post("/api/ai/interview", ...clinicianOrAdmin, async (req, res) => {
  try {
    if (!groq) {
      return res.status(500).json({
        success: false,
        message: "AI is temporarily offline. Please use the manual symptom checkboxes below.",
      });
    }

    const conversationHistory = Array.isArray(req.body.conversationHistory)
      ? req.body.conversationHistory
      : [];

    if (conversationHistory.length === 0) {
      return res.status(400).json({ success: false, message: "conversationHistory is required." });
    }

    const lastEntry = conversationHistory[conversationHistory.length - 1];
    if (lastEntry.role !== "user") {
      return res.status(400).json({ success: false, message: "Last message must be from the user." });
    }

    const interviewSystemInstruction =
      "You are a highly skilled rural medical assistant in Uganda. Your goal is to help a clinician diagnose a patient. You have access to the Uganda Clinical Guidelines. Ask concise, one-at-a-time follow-up questions to rule in or out Malaria, Typhoid, or Respiratory infections. Do not give the final diagnosis until you have asked at least 3 questions and are sure. Be empathetic, professional, and brief.";

    const messages = [
      { role: "system", content: interviewSystemInstruction },
      ...conversationHistory.map((entry) => ({
        role: entry.role === "model" || entry.role === "assistant" ? "assistant" : "user",
        content: String(entry.content || ""),
      })),
    ];

    const completion = await groq.chat.completions.create({
      model: "llama-3.3-70b-versatile",
      messages,
    });

    const response = completion.choices[0].message.content;

    res.json({ success: true, response });
  } catch (error) {
    console.error("Groq interview failed:", error);
    res.status(500).json({
      success: false,
      message: "AI is temporarily offline. Please use the manual symptom checkboxes below.",
    });
  }
});

// Delete queue endpoint
app.delete("/api/queue", async (req, res) => {
  try {
    const db = await initializeDatabase();
    await db.run("DELETE FROM prescriptions");
    await db.run("DELETE FROM ai_decisions");
    const result = await db.run("DELETE FROM triage_logs");

    res.json({
      message: "Queue reset successfully.",
      removedCount: result.changes || 0,
    });
  } catch (error) {
    console.error("DELETE /api/queue failed:", error);
    res.status(500).json({ message: "Failed to clear queue." });
  }
});

initializeDatabase()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Triage demo running at http://localhost:${PORT}`);
    });
  })
  .catch((error) => {
    console.error("Failed to initialize database:", error);
    process.exit(1);
  });
