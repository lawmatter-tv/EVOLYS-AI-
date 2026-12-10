-- EVOLYS: Tables pour "Candidatures Automatiques - Brouillons à valider" & Audit durable des inscrits
-- Exécuter dans Supabase -> SQL Editor

create extension if not exists pgcrypto;

-- 1. Table durable des utilisateurs inscrits (miroir complet pour audit et multi-lambdas Vercel)
create table if not exists public.evolys_users (
  uid text primary key,
  first_name text not null default '',
  last_name text not null default '',
  email text not null default '',
  phone text not null default '',
  locality text not null default 'Côte d''Ivoire',
  target_role text default '',
  headline text default '',
  auth_source text not null default 'password',
  plan text not null default 'trial',
  subscription_status text not null default 'trialing',
  trial_started_at timestamptz,
  trial_ends_at timestamptz,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_evolys_users_email on public.evolys_users (lower(email));
create index if not exists idx_evolys_users_created on public.evolys_users (created_at desc);

-- 2. Table snapshot KV serveur (assure 0 perte entre déploiements / fonctions Vercel)
create table if not exists public.evolys_store_snapshots (
  id text primary key,
  payload_json text not null,
  users_count integer not null default 0,
  updated_at timestamptz not null default now()
);

-- 3. Table job_matches : offres détectées et scorées >= 70% pour chaque utilisateur
create table if not exists public.job_matches (
  id text primary key,
  user_uid text not null,
  offre_id text not null,
  job_title text not null,
  company text not null,
  location text default '',
  contract_type text default 'CDI',
  sector text default '',
  score integer not null check (score >= 0 and score <= 100),
  matched_keywords jsonb not null default '[]'::jsonb,
  missing_keywords jsonb not null default '[]'::jsonb,
  offer_url text default '',
  contact_email text default '',
  offer_summary text default '',
  offer_payload jsonb not null default '{}'::jsonb,
  batch_date date not null default current_date,
  created_at timestamptz not null default now(),
  unique (user_uid, offre_id, batch_date)
);

create index if not exists idx_job_matches_user on public.job_matches (user_uid, batch_date desc, score desc);

-- 4. Table application_drafts : brouillons de candidatures générés à 6h00 à valider par l'utilisateur
create table if not exists public.application_drafts (
  id text primary key,
  user_uid text not null,
  job_match_id text references public.job_matches(id) on delete set null,
  offre_id text not null,
  cv_version_id text not null,
  cv_version_title text not null,
  original_cv_id text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  score integer not null check (score >= 0 and score <= 100),
  job_title text not null,
  company text not null,
  contract_type text default 'CDI',
  location text default '',
  offer_url text default '',
  contact_email text default '',
  adapted_cv jsonb not null default '{}'::jsonb,
  adapted_cv_summary text default '',
  cover_letter text not null,
  ai_transparency_label text not null default 'Brouillon généré par IA à 6h00 - à valider par vous',
  ai_agent_engine text default 'evolys-open-agent',
  generated_at timestamptz not null default now(),
  validated_at timestamptz,
  rejected_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_application_drafts_user_status on public.application_drafts (user_uid, status, generated_at desc);

-- 5. RLS : chaque utilisateur authentifié accède uniquement à ses propres correspondances et brouillons
alter table public.evolys_users enable row level security;
alter table public.evolys_store_snapshots enable row level security;
alter table public.job_matches enable row level security;
alter table public.application_drafts enable row level security;

drop policy if exists "job_matches_owner_select" on public.job_matches;
create policy "job_matches_owner_select" on public.job_matches
  for select using (auth.uid()::text = user_uid or ('sb_' || auth.uid()::text) = user_uid);

drop policy if exists "application_drafts_owner_select" on public.application_drafts;
create policy "application_drafts_owner_select" on public.application_drafts
  for select using (auth.uid()::text = user_uid or ('sb_' || auth.uid()::text) = user_uid);

drop policy if exists "application_drafts_owner_update" on public.application_drafts;
create policy "application_drafts_owner_update" on public.application_drafts
  for update using (auth.uid()::text = user_uid or ('sb_' || auth.uid()::text) = user_uid);
