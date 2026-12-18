# ResearchPilot — Phase 2 FastAPI Backend Architecture Guide

Phase 1 delivers the full Next.js / TypeScript / Tailwind CSS / Framer Motion frontend, repository abstraction, strict field-level verification policies, duplicate detection, and real Excel/CSV/JSON exports.

Phase 2 connects a **Python FastAPI** service backed by **PostgreSQL / Supabase** (`schema.sql`).

## Integration Boundary

- **Never put API keys in frontend code or `NEXT_PUBLIC_*` variables.**
- Configure server-side environment variables inside `.env.local` (for Next.js server routes) and inside the FastAPI deployment environment:
  - `RESEARCHPILOT_FASTAPI_URL`
  - `DATABASE_URL` / `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY`
  - `SEARCH_PROVIDER_API_KEY`
  - `LLM_PROVIDER_API_KEY`
- Replace `LocalStorageRepository` in `src/lib/services/research-repository.ts` with a `FastApiRepository` implementing the exact same `ResearchRepository` interface.

## Core Verification Invariants (Must Be Enforced Server-Side Too)

1. LLM-extracted candidate fields **always** enter PostgreSQL with `status = 'Needs Review'` and `is_ai_generated_only = true` until backed by an independent source URL and reviewer sign-off.
2. `Verified` requires:
   - non-empty `extracted_value`
   - valid `http://` or `https://` `source_url`
   - `supporting_evidence` (>= 12 chars quoting or documenting the source)
   - `source_confirmed_by_reviewer = true`
   - `is_ai_generated_only = false`
3. `whatsapp_available` must **never** be inferred from `contact_number`. It remains `Unknown` or `Not Found` without an explicit published WhatsApp source.
4. Contradictory source observations are saved into `conflicting_candidates` with `status = 'Conflicting Evidence'`.

## Planned Endpoints

Defined in `src/lib/types/api-contracts.ts`:

- `GET /api/v1/health`
- `GET/POST /api/v1/projects`
- `GET/PATCH/DELETE /api/v1/projects/{id}`
- `POST /api/v1/projects/{id}/documents/parse` (PDF brief extraction with page citations)
- `GET/POST /api/v1/projects/{id}/records`
- `PATCH /api/v1/projects/{id}/records/{record_id}/fields/{field_key}`
- `POST /api/v1/projects/{id}/discovery-jobs` (runs authorized external search connectors)
- `GET /api/v1/projects/{id}/export/xlsx` (streaming workbook generation for large datasets)
