# MediQueue — System Documentation

MediQueue is a **clinical urgency evaluation and patient allocation demo** built for judge presentations. It simulates an agentic AI triage workflow: patients enter symptoms, the system scores urgency, suggests likely conditions, assigns a specialist, and records an explainable agent trace — all backed by a SQLite knowledge base.

**Important disclaimer:** This is presentation/demo software, not a medical device. Outputs are for decision support only, not clinical diagnosis.

---

## 1. High-Level Overview

| Aspect | Detail |
|--------|--------|
| **Purpose** | Automate patient urgency scoring, specialty routing, and queue management |
| **Stack** | Node.js + Express backend, vanilla HTML/CSS/JS frontend, SQLite database |
| **ML** | Optional Hugging Face Biomedical NER for free-text symptom extraction |
| **Auth** | HTTP Basic Auth on admin routes only |
| **Deployment** | Single-process Node server serving static files + REST API |

### What the system does end-to-end

1. A patient (or operator) enters a name and symptoms on the **Intake** page.
2. Symptoms can be typed as free text (AI extraction) or selected from checkboxes.
3. **POST /api/triage** runs the full prioritization pipeline.
4. Results are persisted to SQLite and shown on the **Dashboard**.
5. Admins can manage the disease–symptom knowledge base via the **Admin** panel.

---

## 2. Architecture

```mermaid
flowchart TB
    subgraph Frontend["Browser (Static HTML/JS)"]
        HOME[home.html]
        INTAKE[intake.html + intake.js]
        DASH[dashboard.html + dashboard.js]
        ADMIN[admin.html + admin.js]
        CSS[styles.css]
    end

    subgraph Backend["Node.js / Express (server.js)"]
        API[REST API]
        TRIAGE[Triage Engine]
        ML[ML Extractor]
        TRACE[Agent Trace Builder]
        QUEUE[Queue Ranker]
        AUTH[Basic Auth Middleware]
    end

    subgraph External["External Services"]
        HF[Hugging Face API<br/>d4data/biomedical-ner-all]
    end

    subgraph Data["SQLite (triage.db)"]
        DB[(diseases<br/>disease_symptoms<br/>triage_logs<br/>ai_decisions)]
    end

    INTAKE -->|POST /api/triage| API
    INTAKE -->|POST /api/extract| API
    DASH -->|GET /api/logs| API
    DASH -->|GET /api/trace/:id| API
    ADMIN -->|CRUD /api/admin/*| AUTH
    AUTH --> API

    API --> TRIAGE
    API --> ML
    ML --> HF
    TRIAGE --> TRACE
    TRIAGE --> QUEUE
    API --> DB
    TRIAGE --> DB
```

### Design pattern

- **Monolithic Express app** — one `server.js` file holds all business logic, API routes, and scoring algorithms.
- **Database-as-knowledge-base** — diseases and symptoms live in SQLite; seed data syncs on every startup.
- **Multi-page SPA-like UX** — separate HTML pages with page-specific JS; navigation via links, state passed via `sessionStorage`.
- **Synthetic agent trace** — the five "agents" are narrative steps generated from computed results, not separate AI models.

---

## 3. Project Structure

```
Medi_Queue/
├── server.js          # Express server, all API routes, triage logic, ML integration
├── db.js              # SQLite init, schema, seed data sync
├── triage.db          # Auto-created SQLite database (runtime)
├── package.json       # Dependencies and npm scripts
├── .env               # Environment variables (not committed)
├── .env.example       # Environment template
│
├── home.html          # Landing page with live stats
├── intake.html        # Patient intake form
├── intake.js          # Intake page logic
├── dashboard.html     # Queue and results dashboard
├── dashboard.js       # Dashboard logic, modal, simulations
├── admin.html         # Knowledge base admin UI
├── admin.js           # Admin CRUD operations
├── styles.css         # Shared dark-theme design system
│
├── README.md          # Quick start guide
├── DOCUMENTATION.md   # This file
└── ML_INTEGRATION.md  # Hugging Face ML setup notes
```

There is **no** `index.html` or `app.js`. The root URL (`/`) redirects to `home.html`.

---

## 4. Technology Stack

| Layer | Technology | Version |
|-------|-----------|---------|
| Runtime | Node.js | ≥ 18 |
| Server | Express | ^4.21 |
| Database | SQLite via `sqlite` + `sqlite3` | ^5.1 |
| Config | dotenv | ^17.3 |
| ML | @huggingface/inference | ^4.13 |
| Frontend | Vanilla HTML/CSS/JS | — |

### npm scripts

| Script | Command | Purpose |
|--------|---------|---------|
| `start` | `node server.js` | Run the server |
| `build` / `postinstall` | `npm rebuild sqlite3` | Rebuild native SQLite bindings |

---

## 5. Database Schema

SQLite file: `triage.db` (created automatically on first run).

### Tables

```mermaid
erDiagram
    diseases ||--o{ disease_symptoms : has
    triage_logs ||--|| ai_decisions : has

    diseases {
        int id PK
        text disease UK
        text specialty
        int red_flag
    }

    disease_symptoms {
        int id PK
        int disease_id FK
        text symptom
    }

    triage_logs {
        int id PK
        text patient_name
        text selected_symptoms
        text urgency_label
        int urgency_score
        text assigned_doctor
        text assigned_specialty
        text likely_conditions
        datetime created_at
    }

    ai_decisions {
        int id PK
        int log_id FK UK
        int confidence
        int escalation_required
        text trace_payload
        datetime created_at
    }
```

### Field notes

| Table | JSON columns | Contents |
|-------|-------------|----------|
| `triage_logs.selected_symptoms` | JSON array | e.g. `["Chest Pain", "Fever"]` |
| `triage_logs.likely_conditions` | JSON array | Top 3 ranked condition objects |
| `ai_decisions.trace_payload` | JSON object | Full 5-step agent trace |

### Seed data (`db.js`)

On every startup, `syncSeedDiseases()` upserts **16 diseases** across 5 specialties:

| Specialty | Diseases |
|-----------|----------|
| **Cardiology** | Acute Coronary Syndrome, Cardiac Arrhythmia |
| **Pulmonology** | Pulmonary Embolism, Asthma Exacerbation, Community-Acquired Pneumonia, Tuberculosis (Pulmonary) |
| **Neurology** | Migraine, Possible Stroke |
| **General Surgery** | Acute Appendicitis |
| **Internal Medicine** | Gastroenteritis, Upper Respiratory Tract Infection, Malaria, Typhoid Fever, Cholera, Acute Infectious Diarrhea, Dengue Fever |

Each disease has:
- A **specialty** for doctor routing
- A **red_flag** (0 or 1) for urgency boosting
- A list of **symptoms** (e.g. Chest Pain, Fever, Shortness of Breath)

Existing diseases are updated; symptoms are replaced on each sync.

---

## 6. The Agentic Workflow

The README describes five workflow actors. In code, they map to a **synthetic 5-stage agent trace** built after triage completes — not separate running agents.

```mermaid
sequenceDiagram
    participant P as Patient (P)
    participant IA as Intake Agent (IA)
    participant TA as Prioritization Agent (TA)
    participant AA as Allocation Agent (AA)
    participant MD as Medical Doctor (MD)
    participant DB as SQLite

    P->>IA: Name + symptoms (free text or checkboxes)
    IA->>IA: Normalize symptoms / ML extraction
    IA->>TA: Symptom payload
    TA->>TA: Match diseases, score urgency
    TA->>AA: Top specialty + urgency
    AA->>AA: Map specialty → doctor
    AA->>MD: Assignment + alert
    TA->>DB: Persist triage_logs + ai_decisions
    MD->>P: Dashboard shows result + trace
```

### Agent stages (in `buildAgentTrace`)

| Stage | Role | What it represents |
|-------|------|-------------------|
| **Planner** | Intake Agent | Received and normalized symptom list |
| **Extractor** | Symptom mapping | Matched symptoms against disease graph |
| **Reasoner** | Prioritization Agent | Top condition, urgency score, confidence |
| **Allocator** | Allocation Agent | Doctor assignment by specialty |
| **Guardrail** | Safety check | Escalation yes/no based on rules |

Each step has `decision` (summary) and `evidence` (supporting detail). The trace is stored in `ai_decisions.trace_payload` and returned via **GET /api/trace/:logId**.

---

## 7. Triage Engine — How Scoring Works

The core pipeline runs in **POST /api/triage**:

```
Symptoms → rankConditions() → computeUrgency() → getConfidence()
         → shouldEscalate() → assign doctor → buildExplanation() → buildAgentTrace() → persist
```

### 7.1 Condition ranking (`rankConditions`)

For each disease in the catalog:

1. Find **matched symptoms** = intersection of patient symptoms and disease symptoms.
2. Skip diseases with zero matches.
3. Compute:
   - **coverage** = `matchedSymptoms.length / disease.symptoms.length`
   - **confidence** = `round(coverage × 100)` (0–100%)
   - **score** = `matchedSymptoms.length` + bonus of `+1` if red-flag disease and ≥2 matched symptoms
4. Sort by score (desc), then confidence (desc).
5. Return **top 3** conditions.

**Example:** Patient has `["Chest Pain", "Shortness of Breath", "Dizziness"]`

- **Acute Coronary Syndrome** (Cardiology, red flag): 3/5 symptoms → confidence 60%, score 4 (3 + red-flag bonus)
- **Pulmonary Embolism** (Pulmonology, red flag): 3/4 symptoms → confidence 75%, score 4

### 7.2 Urgency scoring (`computeUrgency`)

Weighted formula (score clamped 1–5):

```
weightedScore = 1
              + symptomCount × 0.45
              + matchedSignals × 0.55
              + topConfidence × 0.018
              + redFlagBoost × 0.8
```

Where:
- `symptomCount` = number of patient symptoms
- `matchedSignals` = matched symptoms on top condition
- `topConfidence` = top condition confidence (0–100)
- `redFlagBoost` = 1 if top condition is red-flag, else 0

| Score | Label | CSS class |
|-------|-------|-----------|
| 5 | Urgent | `priority-high` |
| 4 | High Priority | `priority-high` |
| 3 | Priority | `priority-medium` |
| 2 | Moderate | `priority-medium` |
| 1 | Standard | `priority-low` |

### 7.3 Confidence (`getConfidence`)

```
confidence = round(topCondition.confidence × 0.7 + min(100, symptomCount × 15) × 0.3)
```

Blends match quality with symptom count.

### 7.4 Escalation (`shouldEscalate`)

Escalation is **true** if any of:

- Urgency score ≥ 5
- Confidence < 35%
- No likely conditions found
- Red-flag condition with ≥ 2 matched symptoms
- Patient has ≥ 5 symptoms

### 7.5 Doctor allocation

Hardcoded specialty → doctor map:

| Specialty | Doctor |
|-----------|--------|
| Cardiology | Dr. Smith |
| Pulmonology | Dr. Ahmed |
| Neurology | Dr. Rao |
| General Surgery | Dr. Kim |
| Internal Medicine | Dr. Li |

The top-ranked condition's specialty drives assignment; default is Internal Medicine / Dr. Li.

### 7.6 Resource-aware queue (`getResourceAwareQueue`)

Used by **GET /api/queue** (not the dashboard UI today):

```
priorityIndex = urgency_score × 100 + waitMinutes × 0.6 - doctorLoad × 4
```

Factors in wait time and per-doctor load. Higher index = higher priority.

---

## 8. ML Integration — Symptom Extraction

### Pipeline

```
Free text → [ML if HF_API_KEY] → entity mapping → symptom list
         → [fallback] rule-based lexicon matching
```

### ML path (`extractSymptomsWithML`)

- **Model:** `d4data/biomedical-ner-all` via Hugging Face Inference API
- **Method:** `hf.tokenClassification()`
- Entities are matched against:
  1. Allowed symptoms from the database
  2. A **symptom lexicon** of phrases and synonyms (e.g. `breathless` → `Shortness of Breath`)

### Rule-based fallback (`extractSymptomsFromText`)

Substring search over `symptomLexicon` in `server.js` (~25 phrase mappings). Only symptoms that exist in the database are returned.

### Fallback order (POST /api/extract)

1. If `HF_API_KEY` is set → try ML
2. If ML returns nothing or fails → rule-based
3. Response includes `method`: `"ML (Biomedical NER)"` or `"rule-based"`

**Note:** `ML_INTEGRATION.md` refers to Bio_ClinicalBERT; the code uses **d4data/biomedical-ner-all** (Biomedical NER).

---

## 9. REST API Reference

### Public endpoints (no auth)

#### `GET /api/symptoms`

Returns distinct symptom strings from the database.

```json
["Abdominal Pain", "Chest Pain", "Cough", "Fever", ...]
```

---

#### `POST /api/extract`

Extract symptoms from free text.

**Request:**

```json
{ "text": "patient has chest pain and difficulty breathing" }
```

**Response:**

```json
{
  "symptoms": ["Chest Pain", "Shortness of Breath"],
  "confidence": 55,
  "message": "Symptoms extracted using ML (Biomedical NER) extraction.",
  "method": "ML (Biomedical NER)"
}
```

Confidence: 80 if ≥3 symptoms, 55 if ≥1, else 20.

---

#### `GET /api/diseases`

Full disease catalog (public read).

```json
[
  {
    "id": 1,
    "disease": "Acute Coronary Syndrome",
    "specialty": "Cardiology",
    "redFlag": true,
    "symptoms": ["Chest Pain", "Shortness of Breath", ...]
  }
]
```

---

#### `POST /api/triage`

Run full prioritization.

**Request:**

```json
{
  "patientName": "Amina Okello",
  "symptoms": ["Chest Pain", "Shortness of Breath", "Dizziness"]
}
```

**Response:**

```json
{
  "success": true,
  "logId": 42,
  "patientName": "Amina Okello",
  "symptoms": ["Chest Pain", "Shortness of Breath", "Dizziness"],
  "urgency": { "score": 5, "label": "Urgent", "className": "priority-high" },
  "assignment": { "doctor": "Dr. Smith", "specialty": "Cardiology" },
  "likelyConditions": [
    {
      "disease": "Acute Coronary Syndrome",
      "specialty": "Cardiology",
      "redFlag": true,
      "matchedSymptoms": ["Chest Pain", "Shortness of Breath"],
      "confidence": 40,
      "score": 3
    }
  ],
  "confidence": 52,
  "escalationRequired": true,
  "explanation": {
    "summary": "Urgency is Urgent (5/5) with 52% confidence; routed to Dr. Smith.",
    "matchedSignals": ["Chest Pain", "Shortness of Breath"],
    "topCondition": "Acute Coronary Syndrome",
    "rationale": ["...", "..."]
  },
  "agentTrace": { "version": "1.0", "steps": [...] },
  "disclaimer": "Urgency Evaluation support only. Not a confirmed medical diagnosis."
}
```

---

#### `GET /api/trace/:logId`

Agent trace for a triage case.

```json
{
  "logId": 42,
  "confidence": 52,
  "escalationRequired": true,
  "steps": [
    { "agent": "Planner", "action": "...", "output": "..." },
    { "agent": "Extractor", "action": "...", "output": "..." }
  ],
  "createdAt": "2026-06-26T11:38:00.000Z"
}
```

---

#### `GET /api/logs`

Last 50 triage logs, dashboard-friendly format.

```json
[
  {
    "id": 42,
    "patientName": "Amina Okello",
    "symptoms": "Chest Pain, Shortness of Breath, Dizziness",
    "priority": "high",
    "urgencyLabel": "Urgent",
    "urgencyScore": 5,
    "doctor": "Dr. Smith",
    "specialty": "Cardiology",
    "diagnosis": "Acute Coronary Syndrome (40%); Pulmonary Embolism (75%)",
    "alert": "Please IMMEDIATELY proceed to Cardiology",
    "explanation": "Based on symptoms analysis, urgency is Urgent.",
    "timestamp": "2026-06-26T11:38:00.000Z"
  }
]
```

`priority`: `high` (score ≥4), `medium` (3), `low` (1–2).

---

#### `GET /api/queue`

Resource-aware ranked queue (up to 60 entries). Includes `waitMinutes`, `doctorLoad`, `priorityIndex`.

---

#### `POST /api/simulate`

Bulk-insert simulated patients for load testing.

**Request:**

```json
{ "surge": "critical", "count": 5 }
```

| Surge type | Symptoms |
|------------|----------|
| `critical` | Chest Pain, Shortness of Breath, Dizziness |
| `infectious` | Fever, Cough, Fatigue |
| `dehydration` | Watery Diarrhea, Nausea/Vomiting, Dehydration |

`count` is clamped 3–15 (default 5).

---

#### `DELETE /api/queue`

Clears `ai_decisions` and `triage_logs`. Returns `removedCount`.

---

### Admin endpoints (HTTP Basic Auth required)

Protected paths: `/admin.html`, `/admin.js`, `/api/admin/*`

| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/api/admin/diseases` | List catalog |
| POST | `/api/admin/diseases` | Create disease |
| PUT | `/api/admin/diseases/:id` | Update disease |

**Create/update body:**

```json
{
  "disease": "Viral Bronchitis",
  "specialty": "Pulmonology",
  "redFlag": false,
  "symptoms": ["Cough", "Fever", "Fatigue"]
}
```

---

## 10. Authentication

### Server-side (`requireAdminAuth`)

- Reads `Authorization: Basic <base64>` header
- Compares to `ADMIN_USERNAME` / `ADMIN_PASSWORD` from environment
- On failure: `401` + `WWW-Authenticate: Basic realm="MediQueue Admin"`

### Client-side (`admin.js`)

Credentials are hardcoded:

```javascript
const AUTH_HEADER = "Basic " + btoa("admin:admin123");
```

**Gap:** If you change env credentials, update `admin.js` or the admin UI will fail. The browser does not prompt for Basic Auth on static admin pages because the JS sends the header explicitly.

Public routes (intake, triage, dashboard APIs) have **no authentication**.

---

## 11. Frontend Pages

### `home.html` — Landing

- Hero, feature cards, CTA buttons
- Live stats from `/api/logs` and `/api/diseases`:
  - Patients processed (log count)
  - Critical cases (`priority === 'high'`)
  - Disease count
- "Active Specialists" is static (8)

### `intake.html` + `intake.js` — Patient Intake

**Flow:**

1. Load symptoms from `/api/symptoms` → checkbox grid
2. Optional: free text + "Extract Symptoms with AI" → `/api/extract`
3. Quick scenarios: Critical, Infectious, Mild (pre-filled name, text, checkboxes)
4. "Run Prioritization" → `POST /api/triage`
5. On success: store `logId` in `sessionStorage`, redirect to dashboard

**Live preview sidebar:** name, selected symptoms, ready/waiting status.

### `dashboard.html` + `dashboard.js` — Clinical Dashboard

**Features:**

- Summary cards: total, critical, medium, low (from `/api/logs`)
- Latest result banner if redirected from intake (`sessionStorage.latestTriageId`)
- Surge simulation buttons → `POST /api/simulate`
- Patient queue (sorted by priority, then timestamp)
- Click queue item → modal with trace from `/api/trace/:id`
- "Clear Queue" → `DELETE /api/queue` (button id `refreshBtn`, label "Clear Queue")

**Gap:** Dashboard uses `/api/logs`, not `/api/queue`, so resource-aware ranking (wait time, doctor load) is not shown in the UI.

### `admin.html` + `admin.js` — Knowledge Base Admin

- Form: disease name, specialty, red-flag checkbox, comma-separated symptoms
- Catalog list with Edit
- CRUD via authenticated admin API
- Changes apply immediately to triage logic

### `styles.css` — Design System

Dark theme with CSS variables (`--primary`, `--danger`, etc.), responsive grids, modals, queue items, priority color coding.

---

## 12. Environment Variables

| Variable | Default | Purpose |
|----------|---------|---------|
| `PORT` | `3000` | Server port |
| `ADMIN_USERNAME` | `admin` | Admin Basic Auth username |
| `ADMIN_PASSWORD` | `admin123` | Admin Basic Auth password |
| `HF_API_KEY` | *(none)* | Hugging Face API key for ML extraction |

Copy `.env.example` to `.env` and set values locally.

---

## 13. Complete Data Flow Example

**Scenario:** Critical chest pain case

```
1. User opens /intake.html
2. Clicks "Critical Case" scenario
   → Name: "Amina Okello"
   → Symptoms: Chest Pain, Shortness of Breath, Dizziness

3. Clicks "Run Prioritization"
   → POST /api/triage

4. Server:
   a. rankConditions → ACS & Pulmonary Embolism top matches
   b. computeUrgency → score 5, "Urgent"
   c. getConfidence → ~50%
   d. shouldEscalate → true (urgency ≥ 5)
   e. Assign Dr. Smith (Cardiology)
   f. buildAgentTrace → 5 steps
   g. INSERT triage_logs + ai_decisions

5. Response → sessionStorage.latestTriageId = 42
6. Redirect → /dashboard.html

7. Dashboard:
   → GET /api/logs
   → Shows latest result banner
   → Queue sorted high → medium → low
   → Click patient → GET /api/trace/42 → modal with agent trace
```

---

## 14. Running the Application

```bash
cd Medi_Queue
npm install
npm start
```

Open http://localhost:3000 (redirects to `home.html`).

| Page | URL |
|------|-----|
| Home | http://localhost:3000/home.html |
| Intake | http://localhost:3000/intake.html |
| Dashboard | http://localhost:3000/dashboard.html |
| Admin | http://localhost:3000/admin.html |

---

## 15. Known Limitations & Gaps

| Area | Limitation |
|------|------------|
| **Clinical use** | Demo only; not validated for real triage |
| **Diagnosis** | Symptom overlap scoring, not differential diagnosis |
| **Agents** | Trace is generated narrative, not live AI agents |
| **Doctor allocation** | Static map; no real availability or load balancing in UI |
| **Queue UI** | Uses `/api/logs`, not resource-aware `/api/queue` |
| **Admin auth** | Credentials hardcoded in `admin.js` |
| **ML docs** | `ML_INTEGRATION.md` mentions Bio_ClinicalBERT; code uses `d4data/biomedical-ner-all` |
| **Security** | No auth on triage/simulate/delete queue endpoints |
| **README** | References older single-page workflow; app is now multi-page |

---

## 16. Suggested Demo Script (2–3 min)

1. Open **Intake** → select **Critical Case** (chest pain, SOB, dizziness).
2. Run prioritization → note **Urgent** and **Dr. Smith (Cardiology)**.
3. On **Dashboard**, open details → walk through the 5 agent trace steps.
4. Run **Infectious Surge** simulation → show queue growth.
5. Reset with **Clear Queue**.
6. Try **Mild Case** (cough, sore throat) → compare lower urgency.
7. Optional: show **Admin** adding a disease and rerunning triage.
