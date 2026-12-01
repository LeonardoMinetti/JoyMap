-- JoyMap · migração 0001: schema completo da spec backend 8.1, convertido para Postgres.
-- Escrita sensível passa por RPC (security definer) ou Edge Function com service_role.
-- O cliente só lê o que as políticas de RLS abaixo permitem.

create extension if not exists postgis with schema extensions;
create extension if not exists pg_trgm with schema extensions;
create extension if not exists pgmq;
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- ---------------------------------------------------------------- enums (4.1)
create type profile_kind as enum ('creator','business','explorer');
create type creator_status as enum ('draft','pending_review','approved','rejected','suspended');
create type connection_status as enum ('active','needs_reconnect','revoked');
create type import_kind as enum ('preview','first_look','initial','incremental','single_post','reprocess');
create type import_status as enum ('queued','running','fetching','processing','done','failed');
create type post_source as enum ('apify','ig_api');
create type signal_kind as enum ('coauthor','tagged_user','caption_handle','caption_name','location_tag','manual');
create type resolution_status as enum ('pending','resolving','resolved','ambiguous','no_location','not_a_place','failed');
create type creator_place_status as enum ('suggested','approved','rejected','hidden','removed');
create type reject_reason as enum ('not_a_place','dont_recommend','wrong_place','other');
create type sponsorship as enum ('organic','invited','paid');
create type recommendation_level as enum ('love','recommend','specific_occasion');
create type visit_status as enum ('draft','published','hidden_by_moderation');
create type place_status as enum ('unverified','verified','closed','merged');
create type geo_source as enum ('business','apple','osm','ig_location','creator_manual','admin');
create type place_category as enum ('restaurant','cafe','sweets','burger','pizza','bar','bakery','other');
create type business_status as enum ('draft','pending_instagram','pending_review','verified','rejected','suspended');
create type business_role as enum ('owner','manager','viewer');
create type kyb_step_status as enum ('todo','passed','failed','warning','skipped');
create type promotion_type as enum ('percent_off','amount_off','freebie','combo','event');
create type promotion_status as enum ('draft','in_review','scheduled','active','paused','ended','rejected');
create type plan_key as enum ('free','creator','pro','agency','business_free','business_paid');
create type billing_period as enum ('monthly','annual');
create type subscription_status as enum ('trialing','active','past_due','canceled','incomplete');

-- ---------------------------------------------------------------- utilitários
create or replace function set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

-- Erro com código estável (6.15): o cliente lê o code no message como JSON.
create or replace function app_error(code text, msg text default null) returns void
language plpgsql as $$
begin
  raise exception '%', json_build_object('code', code, 'message', coalesce(msg, code))::text
    using errcode = 'P0001', hint = code;
end $$;

-- ---------------------------------------------------------------- pessoas
create table app_users (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  name text,
  avatar_path text,
  locale text not null default 'pt',
  timezone text not null default 'America/Sao_Paulo',
  active_profile jsonb,
  is_admin boolean not null default false,
  deletion_requested_at timestamptz,
  created_at timestamptz not null default now()
);
create index app_users_email on app_users (lower(email));

create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from app_users where id = auth.uid()), false)
$$;

create table consents (
  id bigint generated always as identity primary key,
  user_id uuid not null references app_users(id) on delete cascade,
  kind text not null,
  granted boolean not null,
  at timestamptz not null default now(),
  source text not null check (source in ('banner','settings'))
);
create index consents_user_kind on consents (user_id, kind, at desc);

create table waitlist (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('creator','business')),
  handle text, email text not null, place_id uuid, place_name text, city text, contact text,
  utm jsonb, gclid text, referrer text,
  status text not null default 'queued' check (status in ('queued','invited','converted')),
  preview_run_id uuid,
  created_at timestamptz not null default now()
);
create index waitlist_handle on waitlist (handle);
create index waitlist_email on waitlist (lower(email));

-- ---------------------------------------------------------------- planos e cotas
create table plans (
  key plan_key not null,
  period billing_period not null,
  owner_type text not null check (owner_type in ('creator','business')),
  price_cents int not null default 0,
  currency text not null default 'BRL',
  stripe_price_id text,
  active boolean not null default true,
  features jsonb not null default '{}',
  primary key (key, period)
);

create table settings (key text primary key, value jsonb not null);

-- ---------------------------------------------------------------- creator
create table creators (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references app_users(id) on delete cascade,
  handle text not null,
  slug text not null,
  display_name text not null,
  bio text,
  avatar_path text,
  city text not null,
  niches text[] not null default '{}',
  status creator_status not null default 'draft',
  score numeric,
  followers int,
  reviewed_by uuid references app_users(id),
  reviewed_at timestamptz,
  reject_reason text,
  approved_at timestamptz,
  plan_key plan_key not null default 'free',
  timezone text not null default 'America/Sao_Paulo',
  style jsonb not null default '{}',
  custom_domain text,
  custom_domain_status text,
  auto_approve boolean not null default false,
  network_map boolean not null default true,
  indexable boolean not null default true,
  share_aggregates boolean not null default true,
  show_offers boolean not null default true,
  last_sync_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint creators_slug_fmt check (slug ~ '^[a-z0-9._-]{2,40}$')
);
create unique index creators_handle on creators (lower(handle));
create unique index creators_slug on creators (slug);
create unique index creators_domain on creators (lower(custom_domain)) where custom_domain is not null;
create index creators_status on creators (status);
create index creators_plan_sync on creators (plan_key, last_sync_at);
create trigger creators_updated before update on creators for each row execute function set_updated_at();

create or replace function my_creator_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from creators where user_id = auth.uid()
$$;

create table slug_redirects (
  from_slug text primary key,
  to_slug text not null,
  expires_at timestamptz not null
);

create table social_connections (
  id uuid primary key default gen_random_uuid(),
  owner_type text not null check (owner_type in ('creator','business')),
  owner_id uuid not null,
  network text not null default 'instagram',
  ig_user_id text not null,
  username text not null,
  account_type text,
  token_secret_id uuid, -- id no Vault; o token nunca fica em claro aqui
  token_expires_at timestamptz,
  scopes text[] not null default '{}',
  status connection_status not null default 'active',
  connected_at timestamptz not null default now(),
  last_error text
);
create index social_owner on social_connections (owner_type, owner_id);
create index social_ig_user on social_connections (ig_user_id);
create index social_status_exp on social_connections (status, token_expires_at);

create table oauth_states (
  state text primary key,
  purpose text not null check (purpose in ('creator','kyb')),
  ref_id uuid,
  user_id uuid not null references app_users(id) on delete cascade,
  expires_at timestamptz not null
);

-- ---------------------------------------------------------------- importação
create table import_runs (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references creators(id) on delete cascade,
  kind import_kind not null,
  provider post_source not null default 'apify',
  status import_status not null default 'queued',
  apify_run_id text,
  dataset_id text,
  posts_found int not null default 0,
  posts_processed int not null default 0,
  mentions_found int not null default 0,
  places_new int not null default 0,
  cost_usd numeric(10,4),
  attempts int not null default 0,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  error text
);
create index import_runs_creator on import_runs (creator_id, started_at desc);
create index import_runs_status on import_runs (status);
-- 1 importação ativa por creator (US-5.x, código import_in_progress)
create unique index import_runs_one_active on import_runs (creator_id)
  where status in ('queued','running','fetching','processing');

create table posts (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references creators(id) on delete cascade,
  network text not null default 'instagram',
  external_id text not null,
  shortcode text,
  permalink text,
  taken_at timestamptz,
  caption text,
  hashtags text[] not null default '{}',
  caption_handles text[] not null default '{}',
  tagged_users text[] not null default '{}',
  coauthors text[] not null default '{}',
  location jsonb,
  media_type text,
  thumbnail_path text,
  sponsorship_hint text check (sponsorship_hint in ('paid','none')),
  source post_source not null default 'apify',
  extraction_status text not null default 'pending' check (extraction_status in ('pending','done','failed')),
  extraction_version int not null default 0,
  import_run_id uuid references import_runs(id) on delete set null,
  unique (network, external_id)
);
create index posts_creator_taken on posts (creator_id, taken_at desc);
create index posts_extraction on posts (extraction_status);

-- ---------------------------------------------------------------- lugares
create table places (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  ig_handle text,
  ig_user_id text,
  category place_category not null default 'other',
  secondary_categories text[] not null default '{}',
  address jsonb not null default '{}',
  formatted_address text,
  location extensions.geography(Point, 4326),
  geo_source geo_source,
  geo_confidence numeric,
  timezone text,
  phone text, whatsapp text, website text, menu_url text, reservation_url text,
  price_level int,
  opening_hours jsonb,
  hours_source text,
  cover_path text,
  status place_status not null default 'unverified',
  merged_into uuid references places(id),
  verified_business_id uuid,
  external_ids jsonb not null default '{}',
  created_from text not null check (created_from in ('mention','creator_manual','business')),
  approved_by_count int not null default 0,
  last_enriched_at timestamptz,
  created_at timestamptz not null default now()
);
create index places_ig_handle on places (lower(ig_handle));
create index places_ig_user on places (ig_user_id);
create index places_loc on places using gist (location);
create index places_status on places (status);
create index places_name_trgm on places using gin (name extensions.gin_trgm_ops);
create index places_ext_apple on places ((external_ids->>'appleId'));

create table place_field_sources (
  id bigint generated always as identity primary key,
  place_id uuid not null references places(id) on delete cascade,
  field text not null, value jsonb, source text not null,
  fetched_at timestamptz not null default now()
);
create index pfs_place on place_field_sources (place_id);

create table place_edits (
  id bigint generated always as identity primary key,
  place_id uuid not null references places(id) on delete cascade,
  by_kind text not null, by_id uuid,
  field text not null, from_value jsonb, to_value jsonb,
  status text not null check (status in ('applied','pending_review','rejected')),
  at timestamptz not null default now()
);
create index place_edits_place on place_edits (place_id, at desc);
create index place_edits_status on place_edits (status);

create table place_edit_suggestions (
  id bigint generated always as identity primary key,
  place_id uuid not null references places(id) on delete cascade,
  by_user_id uuid not null references app_users(id) on delete cascade,
  field text not null, value jsonb, reason text,
  status text not null default 'pending',
  at timestamptz not null default now()
);
create index pes_place_status on place_edit_suggestions (place_id, status);

create table place_closure_reports (
  id bigint generated always as identity primary key,
  place_id uuid not null references places(id) on delete cascade,
  by_user_id uuid not null references app_users(id) on delete cascade,
  at timestamptz not null default now()
);
create index pcr_place on place_closure_reports (place_id);

create table geocode_cache (
  key text primary key,
  result jsonb not null,
  provider text not null,
  last_used_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- menções e verdicts
create table mentions (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references creators(id) on delete cascade,
  post_id uuid not null references posts(id) on delete cascade,
  signal signal_kind not null,
  raw_text text,
  handle text, name_guess text, address_guess text, city_guess text, category_guess text,
  llm_confidence numeric,
  resolution resolution_status not null default 'pending',
  place_id uuid references places(id),
  candidates jsonb,
  confidence numeric not null default 0,
  created_at timestamptz not null default now()
);
create index mentions_post on mentions (post_id);
create index mentions_creator_res on mentions (creator_id, resolution);
create index mentions_handle on mentions (handle);

create table handle_verdicts (
  handle text primary key,
  verdict text not null check (verdict in ('place','not_a_place')),
  votes int not null default 0,
  decided_by text check (decided_by in ('admin','votes'))
);

create table ig_profile_cache (
  handle text primary key,
  data jsonb not null,
  is_place_guess boolean,
  fetched_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- mapa do creator
create table creator_places (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references creators(id) on delete cascade,
  place_id uuid not null references places(id),
  status creator_place_status not null default 'suggested',
  reject_reason reject_reason,
  post_ids uuid[] not null default '{}',
  signals signal_kind[] not null default '{}',
  confidence numeric not null default 0,
  resolution resolution_status not null default 'resolved',
  overrides jsonb,
  sponsorship sponsorship not null default 'organic',
  offer_hidden boolean not null default false,
  approved_at timestamptz,
  approved_by text check (approved_by in ('creator','auto')),
  updated_at timestamptz not null default now(),
  unique (creator_id, place_id)
);
create index cp_creator_status on creator_places (creator_id, status);
create index cp_place_status on creator_places (place_id, status);
create trigger cp_updated before update on creator_places for each row execute function set_updated_at();

create table visits (
  id uuid primary key default gen_random_uuid(),
  creator_place_id uuid not null references creator_places(id) on delete cascade,
  creator_id uuid not null references creators(id) on delete cascade,
  place_id uuid not null references places(id),
  visited_at date,
  text text,
  what_to_order text[] not null default '{}',
  price_per_person text check (price_per_person in ('ate_50','50_100','100_200','acima_200')),
  good_for text[] not null default '{}',
  tags text[] not null default '{}',
  recommendation recommendation_level,
  photo_paths text[] not null default '{}',
  show_on_place_profile boolean not null default true,
  status visit_status not null default 'draft',
  published_at timestamptz,
  created_at timestamptz not null default now()
);
create index visits_cp on visits (creator_place_id);
create index visits_place_status on visits (place_id, status);

create table itineraries (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references creators(id) on delete cascade,
  title text not null, city text, description text,
  stops jsonb not null default '[]',
  status text not null default 'draft' check (status in ('draft','published')),
  price_cents int,
  created_at timestamptz not null default now()
);
create index itineraries_creator on itineraries (creator_id);

-- ---------------------------------------------------------------- empresa
create table businesses (
  id uuid primary key default gen_random_uuid(),
  legal_name text, trade_name text not null,
  document jsonb, document_data jsonb,
  status business_status not null default 'draft',
  plan_key plan_key not null default 'business_free',
  stripe_customer_id text,
  timezone text not null default 'America/Sao_Paulo',
  created_by uuid not null references app_users(id),
  verified_at timestamptz,
  created_at timestamptz not null default now()
);
create index businesses_status on businesses (status);
create index businesses_doc on businesses ((document->>'value'));
alter table places add constraint places_verified_business_fk
  foreign key (verified_business_id) references businesses(id);

create table business_members (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  user_id uuid references app_users(id) on delete cascade,
  invited_email text,
  role business_role not null,
  status text not null check (status in ('invited','active','removed')),
  at timestamptz not null default now()
);
create index bm_business on business_members (business_id);
create index bm_user on business_members (user_id);

create table business_places (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  place_id uuid not null references places(id),
  status text not null check (status in ('verified','pending')),
  verified_at timestamptz
);
create index bp_business on business_places (business_id);
create index bp_place on business_places (place_id);

create table kyb_cases (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  place_id uuid not null references places(id),
  kind text not null check (kind in ('first','unit','dispute')),
  contact jsonb not null,
  steps jsonb not null default '{}',
  risk_flags text[] not null default '{}',
  status text not null default 'open' check (status in ('open','approved','rejected','needs_info')),
  created_at timestamptz not null default now()
);
create index kyb_status on kyb_cases (status);
create index kyb_place on kyb_cases (place_id);
create index kyb_business on kyb_cases (business_id);

create table kyb_documents (
  id uuid primary key default gen_random_uuid(),
  kyb_case_id uuid not null references kyb_cases(id) on delete cascade,
  file_path text not null, kind text not null,
  uploaded_at timestamptz not null default now()
);
create index kyb_docs_case on kyb_documents (kyb_case_id);

create table place_profiles (
  place_id uuid primary key references places(id) on delete cascade,
  business_id uuid not null references businesses(id) on delete cascade,
  description text, photo_paths text[] not null default '{}',
  amenities text[] not null default '{}',
  updated_at timestamptz not null default now()
);

create table promotions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  place_ids uuid[] not null default '{}',
  type promotion_type not null,
  title text not null, description text, terms text,
  percent_off int, amount_off_cents int, code text, image_path text,
  starts_at timestamptz not null, ends_at timestamptz not null,
  timezone text not null default 'America/Sao_Paulo',
  recurrence jsonb,
  max_redemptions int,
  status promotion_status not null default 'draft',
  moderation jsonb,
  created_by uuid not null references app_users(id),
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index promo_business on promotions (business_id);
create index promo_status_start on promotions (status, starts_at);
create index promo_status_end on promotions (status, ends_at);

-- ---------------------------------------------------------------- cobrança
create table subscriptions (
  id uuid primary key default gen_random_uuid(),
  owner_type text not null check (owner_type in ('creator','business')),
  owner_id uuid not null,
  stripe_customer_id text, stripe_subscription_id text unique,
  plan_key plan_key not null, period billing_period not null,
  status subscription_status not null,
  trial_ends_at timestamptz, current_period_end timestamptz,
  cancel_at_period_end boolean not null default false
);
create index subs_owner on subscriptions (owner_type, owner_id);

create table stripe_events (
  event_id text primary key, type text not null,
  processed_at timestamptz not null default now()
);

create table usage_counters (
  owner_id uuid not null, key text not null, period text not null,
  value int not null default 0,
  primary key (owner_id, key, period)
);

-- ---------------------------------------------------------------- apoio
create table notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app_users(id) on delete cascade,
  kind text not null, payload jsonb not null default '{}',
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notif_user on notifications (user_id, created_at desc);

create table email_log (
  id bigint generated always as identity primary key,
  to_email text not null, template text not null, provider text not null,
  provider_id text, status text not null, error text,
  at timestamptz not null default now()
);

create table reports (
  id uuid primary key default gen_random_uuid(),
  target_type text not null check (target_type in ('visit','promotion','asset','place')),
  target_id uuid not null,
  by_user_id uuid references app_users(id) on delete set null,
  reason text not null,
  status text not null default 'open',
  at timestamptz not null default now()
);
create index reports_target on reports (target_type, target_id);
create index reports_status on reports (status);

create table audit_log (
  id bigint generated always as identity primary key,
  actor_user_id uuid, action text not null,
  target_type text, target_id text, data jsonb,
  at timestamptz not null default now()
);
create index audit_target on audit_log (target_type, target_id);

create table exports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app_users(id) on delete cascade,
  file_path text, status text not null default 'queued',
  expires_at timestamptz
);

create table rate_limits (
  bucket text not null, subject text not null,
  window_start timestamptz not null, hits int not null default 0,
  primary key (bucket, subject, window_start)
);

-- ---------------------------------------------------------------- auth: cria app_users
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into app_users (id, email, name, avatar_path)
  values (new.id, new.email,
          coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name'),
          null)
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();

-- ---------------------------------------------------------------- filas (7.0)
select pgmq.create(q) from unnest(array['ingest','extract','geo','snapshot','email']) q;

-- ---------------------------------------------------------------- RLS
alter table app_users enable row level security;
alter table consents enable row level security;
alter table waitlist enable row level security;
alter table plans enable row level security;
alter table settings enable row level security;
alter table creators enable row level security;
alter table slug_redirects enable row level security;
alter table social_connections enable row level security;
alter table oauth_states enable row level security;
alter table import_runs enable row level security;
alter table posts enable row level security;
alter table places enable row level security;
alter table place_field_sources enable row level security;
alter table place_edits enable row level security;
alter table place_edit_suggestions enable row level security;
alter table place_closure_reports enable row level security;
alter table geocode_cache enable row level security;
alter table mentions enable row level security;
alter table handle_verdicts enable row level security;
alter table ig_profile_cache enable row level security;
alter table creator_places enable row level security;
alter table visits enable row level security;
alter table itineraries enable row level security;
alter table businesses enable row level security;
alter table business_members enable row level security;
alter table business_places enable row level security;
alter table kyb_cases enable row level security;
alter table kyb_documents enable row level security;
alter table place_profiles enable row level security;
alter table promotions enable row level security;
alter table subscriptions enable row level security;
alter table stripe_events enable row level security;
alter table usage_counters enable row level security;
alter table notifications enable row level security;
alter table email_log enable row level security;
alter table reports enable row level security;
alter table audit_log enable row level security;
alter table exports enable row level security;
alter table rate_limits enable row level security;

-- Sem política = sem acesso para anon/authenticated (service_role ignora RLS).
-- Leitura do próprio dado:
create policy app_users_self on app_users for select using (id = auth.uid() or is_admin());
create policy consents_self on consents for select using (user_id = auth.uid());
create policy plans_read on plans for select using (active);

create policy creators_self on creators for select using (user_id = auth.uid() or is_admin());
create policy import_runs_own on import_runs for select using (creator_id = my_creator_id() or is_admin());
create policy posts_own on posts for select using (creator_id = my_creator_id() or is_admin());
create policy mentions_own on mentions for select using (creator_id = my_creator_id() or is_admin());
create policy cp_own on creator_places for select using (creator_id = my_creator_id() or is_admin());
create policy visits_own on visits for select using (creator_id = my_creator_id() or is_admin());
create policy itineraries_own on itineraries for select using (creator_id = my_creator_id() or is_admin());
create policy social_own on social_connections for select
  using ((owner_type = 'creator' and owner_id = my_creator_id()) or is_admin());
create policy usage_own on usage_counters for select using (owner_id = my_creator_id() or is_admin());
create policy subs_own on subscriptions for select
  using ((owner_type = 'creator' and owner_id = my_creator_id()) or is_admin());
create policy notif_own on notifications for select using (user_id = auth.uid());
create policy exports_own on exports for select using (user_id = auth.uid());

-- Lugares aprovados por algum creator ou verificados são públicos (o mapa lê o snapshot, mas o perfil do lugar usa isso).
create policy places_public on places for select
  using (status in ('verified','unverified') and merged_into is null);

-- Admin lê o que precisa moderar.
create policy waitlist_admin on waitlist for select using (is_admin());
create policy settings_admin on settings for select using (is_admin());
create policy reports_admin on reports for select using (is_admin());
create policy audit_admin on audit_log for select using (is_admin());
create policy verdicts_admin on handle_verdicts for select using (is_admin());
create policy place_edits_admin on place_edits for select using (is_admin());
create policy kyb_admin on kyb_cases for select using (is_admin());

-- Realtime só nas tabelas que a tela acompanha.
alter publication supabase_realtime add table import_runs, creator_places, notifications;

-- Revoga escrita direta: tudo muda por RPC/Edge Function.
revoke insert, update, delete on all tables in schema public from anon, authenticated;
revoke all on all tables in schema public from anon;
grant select on plans to anon;
grant select on places to anon;
