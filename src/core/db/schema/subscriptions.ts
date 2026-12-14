/**
 * Subscriptions (database version 11): meal / juice passes sold for a number of days.
 *
 * - sub_plans: what is sold (Meal Pass 30 days ₹4,500, Breakfast + Lunch), with its menu;
 * - sub_plan_menu: the plan's menu, one row per dish of a meal, by service day (day 1, 2 … of the
 *   pass) or by weekday (the same menu every Monday …);
 * - subscriptions: a pass sold to a customer, with its dates and the bill that charged it;
 * - sub_meals / sub_meal_items: every meal of a sold pass, copied from the plan menu when sold and
 *   editable afterwards; serving a meal takes its dishes' recipes out of stock.
 */
export const SUBSCRIPTIONS_SCHEMA = `
CREATE TABLE IF NOT EXISTS sub_plans (
  id INTEGER PRIMARY KEY,
  item_id INTEGER NOT NULL REFERENCES items (id),  -- the plan as billed (not offered on the billing screen)
  name TEXT NOT NULL,
  category TEXT NOT NULL,                   -- Meal Pass, Juice Pass, Chicken Pass …
  duration_days INTEGER NOT NULL CHECK (duration_days BETWEEN 1 AND 366),  -- service days
  price INTEGER NOT NULL CHECK (price >= 0),
  gst_rate REAL,
  hsn TEXT,
  meals TEXT NOT NULL,                      -- JSON array of meal names, in serving order
  menu_by TEXT NOT NULL DEFAULT 'day' CHECK (menu_by IN ('day', 'weekday')),
  skip_weekdays TEXT NOT NULL DEFAULT '[]', -- JSON array of weekdays (0 = Sunday) with no service
  order_type TEXT NOT NULL DEFAULT 'parcel' CHECK (order_type IN ('dine_in', 'parcel')),
  description TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_sub_plans_name ON sub_plans (name COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS sub_plan_menu (
  plan_id INTEGER NOT NULL REFERENCES sub_plans (id) ON DELETE CASCADE,
  slot INTEGER NOT NULL,                    -- service day 1 … duration (menu_by day) or weekday 0 … 6
  meal TEXT NOT NULL,
  line_no INTEGER NOT NULL,
  item_id INTEGER NOT NULL REFERENCES items (id),
  qty REAL NOT NULL CHECK (qty > 0),
  PRIMARY KEY (plan_id, slot, meal, line_no)
);
CREATE INDEX IF NOT EXISTS idx_sub_plan_menu_item ON sub_plan_menu (item_id);

CREATE TABLE IF NOT EXISTS subscriptions (
  id INTEGER PRIMARY KEY,
  sub_no TEXT NOT NULL UNIQUE,
  seq INTEGER NOT NULL,
  fy_start TEXT NOT NULL,
  plan_id INTEGER REFERENCES sub_plans (id),
  plan_name TEXT NOT NULL,
  category TEXT NOT NULL,
  customer_id INTEGER NOT NULL REFERENCES customers (id),
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  duration_days INTEGER NOT NULL,
  meals TEXT NOT NULL,
  skip_weekdays TEXT NOT NULL DEFAULT '[]',
  order_type TEXT NOT NULL DEFAULT 'parcel',
  price INTEGER NOT NULL,
  bill_id INTEGER REFERENCES bills (id),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
  notes TEXT,
  created_by INTEGER,
  created_at TEXT NOT NULL,
  updated_by INTEGER,
  updated_at TEXT,
  cancelled_by INTEGER,
  cancelled_at TEXT,
  cancel_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_subscriptions_customer ON subscriptions (customer_id);
CREATE INDEX IF NOT EXISTS idx_subscriptions_dates ON subscriptions (start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_subscriptions_bill ON subscriptions (bill_id);

CREATE TABLE IF NOT EXISTS sub_meals (
  id INTEGER PRIMARY KEY,
  subscription_id INTEGER NOT NULL REFERENCES subscriptions (id) ON DELETE CASCADE,
  day_no INTEGER NOT NULL,                  -- service day 1 … duration
  date TEXT NOT NULL,
  meal TEXT NOT NULL,
  meal_no INTEGER NOT NULL,                 -- order of the meal in the day
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'served', 'skipped', 'cancelled')),
  served_at TEXT,
  served_by INTEGER,
  note TEXT
);
CREATE INDEX IF NOT EXISTS idx_sub_meals_sub ON sub_meals (subscription_id, date, meal_no);
CREATE INDEX IF NOT EXISTS idx_sub_meals_date ON sub_meals (date, status);

CREATE TABLE IF NOT EXISTS sub_meal_items (
  meal_id INTEGER NOT NULL REFERENCES sub_meals (id) ON DELETE CASCADE,
  line_no INTEGER NOT NULL,
  item_id INTEGER REFERENCES items (id),
  item_name TEXT NOT NULL,
  qty REAL NOT NULL CHECK (qty > 0),
  PRIMARY KEY (meal_id, line_no)
);
CREATE INDEX IF NOT EXISTS idx_sub_meal_items_item ON sub_meal_items (item_id);
`;

/** Payments received later against a subscription (the first one is on its bill). */
export const SUBSCRIPTION_COLUMNS: Array<[table: string, column: string, definition: string]> = [['customer_receipts', 'subscription_id', 'INTEGER REFERENCES subscriptions (id)']];
export const SUBSCRIPTION_INDEXES = `CREATE INDEX IF NOT EXISTS idx_receipts_subscription ON customer_receipts (subscription_id);`;
