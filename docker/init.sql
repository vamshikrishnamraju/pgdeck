-- PgDeck Demo Database Seed
-- Rich multi-schema PostgreSQL 16 database exercising every workbench feature:
-- tables, views, materialized views, enums, sequences, indexes, functions, triggers, JSONB, arrays, comments

CREATE SCHEMA IF NOT EXISTS analytics;
CREATE SCHEMA IF NOT EXISTS audit;

-- Custom enum types
CREATE TYPE public.user_role AS ENUM ('owner', 'admin', 'engineer', 'analyst', 'viewer');
CREATE TYPE public.order_status AS ENUM ('pending', 'paid', 'processing', 'shipped', 'delivered', 'cancelled');
CREATE TYPE public.ticket_priority AS ENUM ('low', 'medium', 'high', 'critical');

-- Sequences
CREATE SEQUENCE IF NOT EXISTS public.invoice_number_seq START WITH 10001 INCREMENT BY 1;

-- Organizations
CREATE TABLE public.organizations (
  id SERIAL PRIMARY KEY,
  name VARCHAR(120) NOT NULL UNIQUE,
  slug VARCHAR(80) NOT NULL UNIQUE,
  plan VARCHAR(32) NOT NULL DEFAULT 'pro' CHECK (plan IN ('free', 'starter', 'pro', 'enterprise')),
  mrr_cents INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
COMMENT ON TABLE public.organizations IS 'Customer tenant organizations on the platform';

-- Users
CREATE TABLE public.users (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  email VARCHAR(255) NOT NULL UNIQUE,
  full_name VARCHAR(140) NOT NULL,
  role public.user_role NOT NULL DEFAULT 'engineer',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  tags TEXT[] NOT NULL DEFAULT '{}',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
COMMENT ON TABLE public.users IS 'Platform users scoped to organizations';
CREATE INDEX idx_users_org_id ON public.users(org_id);
CREATE INDEX idx_users_role ON public.users(role);
CREATE INDEX idx_users_metadata_gin ON public.users USING GIN(metadata);

-- Products
CREATE TABLE public.products (
  id SERIAL PRIMARY KEY,
  sku VARCHAR(40) NOT NULL UNIQUE,
  name VARCHAR(160) NOT NULL,
  category VARCHAR(60) NOT NULL,
  price NUMERIC(10, 2) NOT NULL CHECK (price >= 0),
  stock_qty INTEGER NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  specs JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
COMMENT ON TABLE public.products IS 'Product catalog with inventory and JSON specs';
CREATE INDEX idx_products_category ON public.products(category);

-- Orders
CREATE TABLE public.orders (
  id SERIAL PRIMARY KEY,
  invoice_no VARCHAR(32) NOT NULL UNIQUE DEFAULT ('INV-' || nextval('public.invoice_number_seq')),
  org_id INTEGER NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  user_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  status public.order_status NOT NULL DEFAULT 'pending',
  total_amount NUMERIC(12, 2) NOT NULL CHECK (total_amount >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  notes TEXT,
  placed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_orders_org_status ON public.orders(org_id, status);
CREATE INDEX idx_orders_placed_at ON public.orders(placed_at DESC);

-- Order items (composite PK test case!)
CREATE TABLE public.order_items (
  order_id INTEGER NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(10, 2) NOT NULL CHECK (unit_price >= 0),
  PRIMARY KEY (order_id, product_id)
);

-- Support tickets
CREATE TABLE public.support_tickets (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  assignee_id INTEGER REFERENCES public.users(id) ON DELETE SET NULL,
  title VARCHAR(200) NOT NULL,
  priority public.ticket_priority NOT NULL DEFAULT 'medium',
  is_resolved BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

-- Audit log table
CREATE TABLE audit.event_log (
  id BIGSERIAL PRIMARY KEY,
  entity_type VARCHAR(60) NOT NULL,
  entity_id TEXT NOT NULL,
  action VARCHAR(20) NOT NULL,
  actor_email VARCHAR(255),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_event_log_entity ON audit.event_log(entity_type, occurred_at DESC);

-- Functions & triggers
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.calculate_order_margin(p_order_id INTEGER, p_cost_ratio NUMERIC DEFAULT 0.62)
RETURNS NUMERIC
LANGUAGE sql
STABLE
AS $$
  SELECT ROUND(total_amount * (1 - p_cost_ratio), 2)
  FROM public.orders
  WHERE id = p_order_id;
$$;

CREATE TRIGGER trg_organizations_updated_at
  BEFORE UPDATE ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TRIGGER trg_orders_updated_at
  BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Audit trigger on orders
CREATE OR REPLACE FUNCTION audit.log_order_change()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  INSERT INTO audit.event_log (entity_type, entity_id, action, payload)
  VALUES (
    'orders',
    COALESCE(NEW.id, OLD.id)::text,
    TG_OP,
    jsonb_build_object(
      'old_status', CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN OLD.status::text ELSE NULL END,
      'new_status', CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN NEW.status::text ELSE NULL END,
      'total_amount', COALESCE(NEW.total_amount, OLD.total_amount)
    )
  );
  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER trg_orders_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION audit.log_order_change();

-- Views
CREATE OR REPLACE VIEW public.v_active_users AS
SELECT
  u.id,
  u.full_name,
  u.email,
  u.role,
  o.name AS organization,
  o.plan,
  u.last_login_at,
  u.created_at
FROM public.users u
JOIN public.organizations o ON o.id = u.org_id
WHERE u.is_active = TRUE;

CREATE OR REPLACE VIEW analytics.v_order_summary_by_org AS
SELECT
  o.id AS org_id,
  o.name AS organization,
  o.plan,
  COUNT(ord.id)::INTEGER AS total_orders,
  COALESCE(SUM(ord.total_amount), 0)::NUMERIC(12, 2) AS gross_revenue,
  COALESCE(ROUND(AVG(ord.total_amount), 2), 0)::NUMERIC(12, 2) AS avg_order_value,
  MAX(ord.placed_at) AS last_order_at
FROM public.organizations o
LEFT JOIN public.orders ord ON ord.org_id = o.id AND ord.status <> 'cancelled'
GROUP BY o.id, o.name, o.plan
ORDER BY gross_revenue DESC;

-- Materialized view
CREATE MATERIALIZED VIEW analytics.mv_daily_revenue AS
SELECT
  date_trunc('day', placed_at)::date AS revenue_date,
  status,
  COUNT(*)::INTEGER AS order_count,
  SUM(total_amount)::NUMERIC(12, 2) AS total_revenue
FROM public.orders
GROUP BY 1, 2
ORDER BY 1 DESC;
CREATE INDEX idx_mv_daily_revenue_date ON analytics.mv_daily_revenue(revenue_date);

-- Seed Organizations
INSERT INTO public.organizations (name, slug, plan, mrr_cents, settings) VALUES
  ('Northstar Systems', 'northstar', 'enterprise', 480000, '{"region":"us-west-2","sso":true,"retention_days":365}'),
  ('Helios Labs', 'helios-labs', 'pro', 120000, '{"region":"eu-central-1","sso":true,"retention_days":180}'),
  ('Meridian Cloud', 'meridian', 'pro', 95000, '{"region":"ap-south-1","sso":false,"retention_days":90}'),
  ('Cobalt Robotics', 'cobalt-robotics', 'enterprise', 620000, '{"region":"us-east-1","sso":true,"retention_days":730}'),
  ('Verve Commerce', 'verve', 'starter', 29000, '{"region":"eu-west-1","sso":false,"retention_days":30}'),
  ('Kestrel Data', 'kestrel', 'free', 0, '{"region":"us-west-1","sso":false,"retention_days":14}'),
  ('Aether Logistics', 'aether', 'pro', 145000, '{"region":"ap-northeast-1","sso":true,"retention_days":180}'),
  ('Boreal Energy', 'boreal', 'enterprise', 540000, '{"region":"ca-central-1","sso":true,"retention_days":365}');

-- Seed 45 Users across organizations
INSERT INTO public.users (org_id, email, full_name, role, is_active, tags, metadata, last_login_at, created_at)
SELECT
  ((g - 1) % 8) + 1,
  'user' || g || '@' || (ARRAY['northstar.io','helios.dev','meridian.co','cobalt.ai','verve.shop','kestrel.data','aether.log','boreal.energy'])[((g - 1) % 8) + 1],
  (ARRAY['Aarav','Maya','Liam','Sophia','Noah','Ananya','Lucas','Elena','Ethan','Priya','Mateo','Chloe','Daniel','Zara','Owen'])[((g - 1) % 15) + 1]
    || ' ' ||
  (ARRAY['Sharma','Patel','Rivera','Chen','Kowalski','Nair','Brooks','Moreau','Kim','Okafor','Singh','Bennett'])[((g * 3) % 12) + 1],
  (ARRAY['owner','admin','engineer','engineer','analyst','viewer'])[((g - 1) % 6) + 1]::public.user_role,
  (g % 9 <> 0),
  ARRAY[(ARRAY['platform','data','backend','ops','security'])[((g - 1) % 5) + 1], CASE WHEN g % 2 = 0 THEN 'oncall' ELSE 'core' END],
  jsonb_build_object('timezone', (ARRAY['UTC','America/Los_Angeles','Europe/Berlin','Asia/Kolkata','Asia/Tokyo'])[((g - 1) % 5) + 1], 'mfa', (g % 3 <> 0), 'desk', g * 2),
  NOW() - ((g * 3) || ' hours')::interval,
  NOW() - ((g * 4) || ' days')::interval
FROM generate_series(1, 45) AS g;

-- Seed 24 Products
INSERT INTO public.products (sku, name, category, price, stock_qty, is_published, specs)
SELECT
  'PG-' || lpad(g::text, 4, '0'),
  (ARRAY['Compute Node','NVMe Volume','Read Replica','Edge Gateway','Audit Vault','Metrics Agent','Query Router','Backup Pack'])[((g - 1) % 8) + 1] || ' Tier ' || ((g - 1) / 8 + 1),
  (ARRAY['Infrastructure','Storage','Networking','Observability','Security'])[((g - 1) % 5) + 1],
  (49.00 + g * 27.50)::numeric(10, 2),
  (15 + (g * 7) % 180),
  (g % 11 <> 0),
  jsonb_build_object('vcpu', (g % 4 + 1) * 4, 'ram_gb', (g % 4 + 1) * 16, 'ha', g % 2 = 0)
FROM generate_series(1, 24) AS g;

-- Seed 80 Orders
INSERT INTO public.orders (org_id, user_id, status, total_amount, currency, notes, placed_at)
SELECT
  ((g - 1) % 8) + 1,
  ((g - 1) % 45) + 1,
  (ARRAY['pending','paid','processing','shipped','delivered','delivered','cancelled'])[((g - 1) % 7) + 1]::public.order_status,
  (120.00 + (g * 89.25) % 4200)::numeric(12, 2),
  (ARRAY['USD','USD','EUR','USD','GBP'])[((g - 1) % 5) + 1],
  CASE WHEN g % 4 = 0 THEN 'Priority provisioning requested' WHEN g % 5 = 0 THEN 'Annual renewal credit applied' ELSE NULL END,
  NOW() - ((g * 9) || ' hours')::interval
FROM generate_series(1, 80) AS g;

-- Seed Order Items
INSERT INTO public.order_items (order_id, product_id, quantity, unit_price)
SELECT
  ord.id,
  ((ord.id + k * 3 - 1) % 24) + 1,
  ((ord.id + k) % 4) + 1,
  p.price
FROM public.orders ord
CROSS JOIN generate_series(1, 2) AS k
JOIN public.products p ON p.id = (((ord.id + k * 3 - 1) % 24) + 1)
ON CONFLICT DO NOTHING;

-- Seed 30 Support Tickets
INSERT INTO public.support_tickets (org_id, assignee_id, title, priority, is_resolved, created_at, resolved_at)
SELECT
  ((g - 1) % 8) + 1,
  CASE WHEN g % 5 = 0 THEN NULL ELSE ((g * 2) % 45) + 1 END,
  (ARRAY[
    'Connection pool saturation alert',
    'Slow index scan on audit.event_log',
    'SSL certificate rotation check',
    'Read replica lag spike in EU region',
    'SSO SAML metadata refresh request',
    'Vacuum freeze window scheduling'
  ])[((g - 1) % 6) + 1] || ' #' || g,
  (ARRAY['low','medium','high','critical'])[((g - 1) % 4) + 1]::public.ticket_priority,
  (g % 3 = 0),
  NOW() - ((g * 5) || ' hours')::interval,
  CASE WHEN g % 3 = 0 THEN NOW() - ((g * 2) || ' hours')::interval ELSE NULL END
FROM generate_series(1, 30) AS g;

REFRESH MATERIALIZED VIEW analytics.mv_daily_revenue;
ANALYZE;
