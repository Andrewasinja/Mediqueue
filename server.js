require('dotenv').config();

const path = require("path");
const express = require("express");
const { initializeDatabase } = require("./db");
const { HfInference } = require("@huggingface/inference");

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || "admin";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "admin123";
const HF_API_KEY = process.env.HF_API_KEY || null;

// Initialize Hugging Face client if API key is available
const hf = HF_API_KEY ? new HfInference(HF_API_KEY) : null;
console.log("HF API Key loaded:", HF_API_KEY ? "Yes (length: " + HF_API_KEY.length + ")" : "No");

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
app.use(["/admin.html", "/admin.js", "/api/admin"], requireAdminAuth);
app.use(express.static(__dirname));

const doctorBySpecialty = {
  Cardiology: "Dr. Smith",
  Pulmonology: "Dr. Ahmed",
  Neurology: "Dr. Rao",
  "General Surgery": "Dr. Kim",
  "Internal Medicine": "Dr. Li",
};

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

app.get("/api/symptoms", async (req, res) => {
  const db = await initializeDatabase();
  const rows = await db.all("SELECT DISTINCT symptom FROM disease_symptoms ORDER BY symptom ASC");
  res.json(rows.map((row) => row.symptom));
});

app.post("/api/extract", async (req, res) => {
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

app.get("/api/admin/diseases", async (req, res) => {
  const db = await initializeDatabase();
  const catalog = await getDiseaseCatalog(db);
  res.json(catalog);
});

app.post("/api/admin/diseases", async (req, res) => {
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

app.put("/api/admin/diseases/:id", async (req, res) => {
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

app.post("/api/triage", async (req, res) => {
  const db = await initializeDatabase();
  const patientName = String(req.body.patientName || "Unknown Patient").trim() || "Unknown Patient";
  const symptoms = Array.isArray(req.body.symptoms)
    ? req.body.symptoms.map((item) => String(item).trim()).filter(Boolean)
    : [];

  if (symptoms.length === 0) {
    return res.status(400).json({ success: false, message: "At least one symptom is required." });
  }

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
      likely_conditions
    ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      patientName,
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
    disclaimer: "Urgency Evaluation support only. Not a confirmed medical diagnosis.",
  });
});

app.get("/api/trace/:logId", async (req, res) => {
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

app.get("/api/logs", async (req, res) => {
  const db = await initializeDatabase();
  const rows = await db.all(
    `SELECT id, patient_name, selected_symptoms, urgency_label, urgency_score,
            assigned_doctor, assigned_specialty, likely_conditions, created_at
     FROM triage_logs
     ORDER BY id DESC
     LIMIT 50`
  );

  const parsed = rows.map((row) => {
    const likelyConditions = JSON.parse(row.likely_conditions);
    const symptoms = JSON.parse(row.selected_symptoms);

    // Convert urgency_score to priority string
    let priority = 'low';
    if (row.urgency_score >= 4) priority = 'high';
    else if (row.urgency_score === 3) priority = 'medium';

    return {
      id: row.id,
      patientName: row.patient_name,
      symptoms: symptoms.join(", "),
      priority: priority,
      urgencyLabel: row.urgency_label,
      urgencyScore: row.urgency_score,
      doctor: row.assigned_doctor,
      specialty: row.assigned_specialty,
      diagnosis: likelyConditions.map(c => `${c.disease} (${c.confidence}%)`).join("; "),
      alert: `Please ${row.urgency_label === 'Urgent' ? 'IMMEDIATELY' : ''} proceed to ${row.assigned_specialty}`,
      explanation: `Based on symptoms analysis, urgency is ${row.urgency_label}.`,
      timestamp: row.created_at,
    };
  });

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

// Delete queue endpoint
app.delete("/api/queue", async (req, res) => {
  const db = await initializeDatabase();
  await db.run("DELETE FROM ai_decisions");
  const result = await db.run("DELETE FROM triage_logs");

  res.json({
    message: "Queue reset successfully.",
    removedCount: result.changes || 0,
  });
});

// Redirect root to home page
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "home.html"));
});

// Fallback route for any other unknown routes
app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "home.html"));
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
