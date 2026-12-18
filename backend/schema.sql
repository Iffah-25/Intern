-- ResearchPilot PostgreSQL / Supabase Schema (Phase 2 Target DDL)
-- Domain-agnostic design supporting any research project, dynamic field schema,
-- field-level evidence verification, conflict tracking, and full audit history.

create extension if not exists "pgcrypto";

create type verification_status as enum (
  'Verified',
  'Needs Review',
  'Not Found',
  'Conflicting Evidence'
);

create type project_status as enum (
  'Active',
  'Template',
  'Draft',
  'Completed',
  'Archived'
);

create table if not exists research_projects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  client text not null default 'Internal',
  sector text not null default 'General Market Research',
  description text not null default '',
  status project_status not null default 'Active',
  is_demo_workspace boolean not null default false,
  target_total_records integer not null default 100 check (target_total_records > 0),
  categories jsonb not null default '[]'::jsonb,
  locations jsonb not null default '[]'::jsonb,
  field_schema jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists project_documents (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references research_projects(id) on delete cascade,
  file_name text not null,
  storage_object_key text,
  mime_type text not null default 'application/pdf',
  file_size_bytes bigint not null default 0,
  page_count integer,
  parsing_status text not null default 'Pending Backend Parser',
  parsed_summary jsonb,
  uploaded_at timestamptz not null default now()
);

create table if not exists research_records (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references research_projects(id) on delete cascade,
  display_code text not null,
  is_demo boolean not null default false,
  tags text[] not null default '{}',
  notes text not null default '',
  duplicate_dismissed_with uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, display_code)
);

create table if not exists record_fields (
  id uuid primary key default gen_random_uuid(),
  record_id uuid not null references research_records(id) on delete cascade,
  field_key text not null,
  extracted_value text not null default '',
  source_url text not null default '',
  supporting_evidence text not null default '',
  status verification_status not null default 'Not Found',
  is_demo_fixture boolean not null default false,
  is_ai_generated_only boolean not null default false,
  source_confirmed_by_reviewer boolean not null default false,
  conflicting_candidates jsonb,
  last_checked_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (record_id, field_key),
  -- Integrity constraint: AI-only statements cannot be persisted as Verified.
  constraint no_ai_only_verified check (
    not (status = 'Verified' and is_ai_generated_only = true)
  ),
  -- Integrity constraint: Verified fields require non-empty URL and evidence.
  constraint verified_requires_source check (
    status <> 'Verified' or (
      length(trim(extracted_value)) > 0 and
      source_url ~* '^https?://' and
      length(trim(supporting_evidence)) >= 12 and
      source_confirmed_by_reviewer = true
    )
  )
);

create table if not exists field_audit_history (
  id uuid primary key default gen_random_uuid(),
  record_field_id uuid not null references record_fields(id) on delete cascade,
  actor text not null,
  action text not null,
  previous_value text,
  new_value text,
  previous_status verification_status,
  new_status verification_status,
  note text,
  created_at timestamptz not null default now()
);

create table if not exists discovery_jobs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references research_projects(id) on delete cascade,
  title text not null,
  category text not null,
  city text not null,
  state text not null default '',
  source_channels jsonb not null default '[]'::jsonb,
  query_template text not null,
  target_count integer not null default 15,
  priority text not null default 'Medium',
  status text not null default 'queued',
  candidates_found integer not null default 0,
  error_log jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists activity_events (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references research_projects(id) on delete set null,
  event_type text not null,
  title text not null,
  detail text not null default '',
  actor text not null,
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_records_project on research_records(project_id);
create index if not exists idx_record_fields_status on record_fields(status);
create index if not exists idx_record_fields_record on record_fields(record_id);
create index if not exists idx_discovery_jobs_project on discovery_jobs(project_id);
create index if not exists idx_activity_created on activity_events(created_at desc);
