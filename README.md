# ResearchPilot — Functional MVP

End-to-end market research and data intelligence platform combining the **Next.js 15 / TypeScript / Tailwind CSS** frontend with a **Python FastAPI + SQLite** backend (`DATABASE_URL` ready for PostgreSQL / Supabase).

## Architecture

- **Frontend (`src/`)**: Preserved dashboard, sidebar navigation, Research Projects, Create Project wizard, Research Workspace, Professional Database, Verification Queue, Discovery, Reports & Exports, and Settings. Proxies `/api/v1/*` server-side to FastAPI (no API keys in browser code).
- **Backend (`backend/`)**: FastAPI + SQLAlchemy 2.0 (SQLite default: `backend/researchpilot.db`), `pypdf` PDF requirement extractor, configurable web search providers (`tavily`, `serpapi`, `brave`, `google_cse`), SSRF-safe public HTML/JSON-LD page fetcher, optional LLM JSON extractor (`openai`, `gemini`, `anthropic`) with honest deterministic HTML fallback, strict verification guardrails, duplicate detection, rate-limited batched background jobs (`start`, `pause`, `resume`, `retry`, `cancel`), and `openpyxl` `.xlsx` / CSV exports.

## 1. Backend Setup (Python FastAPI + SQLite)

```powershell
cd backend
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt
copy .env.example .env
```

Start the FastAPI API server:

```powershell
cd backend
.venv\Scripts\uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

API docs are available at `http://127.0.0.1:8000/docs`.

### Environment Variables (`backend/.env`)

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | No (defaults to SQLite) | `sqlite:///./researchpilot.db` or PostgreSQL URL (`postgresql+psycopg://...`) |
| `CORS_ORIGINS` | No | Comma-separated frontend origins (`http://localhost:3000,http://127.0.0.1:3000`) |
| `SEARCH_PROVIDER` | For live web search | `tavily` \| `serpapi` \| `brave` \| `google_cse` |
| `SEARCH_API_KEY` | For live web search | Provider key (or `TAVILY_API_KEY` / `BRAVE_API_KEY` / `SERPAPI_API_KEY` / `GOOGLE_CSE_API_KEY`) |
| `GOOGLE_CSE_CX` | Only if `google_cse` | Google Programmable Search Engine ID |
| `LLM_PROVIDER` | Optional | `openai` \| `gemini` \| `anthropic` |
| `LLM_API_KEY` | Optional | Provider key (or `OPENAI_API_KEY` / `GEMINI_API_KEY` / `ANTHROPIC_API_KEY`). If omitted, deterministic HTML/JSON-LD extraction runs strictly on fetched pages. |
| `RESEARCH_REQUEST_DELAY_SEC` | No | Polite delay between requests (default `1.2`) |
| `RESEARCH_BATCH_SIZE` | No | Tasks processed per batch (default `5`) |

> **Note:** Never put API keys in Next.js `NEXT_PUBLIC_*` variables. Configure them exclusively in `backend/.env`.

## 2. Frontend Setup (Next.js)

In a second terminal from the project root:

```powershell
npm install
npm run dev
```

Open `http://localhost:3000`.

Optional root `.env.local` (only if FastAPI runs on another host/port):

```env
RESEARCHPILOT_FASTAPI_URL=http://127.0.0.1:8000
```

## 3. Running Tests & Production Build

Backend tests (isolated temporary SQLite DB):

```powershell
backend\.venv\Scripts\pytest backend\tests\test_api_and_services.py -v
```

Frontend typecheck and build:

```powershell
npm run typecheck
npm run build
```

## Integrity & Verification Rules

- Canonical field statuses: `VERIFIED`, `NEEDS_REVIEW`, `CONFLICTING_EVIDENCE`, `NOT_FOUND`.
- Newly extracted or manually entered fields always start as `NEEDS_REVIEW` or `NOT_FOUND` — never auto-`VERIFIED`.
- `VERIFIED` requires a non-empty value, valid `http://` or `https://` source URL, supporting evidence (≥ 12 chars), non-AI-only provenance, and explicit reviewer confirmation.
- `WhatsApp Availability` is never inferred from the existence of a phone number.
- Unconfigured web search returns `CONFIG_REQUIRED` with setup instructions — live research is never simulated.
- Excel/CSV exports default to `exclude_demo=true`, preventing synthetic demo fixtures from being exported as real research.
