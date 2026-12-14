-- ============================================================================
-- EVOLYS AI · Base de données propre & persistante (v2)
-- Pour votre projet unique : evolys-ai.vercel.app
-- Exécutez ce script COMPLET dans Supabase -> SQL Editor -> New Query -> Run
-- ============================================================================

create extension if not exists pgcrypto;

-- 1. Table des comptes utilisateurs (jamais effacée entre mises à jour)
create table if not exists public.evolys_users (
  uid text primary key,
  first_name text not null default '',
  last_name text not null default '',
  email text default '',
  phone text default '',
  identifier_key text not null default '',
  password_hash text not null default '',
  salt text not null default '',
  locality text not null default 'Côte d''Ivoire',
  target_role text default '',
  headline text default '',
  auth_source text not null default 'password',
  plan text not null default 'trial',
  subscription_status text not null default 'trialing',
  account_status text not null default 'active',
  verified boolean not null default true,
  trial_started_at timestamptz,
  trial_ends_at timestamptz,
  last_seen_at timestamptz,
  last_action_label text default '',
  last_action_at timestamptz,
  cv_count integer not null default 0,
  applications_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.evolys_users add column if not exists identifier_key text not null default '';
alter table public.evolys_users add column if not exists password_hash text not null default '';
alter table public.evolys_users add column if not exists salt text not null default '';
alter table public.evolys_users add column if not exists account_status text not null default 'active';
alter table public.evolys_users add column if not exists verified boolean not null default true;
alter table public.evolys_users add column if not exists last_action_label text default '';
alter table public.evolys_users add column if not exists last_action_at timestamptz;
alter table public.evolys_users add column if not exists cv_count integer not null default 0;
alter table public.evolys_users add column if not exists applications_count integer not null default 0;

create index if not exists idx_evolys_users_email on public.evolys_users (lower(email));
create index if not exists idx_evolys_users_identifier_key on public.evolys_users (lower(identifier_key));
create index if not exists idx_evolys_users_phone on public.evolys_users (phone);
create index if not exists idx_evolys_users_created on public.evolys_users (created_at desc);

-- 2. Table des espaces de travail par utilisateur (CVs, candidatures, Academy)
create table if not exists public.evolys_workspaces (
  uid text primary key,
  cvs_json jsonb not null default '[]'::jsonb,
  applications_json jsonb not null default '[]'::jsonb,
  academy_json jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 3. Table journal d'activité temps réel (visibilité complète côté Admin)
create table if not exists public.evolys_activity_logs (
  id text primary key,
  uid text not null,
  user_name text not null default '',
  user_email text default '',
  action_type text not null,
  label text not null,
  detail text default '',
  view text default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_evolys_activity_created on public.evolys_activity_logs (created_at desc);
create index if not exists idx_evolys_activity_uid on public.evolys_activity_logs (uid, created_at desc);

-- 4. Table snapshot chiffré global (synchronisation instantanée entre toutes les lambdas Vercel)
create table if not exists public.evolys_store_snapshots (
  id text primary key,
  payload_encrypted text,
  payload_json text,
  users_count integer not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.evolys_store_snapshots add column if not exists payload_encrypted text;
alter table public.evolys_store_snapshots alter column payload_json drop not null;

-- 5. Table job_matches : offres détectées et scorées >= 70% pour chaque utilisateur
create table if not exists public.job_matches (
  id text primary key,
  user_uid text not null,
  offre_id text default '',
  title text not null default '',
  job_title text default '',
  company text not null default '',
  location text default '',
  contract_type text default 'CDI',
  sector text default '',
  summary text default '',
  offer_summary text default '',
  offer_url text default '',
  source text default '',
  match_score integer not null default 0,
  score integer default 0,
  match_reasons jsonb not null default '[]'::jsonb,
  matched_skills jsonb not null default '[]'::jsonb,
  missing_skills jsonb not null default '[]'::jsonb,
  matched_keywords jsonb not null default '[]'::jsonb,
  missing_keywords jsonb not null default '[]'::jsonb,
  contact_email text default '',
  offer_payload jsonb not null default '{}'::jsonb,
  run_date text default '',
  batch_date date default current_date,
  created_at timestamptz not null default now()
);

alter table public.job_matches add column if not exists title text not null default '';
alter table public.job_matches add column if not exists summary text default '';
alter table public.job_matches add column if not exists source text default '';
alter table public.job_matches add column if not exists match_score integer not null default 0;
alter table public.job_matches add column if not exists match_reasons jsonb not null default '[]'::jsonb;
alter table public.job_matches add column if not exists matched_skills jsonb not null default '[]'::jsonb;
alter table public.job_matches add column if not exists missing_skills jsonb not null default '[]'::jsonb;
alter table public.job_matches add column if not exists run_date text default '';

create index if not exists idx_job_matches_user on public.job_matches (user_uid, created_at desc);

-- 6. Table application_drafts : brouillons de candidatures à valider par l'utilisateur
create table if not exists public.application_drafts (
  id text primary key,
  user_uid text not null,
  job_match_id text references public.job_matches(id) on delete set null,
  offre_id text not null default '',
  cv_version_id text not null default '',
  cv_version_title text not null default '',
  original_cv_id text default '',
  offer_title text not null default '',
  job_title text default '',
  company_name text not null default '',
  company text default '',
  offer_location text default '',
  location text default '',
  contract_type text default 'CDI',
  offer_url text default '',
  contact_email text default '',
  offer_summary text default '',
  score integer not null default 0 check (score >= 0 and score <= 100),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  adapted_cv jsonb not null default '{}'::jsonb,
  adapted_cv_summary text default '',
  cover_letter_subject text default '',
  cover_letter text not null default '',
  ats_keywords_added jsonb not null default '[]'::jsonb,
  ai_transparency_label text not null default 'Brouillon généré par IA à 6h00 - à valider par vous',
  ai_engine text default 'evolys-open-agent',
  ai_agent_engine text default 'evolys-open-agent',
  run_date text default '',
  generated_at timestamptz not null default now(),
  validated_at timestamptz,
  rejected_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.application_drafts add column if not exists offer_title text not null default '';
alter table public.application_drafts add column if not exists company_name text not null default '';
alter table public.application_drafts add column if not exists offer_location text default '';
alter table public.application_drafts add column if not exists offer_summary text default '';
alter table public.application_drafts add column if not exists cover_letter_subject text default '';
alter table public.application_drafts add column if not exists ats_keywords_added jsonb not null default '[]'::jsonb;
alter table public.application_drafts add column if not exists ai_engine text default 'evolys-open-agent';
alter table public.application_drafts add column if not exists run_date text default '';

create index if not exists idx_application_drafts_user_status on public.application_drafts (user_uid, status, generated_at desc);

-- 7. Sécurité RLS (Row Level Security) sur toutes les tables
-- Note : Le backend EVOLYS utilise SUPABASE_SERVICE_ROLE_KEY qui contourne RLS côté serveur sécurisé.
alter table public.evolys_users enable row level security;
alter table public.evolys_workspaces enable row level security;
alter table public.evolys_activity_logs enable row level security;
alter table public.evolys_store_snapshots enable row level security;
alter table public.job_matches enable row level security;
alter table public.application_drafts enable row level security;

drop policy if exists "evolys_workspaces_owner_select" on public.evolys_workspaces;
create policy "evolys_workspaces_owner_select" on public.evolys_workspaces
  for select using (auth.uid()::text = uid or ('sb_' || auth.uid()::text) = uid);

drop policy if exists "evolys_activity_owner_select" on public.evolys_activity_logs;
create policy "evolys_activity_owner_select" on public.evolys_activity_logs
  for select using (auth.uid()::text = uid or ('sb_' || auth.uid()::text) = uid);

drop policy if exists "job_matches_owner_select" on public.job_matches;
create policy "job_matches_owner_select" on public.job_matches
  for select using (auth.uid()::text = user_uid or ('sb_' || auth.uid()::text) = user_uid);

drop policy if exists "application_drafts_owner_select" on public.application_drafts;
create policy "application_drafts_owner_select" on public.application_drafts
  for select using (auth.uid()::text = user_uid or ('sb_' || auth.uid()::text) = user_uid);

drop policy if exists "application_drafts_owner_update" on public.application_drafts;
create policy "application_drafts_owner_update" on public.application_drafts
  for update using (auth.uid()::text = user_uid or ('sb_' || auth.uid()::text) = user_uid);
