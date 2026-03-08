create extension if not exists pgcrypto;

create table if not exists businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  niche text not null,
  google_review_url text not null,
  created_at timestamptz not null default now()
);

create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  auth_user_id uuid not null unique,
  email text not null unique,
  full_name text not null,
  created_at timestamptz not null default now()
);

create table if not exists customers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  name text not null,
  channel text not null check (channel in ('sms', 'email')),
  contact text not null,
  service text not null,
  created_at timestamptz not null default now()
);

create table if not exists review_requests (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  customer_id uuid not null references customers(id) on delete cascade,
  public_token text not null unique,
  public_token_expires_at timestamptz not null,
  public_token_revoked_at timestamptz,
  message text not null,
  status text not null default 'sent',
  delivery_status text not null default 'mock',
  delivery_error text,
  delivery_external_id text,
  rating integer check (rating between 1 and 5),
  feedback text,
  route text check (route in ('public', 'private')),
  created_at timestamptz not null default now(),
  submitted_at timestamptz
);

create table if not exists feedback_events (
  id uuid primary key default gen_random_uuid(),
  review_request_id uuid not null references review_requests(id) on delete cascade,
  business_id uuid not null references businesses(id) on delete cascade,
  customer_id uuid not null references customers(id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  feedback text not null default '',
  route text not null check (route in ('public', 'private')),
  created_at timestamptz not null default now()
);

create index if not exists idx_users_business_id on users(business_id);
create index if not exists idx_users_auth_user_id on users(auth_user_id);
create index if not exists idx_customers_business_id on customers(business_id);
create index if not exists idx_review_requests_business_id on review_requests(business_id);
create index if not exists idx_review_requests_public_token on review_requests(public_token);
create index if not exists idx_feedback_events_business_id on feedback_events(business_id);
