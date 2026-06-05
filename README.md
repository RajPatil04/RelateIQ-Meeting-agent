# NEXUS (Phase 1)

NEXUS is a memory-powered AI meeting intelligence assistant using **Hindsight Memory** (Vectorize.io) and **Groq** (Qwen 32B model). The assistant behaves similarly to ChatGPT but utilizes persistent memory across sessions to personalize responses, automatically extract user preferences/goals, and summarize meeting prep notes without hardcoded keyword triggers.

---

## Architecture Overview

```
User Message
    │
    ▼
Recall Context from Hindsight
    │
    ▼
Compile Prompt (System context + retrieved memories + SQLite chat history + current message)
    │
    ▼
Generate Streaming response from Groq (Qwen 32B)
    │
    ▼
Save to SQLite & Trigger background task for Memory Extraction
    │
    ▼
Run memory extraction (Groq analyzes message -> Hindsight retains facts/promises/notes)
```

---

## Folder Structure

```
nexus/
├── backend/
│   ├── app/
│   │   ├── agents/
│   │   │   └── groq_client.py        # Groq client wrapper
│   │   ├── database/
│   │   │   └── database.py           # SQLite connection & schema
│   │   ├── memory/
│   │   │   ├── hindsight_client.py   # Hindsight API REST client
│   │   │   └── memory_manager.py     # Automated memory extraction logic
│   │   └── prompts/
│   │       └── system_prompts.py     # System prompt template definitions
│   ├── main.py                       # FastAPI entrypoint and endpoints
│   ├── requirements.txt              # Python requirements
│   └── .env                          # Backend environment variables
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   │   ├── ChatInterface.tsx     # ChatGPT-style interface with SSE streaming
│   │   │   └── MemoryExplorer.tsx    # Memory dashboard with filters and search
│   │   ├── App.tsx                   # Sidebar layout and sidebar navigation
│   │   ├── main.tsx                  # React entry point
│   │   └── index.css                 # Tailwind directives and custom theme
│   ├── package.json                  # Frontend dependencies
│   ├── tailwind.config.js            # Tailwind configuration
│   └── postcss.config.js            # PostCSS configuration
└── README.md                         # Documentation (this file)
```

---

## Environment Variables

In the `backend/.env` file, configure the following parameters:

```env
# Groq API Configuration
GROQ_API_KEY=your_groq_api_key_here
GROQ_MODEL=qwen-2.5-32b

# Hindsight Memory Configuration
HINDSIGHT_BASE_URL=https://api.hindsight.vectorize.io
HINDSIGHT_API_KEY=your_hindsight_api_key_here
HINDSIGHT_PROJECT_ID=your_hindsight_project_id_or_bank_id_here

# Database Configuration
DATABASE_URL=sqlite:///nexus.db
```

> [!NOTE]
> If `GROQ_API_KEY` or `HINDSIGHT_API_KEY` are not configured, the application will run in **Offline/Mock Mode**. It will allow you to test memory retention, listing, and streaming responses locally using a rule-based mock model, ensuring offline compatibility.

---

## Setup Instructions

### 1. Prerequisites
- Python 3.9 or higher
- Node.js 18 or higher (with npm)

### 2. Backend Setup
1. Open a terminal and navigate to the `backend/` directory:
   ```bash
   cd backend
   ```
2. Create and activate a virtual environment:
   - **Windows (PowerShell):**
     ```powershell
     python -m venv venv
     .\venv\Scripts\Activate.ps1
     ```
   - **Linux / macOS:**
     ```bash
     python3 -m venv venv
     source venv/bin/activate
     ```
3. Install dependencies:
   ```bash
   pip install -r requirements.txt
   ```
4. Copy `.env.example` to `.env` and fill in your API credentials (or let the app run in default mock mode if keys are unavailable).

### 3. Frontend Setup
1. Open a new terminal and navigate to the `frontend/` directory:
   ```bash
   cd frontend
   ```
2. Install npm packages:
   ```bash
   npm install
   ```

---

## Run Instructions

To test the application locally, you must run both the backend and frontend servers:

### 1. Run the Backend
From the `backend/` directory with the virtual environment activated:
```bash
uvicorn main:app --reload --port 8000
```
The FastAPI documentation will be available at `http://127.0.0.1:8000/docs`.

### 2. Run the Frontend
From the `frontend/` directory:
```bash
npm run dev
```
Open your browser and navigate to `http://localhost:5173` (or the URL outputted by Vite).

---

## Example Interaction Scenarios to Verify Memory

1. **User Profile Preference:**
   - **Input:** *"I know Python and Machine Learning."*
   - **Result:** Under the hood, Groq identifies this preference, and the system retains it in Hindsight.
   - **Next Input:** *"Suggest project ideas."*
   - **Expected Output:** The assistant recalls the preference context and output: *"Since you know Python and Machine Learning, here are some project suggestions..."*

2. **Meeting Notes & Prep Brief:**
   - **Input:** *"Meeting with John. John promised API documentation. Budget approval is pending."*
   - **Result:** System retains meeting notes, action items (John's promise), and facts (budget pending) in Hindsight.
   - **Next Input:** *"Prepare me for my meeting with John."*
   - **Expected Output:** The assistant recalls the John/meeting notes context and naturally structures a Meeting Brief including previous discussions (API docs, budget), pending items, and suggested agenda.
