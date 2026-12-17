CREATE TABLE IF NOT EXISTS social_accounts (
  tenant text NOT NULL, platform text NOT NULL, id text NOT NULL,
  name text NOT NULL, page_id text NOT NULL, token text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}', status text NOT NULL DEFAULT 'connected',
  updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (tenant, platform, id)
);
CREATE TABLE IF NOT EXISTS social_posts (
  tenant text NOT NULL, platform text NOT NULL, account text NOT NULL, id text NOT NULL,
  data jsonb NOT NULL, published_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant, platform, account, id)
);
CREATE TABLE IF NOT EXISTS social_comments (
  tenant text NOT NULL, platform text NOT NULL, account text NOT NULL, id text NOT NULL,
  post_id text NOT NULL, data jsonb NOT NULL, replied boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL, PRIMARY KEY (tenant, platform, account, id)
);
CREATE TABLE IF NOT EXISTS social_conversations (
  tenant text NOT NULL, platform text NOT NULL, account text NOT NULL, id text NOT NULL,
  recipient text, data jsonb NOT NULL DEFAULT '{}', last_incoming timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (tenant, platform, account, id)
);
CREATE TABLE IF NOT EXISTS social_messages (
  tenant text NOT NULL, platform text NOT NULL, account text NOT NULL, conversation text NOT NULL,
  id text NOT NULL, data jsonb NOT NULL, created_at timestamptz NOT NULL,
  PRIMARY KEY (tenant, platform, account, conversation, id)
);
CREATE TABLE IF NOT EXISTS social_jobs (
  id text PRIMARY KEY, tenant text NOT NULL, kind text NOT NULL, payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending', attempts integer NOT NULL DEFAULT 0,
  available_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  error text
);
CREATE INDEX IF NOT EXISTS social_jobs_ready ON social_jobs(status, available_at);
CREATE INDEX IF NOT EXISTS social_posts_date ON social_posts(tenant, published_at DESC);
CREATE INDEX IF NOT EXISTS social_comments_date ON social_comments(tenant, created_at DESC);
CREATE INDEX IF NOT EXISTS social_inbox_date ON social_conversations(tenant, updated_at DESC);
CREATE TABLE IF NOT EXISTS social_notifications (
  tenant text NOT NULL, platform text NOT NULL, account text NOT NULL, id text NOT NULL,
  data jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant, platform, account, id)
);
CREATE TABLE IF NOT EXISTS social_audit (
  id bigserial PRIMARY KEY, tenant text NOT NULL, actor text NOT NULL, action text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now()
);
