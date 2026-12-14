/**
 * Migration 5: restaurant menu (optional; Settings > Stock & menu). Dishes are
 * items with a recipe of ingredients; ingredients are items kept in stock but
 * not sold. Defaults keep every existing item exactly as it was (sold, no recipe).
 */
export const MENU_COLUMNS: Array<[table: string, column: string, definition: string]> = [
  // 0 = an ingredient: kept in stock, never offered on bills (while the menu is on).
  ['items', 'sellable', 'INTEGER NOT NULL DEFAULT 1'],
  // 1 = a dish on the menu (it may have a recipe).
  ['items', 'menu', 'INTEGER NOT NULL DEFAULT 0'],
];

export const MENU_SCHEMA = /* sql */ `
-- What goes into one unit (plate, portion ...) of a dish.
CREATE TABLE IF NOT EXISTS recipe_items (
  id INTEGER PRIMARY KEY,
  dish_id INTEGER NOT NULL REFERENCES items (id) ON DELETE CASCADE,
  line_no INTEGER NOT NULL,
  ingredient_id INTEGER NOT NULL REFERENCES items (id),
  qty REAL NOT NULL CHECK (qty > 0),
  unit TEXT NOT NULL,             -- as written in the recipe (g, kg, ml, ltr, pcs ...), converted to the ingredient's unit
  note TEXT
);
CREATE INDEX IF NOT EXISTS idx_recipe_dish ON recipe_items (dish_id);
CREATE INDEX IF NOT EXISTS idx_recipe_ingredient ON recipe_items (ingredient_id);
`;

/**
 * Migration 10: restaurant stock in depth.
 * - Sub-recipes (items.prep = 1): a prepared item such as a marinade or a dressing, with its own recipe for
 *   one batch (items.yield_qty of its unit). Dishes (and other sub-recipes) use it like an ingredient; selling
 *   the dish takes the sub-recipe's ingredients out of stock. A sub-recipe is neither sold nor stocked.
 * - Ingredient mapping (items.stock_item_id / stock_factor): a purchase item (a brand, a pack size) that is
 *   stock of a common ingredient: 1 unit of it = stock_factor units of the ingredient.
 * - Packaging (items.packaging = 1): containers, lids, carry bags ... kept in stock; a dish lists what it
 *   uses (always, or only for parcel / dine-in), and an order can add its own (a carry bag per parcel).
 * - Bills record whether the order was dine-in or parcel (the price is the same; packaging differs).
 */
export const RESTAURANT_COLUMNS: Array<[table: string, column: string, definition: string]> = [
  ['items', 'prep', 'INTEGER NOT NULL DEFAULT 0'],
  ['items', 'yield_qty', 'REAL'],
  ['items', 'packaging', 'INTEGER NOT NULL DEFAULT 0'],
  ['items', 'stock_item_id', 'INTEGER REFERENCES items (id)'],
  ['items', 'stock_factor', 'REAL'],
  ['bills', 'order_type', "TEXT CHECK (order_type IN ('dine_in', 'parcel'))"],
];

export const RESTAURANT_SCHEMA = /* sql */ `
-- Packaging a dish uses for one unit sold: always, or only for parcel / dine-in orders.
CREATE TABLE IF NOT EXISTS dish_packaging (
  id INTEGER PRIMARY KEY,
  dish_id INTEGER NOT NULL REFERENCES items (id) ON DELETE CASCADE,
  line_no INTEGER NOT NULL,
  item_id INTEGER NOT NULL REFERENCES items (id),
  qty REAL NOT NULL CHECK (qty > 0),
  applies TEXT NOT NULL DEFAULT 'always' CHECK (applies IN ('always', 'parcel', 'dine_in'))
);
CREATE INDEX IF NOT EXISTS idx_dish_packaging_dish ON dish_packaging (dish_id);
-- Packaging used once per order (for example one carry bag per parcel order).
CREATE TABLE IF NOT EXISTS order_packaging (
  id INTEGER PRIMARY KEY,
  line_no INTEGER NOT NULL,
  item_id INTEGER NOT NULL REFERENCES items (id),
  qty REAL NOT NULL CHECK (qty > 0),
  applies TEXT NOT NULL DEFAULT 'parcel' CHECK (applies IN ('always', 'parcel', 'dine_in'))
);
CREATE INDEX IF NOT EXISTS idx_items_stock_item ON items (stock_item_id);
`;
