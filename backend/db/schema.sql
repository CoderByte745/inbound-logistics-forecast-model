CREATE TABLE IF NOT EXISTS items (
  item TEXT PRIMARY KEY,
  supplier TEXT,
  department TEXT,
  dept_name TEXT,
  class_code TEXT,
  brand TEXT,
  split_qty REAL,
  inner_qty REAL,
  case_pack REAL,
  leadtime_days REAL,
  coo TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  ignored INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sales_weekly (
  item TEXT,
  week INTEGER,
  forecast_type TEXT,
  forecast_qty REAL,
  sales_qty REAL,
  asp REAL,
  pog_stores REAL,
  week_state TEXT,
  PRIMARY KEY (item, week)
);

CREATE TABLE IF NOT EXISTS item_accuracy (
  item TEXT PRIMARY KEY,
  ai_wape REAL,
  ai_bias REAL,
  current_wape REAL,
  current_bias REAL,
  sales_units REAL,
  ai_error_units REAL
);

CREATE TABLE IF NOT EXISTS forecasts (
  item TEXT,
  week INTEGER,
  horizon INTEGER,
  ai_qty REAL,
  current_qty REAL,
  override_qty REAL,
  final_qty REAL,
  forecast_type TEXT,
  PRIMARY KEY (item, week)
);

CREATE TABLE IF NOT EXISTS stock_weekly (
  item TEXT PRIMARY KEY,
  dc_qty REAL,
  source TEXT
);

CREATE TABLE IF NOT EXISTS arrivals (
  item TEXT,
  week INTEGER,
  qty REAL,
  kind TEXT,
  source TEXT,
  PRIMARY KEY (item, week, kind)
);

CREATE TABLE IF NOT EXISTS promotions (
  item TEXT,
  week_start INTEGER,
  week_end INTEGER,
  mechanic TEXT,
  promo_price REAL
);

CREATE TABLE IF NOT EXISTS safety_minimums (
  item TEXT PRIMARY KEY,
  min_weeks REAL
);

CREATE TABLE IF NOT EXISTS suppliers (
  supplier TEXT PRIMARY KEY,
  review_weeks INTEGER,
  recommended_weeks INTEGER,
  mov_hkd REAL,
  moq_cases INTEGER,
  needs_purchase_cost INTEGER
);

CREATE TABLE IF NOT EXISTS order_rules (
  item TEXT,
  supplier TEXT,
  brand TEXT,
  rule_type TEXT,
  value TEXT,
  remark TEXT
);

CREATE TABLE IF NOT EXISTS item_plans (
  item TEXT PRIMARY KEY,
  supplier TEXT,
  status TEXT,
  safety_units REAL,
  ai_safety_units REAL,
  min_safety_units REAL,
  order_by_week INTEGER,
  recommended_cases INTEGER,
  units_needed INTEGER,
  signs TEXT,
  explanation TEXT
);

CREATE TABLE IF NOT EXISTS item_decisions (
  item TEXT PRIMARY KEY,
  final_cases INTEGER,
  reason TEXT,
  approved INTEGER,
  version INTEGER
);

CREATE TABLE IF NOT EXISTS purchase_orders (
  po_id TEXT PRIMARY KEY,
  supplier TEXT,
  week INTEGER,
  status TEXT,
  payload TEXT
);

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT
);
