-- Users, staff roles and entitlements as data. docs/database.md §3.4.

create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  institution  text,
  country_code char(2) check (country_code ~ '^[A-Z]{2}$'),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- Ordinary users have no row here.
create table public.user_roles (
  user_id    uuid not null references auth.users (id) on delete cascade,
  role       public.staff_role not null,
  granted_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (user_id, role)
);

create table public.plans (
  id         uuid primary key default gen_random_uuid(),
  slug       text not null unique check (slug ~ '^[a-z0-9_]+$'),  -- free, premium_monthly, ...
  name       text not null,
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- The free plan has no rows for paper generation: there is nothing to count.
create table public.plan_features (
  plan_id     uuid not null references public.plans (id) on delete cascade,
  feature_key text not null check (feature_key ~ '^[a-z]+(\.[a-z_]+)+$'),
  limit_value int check (limit_value >= 0),  -- null = no numeric limit
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (plan_id, feature_key)
);

-- Written only by the server (service role) or admins.
create table public.subscriptions (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null references auth.users (id) on delete cascade,
  plan_id              uuid not null references public.plans (id) on delete restrict,
  status               public.subscription_status not null,
  current_period_start timestamptz,
  current_period_end   timestamptz,
  provider             text not null default 'manual' check (provider ~ '^[a-z_]+$'),  -- manual now; stripe later
  provider_ref         text,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint subscriptions_period_check check (current_period_start <= current_period_end),
  constraint subscriptions_provider_ref_key unique (provider, provider_ref)
);

create table public.entitlement_overrides (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  feature_key text not null check (feature_key ~ '^[a-z]+(\.[a-z_]+)+$'),
  granted     boolean not null default true,   -- false = explicit revoke
  limit_value int check (limit_value >= 0),
  expires_at  timestamptz,
  reason      text,
  granted_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
