/**
 * Restaurant menu (optional; Settings > Stock & menu): dishes with a recipe of
 * ingredients.
 *
 * A dish is an item (items.menu = 1) that is sold on bills; its recipe lists what
 * goes into one unit (plate, portion ...) of it. Ingredients are items kept in
 * stock but not sold (items.sellable = 0): the billing screen does not offer them
 * while the menu is on. With stock tracking on, a bill that sells a dish takes the
 * recipe's ingredients out of stock (qty sold x recipe quantity, converted to the
 * ingredient's unit: g -> kg, ml -> ltr). Sales returns of dishes do not put food
 * back into stock. The dish itself is not stocked.
 */
import type { Ctx } from '../../context';
import { assertCan, now, today } from '../../context';
import { fail } from '../../errors';
import { logActivity } from '../../audit';
import { getSection } from '../../settings';
import { convertQty } from '../../../shared/units';
import { formatQty } from '../../../shared/money';
import { formatDate as formatDateLabel } from '../../../shared/dates';
import type { ReportData, ReportRow } from '../../../shared/report';
import { createItem, getItem, updateItem, type Item } from '../items/service';
import { itemStocks, roundStockQty, stockEnabled, stockOnHand } from '../stock/valuation';
import type { MoveInput } from '../stock/service';

export function menuEnabled(ctx: Ctx): boolean {
  return getSection(ctx, 'menu').enabled === true;
}

function assertMenuOn(ctx: Ctx): void {
  if (!menuEnabled(ctx)) throw fail.validation('The restaurant menu is off. Turn it on in Settings > Stock & menu first.');
}

export interface RecipeLine {
  lineNo: number;
  ingredientId: number;
  ingredientName: string;
  /** The ingredient's own (stock) unit. */
  ingredientUnit: string;
  /** The line is a sub-recipe (its own ingredients come out of stock). */
  prep: boolean;
  qty: number;
  /** Unit written in the recipe. */
  unit: string;
  /** qty converted to the ingredient's unit. */
  qtyInStockUnit: number;
  /** Cost of this quantity at the ingredient's average cost (paise); null when no cost is known. */
  cost: number | null;
  note: string | null;
}

export type PackagingApplies = 'always' | 'parcel' | 'dine_in';
export type OrderType = 'dine_in' | 'parcel';

export interface PackagingLine {
  lineNo: number;
  itemId: number;
  itemName: string;
  unit: string;
  qty: number;
  applies: PackagingApplies;
  /** Cost of this quantity at the packaging's average cost (paise); null when no cost is known. */
  cost: number | null;
}

export interface Dish {
  item: Item;
  recipe: RecipeLine[];
  /** Packaging one unit of the dish uses (always, or only for parcel / dine-in orders). */
  packaging: PackagingLine[];
  /** Cost of one unit of the dish from its recipe (paise), of the ingredients that have a cost; null when none has. */
  recipeCost: number | null;
  /** Ingredients without a cost yet (never bought): the recipe cost leaves them out. */
  costMissing: string[];
  /** Recipe cost as % of the selling rate. */
  foodCostPct: number | null;
  /** Packaging cost of one unit for a dine-in and for a parcel order (paise), when every line has a cost. */
  packagingCost: { dineIn: number | null; parcel: number | null };
}

interface RecipeRow {
  dish_id: number;
  line_no: number;
  ingredient_id: number;
  qty: number;
  unit: string;
  note: string | null;
  name: string;
  item_unit: string;
  prep: number;
  yield_qty: number | null;
}

function recipeRows(ctx: Ctx, dishIds: number[]): RecipeRow[] {
  if (!dishIds.length) return [];
  return ctx.db.all<RecipeRow>(
    `SELECT r.dish_id, r.line_no, r.ingredient_id, r.qty, r.unit, r.note, i.name, i.unit AS item_unit, i.prep, i.yield_qty
       FROM recipe_items r JOIN items i ON i.id = r.ingredient_id
      WHERE r.dish_id IN (${[...new Set(dishIds)].map(Number).join(',')}) ORDER BY r.dish_id, r.line_no`,
  );
}

/** Sub-recipes may use other sub-recipes, this deep at most (and never themselves). */
const MAX_DEPTH = 6;

/**
 * Raw ingredients (and their quantities, in each ingredient's unit) that `units` of a recipe item use:
 * a dish (1 unit = one portion of its recipe) or a sub-recipe (its recipe makes yield_qty units).
 * Sub-recipes inside are opened up the same way.
 */
export class RecipeBook {
  private rows = new Map<number, RecipeRow[]>();
  private info = new Map<number, { prep: boolean; yieldQty: number | null }>();

  constructor(private readonly ctx: Ctx) {}

  private load(ids: number[]): void {
    const missing = ids.filter((id) => !this.rows.has(id));
    if (!missing.length) return;
    for (const id of missing) this.rows.set(id, []);
    for (const r of recipeRows(this.ctx, missing)) this.rows.get(r.dish_id)!.push(r);
    const sub = [...new Set(missing.flatMap((id) => this.rows.get(id)!.filter((r) => r.prep).map((r) => r.ingredient_id)))];
    for (const id of missing) {
      if (!this.info.has(id)) {
        const it = this.ctx.db.get<{ prep: number; yield_qty: number | null }>('SELECT prep, yield_qty FROM items WHERE id = ?', [id]);
        this.info.set(id, { prep: !!it?.prep, yieldQty: it?.yield_qty ?? null });
      }
    }
    if (sub.length) this.load(sub);
  }

  linesOf(id: number): RecipeRow[] {
    this.load([id]);
    return this.rows.get(id) ?? [];
  }

  /** Raw ingredient id -> quantity in its unit, for `units` of item `id` (a dish or a sub-recipe). */
  expand(id: number, units: number, depth = 0, out = new Map<number, number>()): Map<number, number> {
    this.load([id]);
    const info = this.info.get(id);
    const batches = info?.prep ? units / (info.yieldQty && info.yieldQty > 0 ? info.yieldQty : 1) : units;
    for (const r of this.rows.get(id) ?? []) {
      const per = convertQty(r.qty, r.unit, r.item_unit);
      if (per === null) continue;
      const qty = batches * per;
      if (r.prep && depth < MAX_DEPTH && r.ingredient_id !== id) this.expand(r.ingredient_id, qty, depth + 1, out);
      else if (!r.prep) out.set(r.ingredient_id, (out.get(r.ingredient_id) ?? 0) + qty);
    }
    return out;
  }

  /** True when the recipe of `id` uses `target` somewhere inside (directly or through sub-recipes). */
  uses(id: number, target: number, depth = 0): boolean {
    if (depth > MAX_DEPTH) return true;
    return this.linesOf(id).some((r) => r.ingredient_id === target || (r.prep && this.uses(r.ingredient_id, target, depth + 1)));
  }
}

/** Average cost per unit of these items (paise), null when unknown. */
function avgCosts(ctx: Ctx, ids: number[]): Map<number, number | null> {
  if (!ids.length) return new Map();
  return new Map(itemStocks(ctx, today(ctx), { itemIds: [...new Set(ids)], includeUntracked: true }).map((s) => [s.itemId, s.costKnown ? s.avgCost : null]));
}

/** Cost of `units` of a recipe item from its raw ingredients: { cost of those with a cost, missing names }. */
function recipeItemCost(ctx: Ctx, book: RecipeBook, id: number, units: number): { cost: number | null; missing: number[] } {
  const raw = book.expand(id, units);
  const costs = avgCosts(ctx, [...raw.keys()]);
  let total = 0;
  let known = 0;
  const missing: number[] = [];
  for (const [ingId, qty] of raw) {
    const c = costs.get(ingId);
    if (c === null || c === undefined) missing.push(ingId);
    else {
      total += qty * c;
      known++;
    }
  }
  return { cost: known ? Math.round(total) : null, missing };
}

interface PackagingRow {
  dish_id: number;
  line_no: number;
  item_id: number;
  qty: number;
  applies: PackagingApplies;
  name: string;
  unit: string;
}

function packagingRows(ctx: Ctx, dishIds: number[]): PackagingRow[] {
  if (!dishIds.length) return [];
  return ctx.db.all<PackagingRow>(
    `SELECT p.dish_id, p.line_no, p.item_id, p.qty, p.applies, i.name, i.unit FROM dish_packaging p JOIN items i ON i.id = p.item_id
      WHERE p.dish_id IN (${[...new Set(dishIds)].map(Number).join(',')}) ORDER BY p.dish_id, p.line_no`,
  );
}

function toDishes(ctx: Ctx, items: Item[]): Dish[] {
  const ids = items.map((i) => i.id);
  const rows = recipeRows(ctx, ids);
  const packs = packagingRows(ctx, ids);
  const book = new RecipeBook(ctx);
  const rawCosts = avgCosts(ctx, [...rows.filter((r) => !r.prep).map((r) => r.ingredient_id), ...packs.map((p) => p.item_id)]);
  const names = new Map<number, string>();
  return items.map((item) => {
    const recipe: RecipeLine[] = rows
      .filter((r) => r.dish_id === item.id)
      .map((r) => {
        const converted = convertQty(r.qty, r.unit, r.item_unit);
        const inUnit = converted ?? r.qty;
        let cost: number | null = null;
        if (converted !== null) {
          if (r.prep) {
            const c = recipeItemCost(ctx, book, r.ingredient_id, inUnit);
            cost = c.missing.length ? null : c.cost;
          } else {
            const avg = rawCosts.get(r.ingredient_id) ?? null;
            cost = avg === null ? null : Math.round(inUnit * avg);
          }
        }
        names.set(r.ingredient_id, r.name);
        return {
          lineNo: r.line_no,
          ingredientId: r.ingredient_id,
          ingredientName: r.name,
          ingredientUnit: r.item_unit,
          prep: !!r.prep,
          qty: r.qty,
          unit: r.unit,
          qtyInStockUnit: inUnit,
          cost,
          note: r.note,
        };
      });
    const known = recipe.filter((l) => l.cost !== null);
    const recipeCost = known.length ? known.reduce((s, l) => s + (l.cost ?? 0), 0) : null;
    const packaging: PackagingLine[] = packs
      .filter((p) => p.dish_id === item.id)
      .map((p) => {
        const avg = rawCosts.get(p.item_id) ?? null;
        return { lineNo: p.line_no, itemId: p.item_id, itemName: p.name, unit: p.unit, qty: p.qty, applies: p.applies, cost: avg === null ? null : Math.round(p.qty * avg) };
      });
    const packCost = (type: OrderType) => {
      const used = packaging.filter((p) => p.applies === 'always' || p.applies === type);
      return used.some((p) => p.cost === null) ? null : used.reduce((s, p) => s + (p.cost ?? 0), 0);
    };
    return {
      item,
      recipe,
      packaging,
      recipeCost,
      costMissing: recipe.filter((l) => l.cost === null).map((l) => l.ingredientName),
      foodCostPct: recipeCost !== null && item.rate > 0 ? Math.round((recipeCost / item.rate) * 1000) / 10 : null,
      packagingCost: { dineIn: packCost('dine_in'), parcel: packCost('parcel') },
    };
  });
}

export function listDishes(ctx: Ctx, opts: { includeInactive?: boolean } = {}): Dish[] {
  const ids = ctx.db.all<{ id: number }>(`SELECT id FROM items WHERE menu = 1 ${opts.includeInactive ? '' : 'AND is_active = 1'} ORDER BY category COLLATE NOCASE, name COLLATE NOCASE`).map((r) => r.id);
  return toDishes(
    ctx,
    ids.map((id) => getItem(ctx, id)),
  );
}

export function getDish(ctx: Ctx, id: number): Dish {
  return toDishes(ctx, [getItem(ctx, id)])[0];
}

export interface RecipeLineInput {
  ingredientId: number;
  qty: number;
  unit: string;
  note?: string | null;
}

export interface PackagingLineInput {
  itemId: number;
  qty: number;
  applies?: PackagingApplies;
}

export interface DishInput {
  name: string;
  category?: string | null;
  unit?: string | null;
  rate: number;
  code?: string | null;
  gstRate?: number | null;
  hsn?: string | null;
  recipe: RecipeLineInput[];
  /** Left out = unchanged. */
  packaging?: PackagingLineInput[];
}

const recipeText = (lines: Array<{ ingredientName: string; qty: number; unit: string }>) =>
  lines.map((l) => `${l.ingredientName} ${formatQty(l.qty)} ${l.unit}`).join(', ') || 'no recipe';

const APPLIES_TEXT: Record<PackagingApplies, string> = { always: '', parcel: ' (parcel)', dine_in: ' (dine-in)' };
const packagingText = (lines: Array<{ itemName: string; qty: number; applies: PackagingApplies }>) =>
  lines.map((l) => `${l.itemName} ${formatQty(l.qty)}${APPLIES_TEXT[l.applies]}`).join(', ') || 'no packaging';

/**
 * Check recipe lines of a dish or sub-recipe (`selfId`, null when new): ingredients or sub-recipes, each once,
 * in a unit that converts to its stock unit, never the item itself (nor a sub-recipe that uses it).
 */
function checkRecipe(ctx: Ctx, selfId: number | null, input: RecipeLineInput[]) {
  const seen = new Set<number>();
  const book = new RecipeBook(ctx);
  return input.map((l, i) => {
    const ing = ctx.db.get<{ id: number; name: string; unit: string; menu: number; prep: number; packaging: number }>(
      'SELECT id, name, unit, menu, prep, packaging FROM items WHERE id = ?',
      [l.ingredientId],
    );
    if (!ing) throw fail.validation(`Recipe line ${i + 1}: the ingredient was not found.`, { [`recipe.${i}.ingredientId`]: 'Not found' });
    if (ing.id === selfId) throw fail.validation(`A recipe cannot use itself.`, { [`recipe.${i}.ingredientId`]: 'Choose an ingredient' });
    if (ing.menu) throw fail.validation(`${ing.name} is a dish. Add its ingredients to the recipe instead, or make it a sub-recipe.`, { [`recipe.${i}.ingredientId`]: 'Choose an ingredient' });
    if (ing.packaging) throw fail.validation(`${ing.name} is packaging. Add it under Packaging instead.`, { [`recipe.${i}.ingredientId`]: 'Choose an ingredient' });
    if (ing.prep && selfId && book.uses(ing.id, selfId)) {
      throw fail.validation(`${ing.name} already uses this recipe, so it cannot be used in it (that would go round in a circle).`, { [`recipe.${i}.ingredientId`]: 'Goes round in a circle' });
    }
    if (seen.has(ing.id)) throw fail.validation(`${ing.name} is in the recipe twice. Enter the total quantity once.`, { [`recipe.${i}.ingredientId`]: 'Listed twice' });
    seen.add(ing.id);
    if (!(l.qty > 0) || Math.abs(Math.round(l.qty * 1000) - l.qty * 1000) > 1e-6) {
      throw fail.validation(`Enter the quantity of ${ing.name} (up to 3 decimals).`, { [`recipe.${i}.qty`]: 'Enter the quantity' });
    }
    const unit = l.unit.trim().toLowerCase();
    const inStockUnit = convertQty(l.qty, unit, ing.unit);
    if (inStockUnit !== null && !ing.prep && Math.abs(roundStockQty(inStockUnit) - inStockUnit) > 1e-9) {
      // Stock is counted to 3 decimals of its unit (1 g of a kg item): smaller amounts would never come off.
      throw fail.validation(
        `${formatQty(l.qty)} ${unit} of ${ing.name} is less than BILLFORCE can count for an ingredient kept in ${ing.unit} (up to 3 decimals). Keep ${ing.name} in a smaller unit (for example g or ml), or round the amount.`,
        { [`recipe.${i}.qty`]: 'Too small for the unit' },
      );
    }
    if (inStockUnit === null) {
      throw fail.validation(`${ing.name} is kept in ${ing.unit}; write its quantity in ${ing.unit}${ing.unit === 'kg' ? ' or g' : ing.unit === 'g' ? ' or kg' : ing.unit === 'ltr' ? ' or ml' : ing.unit === 'ml' ? ' or ltr' : ''}.`, {
        [`recipe.${i}.unit`]: `Use ${ing.unit}`,
      });
    }
    return { ingredientId: ing.id, ingredientName: ing.name, qty: roundStockQty(l.qty), unit, note: l.note?.trim() || null };
  });
}

/** Check packaging lines: packaging items, each once per kind of order. */
function checkPackaging(ctx: Ctx, input: PackagingLineInput[], field = 'packaging') {
  const seen = new Set<string>();
  return input.map((l, i) => {
    const it = ctx.db.get<{ id: number; name: string; packaging: number }>('SELECT id, name, packaging FROM items WHERE id = ?', [l.itemId]);
    if (!it) throw fail.validation(`Packaging line ${i + 1}: the item was not found.`, { [`${field}.${i}.itemId`]: 'Not found' });
    if (!it.packaging) throw fail.validation(`${it.name} is not packaging. Add it on the Packaging page first.`, { [`${field}.${i}.itemId`]: 'Choose packaging' });
    const applies = l.applies ?? 'always';
    const key = `${it.id}:${applies}`;
    if (seen.has(key)) throw fail.validation(`${it.name} is listed twice. Enter the total quantity once.`, { [`${field}.${i}.itemId`]: 'Listed twice' });
    seen.add(key);
    if (!(l.qty > 0) || Math.abs(Math.round(l.qty * 1000) - l.qty * 1000) > 1e-6) {
      throw fail.validation(`Enter the quantity of ${it.name} (up to 3 decimals).`, { [`${field}.${i}.qty`]: 'Enter the quantity' });
    }
    return { itemId: it.id, itemName: it.name, qty: roundStockQty(l.qty), applies };
  });
}

function writeRecipe(ctx: Ctx, itemId: number, lines: ReturnType<typeof checkRecipe>): void {
  ctx.db.run('DELETE FROM recipe_items WHERE dish_id = ?', [itemId]);
  lines.forEach((l, i) => {
    ctx.db.insert('recipe_items', { dish_id: itemId, line_no: i + 1, ingredient_id: l.ingredientId, qty: l.qty, unit: l.unit, note: l.note });
  });
}

/** Add or change a dish, its recipe and its packaging. */
export function saveDish(ctx: Ctx, id: number | null, input: DishInput): Dish {
  assertCan(ctx, 'items.manage', 'You are not allowed to change the menu. Ask the owner for permission.');
  assertMenuOn(ctx);
  const lines = checkRecipe(ctx, id, input.recipe);
  const packs = input.packaging ? checkPackaging(ctx, input.packaging) : null;
  const itemInput = {
    name: input.name.trim(),
    code: input.code ?? null,
    unit: input.unit?.trim() || 'plate',
    rate: input.rate,
    category: input.category?.trim() || null,
    ...(input.gstRate !== undefined ? { gstRate: input.gstRate } : {}),
    ...(input.hsn !== undefined ? { hsn: input.hsn } : {}),
    // The dish is not stocked; its ingredients are.
    trackStock: false,
  };
  if (!itemInput.name) throw fail.validation('Enter the name of the dish', { name: 'Enter the name' });
  const before = id ? getDish(ctx, id) : null;
  if (before && !before.item.menu) throw fail.validation(`${before.item.name} is not on the menu. Add it to the menu first.`);
  const item = id ? updateItem(ctx, id, itemInput) : createItem(ctx, itemInput);
  ctx.db.run('UPDATE items SET menu = 1, sellable = 1, prep = 0 WHERE id = ?', [item.id]);
  writeRecipe(ctx, item.id, lines);
  if (packs) {
    ctx.db.run('DELETE FROM dish_packaging WHERE dish_id = ?', [item.id]);
    packs.forEach((p, i) => ctx.db.insert('dish_packaging', { dish_id: item.id, line_no: i + 1, item_id: p.itemId, qty: p.qty, applies: p.applies }));
  }
  const oldText = before ? recipeText(before.recipe) : null;
  const newText = recipeText(lines);
  if (oldText !== newText) {
    logActivity(ctx, 'menu.recipe', `${before ? 'Changed' : 'Set'} the recipe of ${item.name}: ${newText}${before ? ` (was: ${oldText})` : ''}`, {
      entityType: 'item',
      entityId: item.id,
      details: { before: before?.recipe ?? null, after: lines },
    });
  }
  if (packs) {
    const oldPack = before ? packagingText(before.packaging) : 'no packaging';
    const newPack = packagingText(packs);
    if (oldPack !== newPack) {
      logActivity(ctx, 'menu.packaging', `${before ? 'Changed' : 'Set'} the packaging of ${item.name}: ${newPack}${before ? ` (was: ${oldPack})` : ''}`, { entityType: 'item', entityId: item.id });
    }
  }
  return getDish(ctx, item.id);
}

/**
 * Put items the business already sells on the menu (a restaurant that billed its dishes as items
 * before the update). Dishes are not stocked themselves, so stock tracking stops for them.
 */
export function addItemsToMenu(ctx: Ctx, itemIds: number[]): { added: number } {
  assertCan(ctx, 'items.manage', 'You are not allowed to change the menu. Ask the owner for permission.');
  assertMenuOn(ctx);
  const ids = [...new Set(itemIds.map(Number))];
  if (!ids.length) return { added: 0 };
  const rows = ctx.db.all<{ id: number; name: string; unit: string; menu: number; sellable: number; used: number }>(
    `SELECT i.id, i.name, i.unit, i.menu, i.sellable, EXISTS (SELECT 1 FROM recipe_items r WHERE r.ingredient_id = i.id) AS used
       FROM items i WHERE i.id IN (${ids.join(',')})`,
  );
  if (rows.length !== ids.length) throw fail.notFound('Item');
  const used = rows.find((r) => r.used || !r.sellable);
  if (used) throw fail.validation(`${used.name} is an ingredient, so it cannot be a dish.`);
  // A dish is not stocked itself: stock left on it would stay in the books for ever.
  const onHand = stockOnHand(
    ctx,
    rows.filter((r) => !r.menu).map((r) => r.id),
  );
  const stocked = rows.find((r) => (onHand.get(r.id) ?? 0) !== 0);
  if (stocked) {
    throw fail.validation(
      `${stocked.name} has ${formatQty(onHand.get(stocked.id)!)} ${stocked.unit} in stock. Bring it to 0 with a stock count first, then put it on the menu.`,
    );
  }
  const add = rows.filter((r) => !r.menu);
  if (!add.length) return { added: 0 };
  ctx.db.run(`UPDATE items SET menu = 1, sellable = 1, track_stock = 0, updated_at = ? WHERE id IN (${add.map((r) => r.id).join(',')})`, [now(ctx)]);
  logActivity(ctx, 'menu.add', `Put ${add.length === 1 ? add[0].name : `${add.length} items`} on the menu${add.length > 1 ? `: ${add.map((r) => r.name).join(', ')}` : ''}`, {
    entityType: 'item',
    entityId: add.length === 1 ? add[0].id : null,
    details: { items: add.map((r) => ({ id: r.id, name: r.name })) },
  });
  return { added: add.length };
}

/** Items that could go on the menu (sold, not dishes, not used as ingredients). */
export function menuCandidates(ctx: Ctx): Item[] {
  return ctx.db
    .all<{ id: number }>(
      `SELECT id FROM items WHERE is_active = 1 AND menu = 0 AND sellable = 1
          AND NOT EXISTS (SELECT 1 FROM recipe_items r WHERE r.ingredient_id = items.id)
        ORDER BY category COLLATE NOCASE, name COLLATE NOCASE`,
    )
    .map((r) => getItem(ctx, r.id));
}

/* ------------------------------ Sub-recipes ------------------------------ */

export interface SubRecipe {
  item: Item;
  recipe: RecipeLine[];
  /** How much one batch makes, in the item's unit. */
  yieldQty: number;
  /** Cost of one unit (paise), of the ingredients that have a cost; null when none has. */
  unitCost: number | null;
  costMissing: string[];
  /** Active dishes and sub-recipes that use it. */
  usedIn: string[];
}

export interface SubRecipeInput {
  name: string;
  unit: string;
  yieldQty: number;
  recipe: RecipeLineInput[];
}

export function listSubRecipes(ctx: Ctx, opts: { includeInactive?: boolean } = {}): SubRecipe[] {
  const ids = ctx.db.all<{ id: number }>(`SELECT id FROM items WHERE prep = 1 ${opts.includeInactive ? '' : 'AND is_active = 1'} ORDER BY name COLLATE NOCASE`).map((r) => r.id);
  return ids.map((id) => getSubRecipe(ctx, id));
}

export function getSubRecipe(ctx: Ctx, id: number): SubRecipe {
  const item = getItem(ctx, id);
  if (!item.prep) throw fail.notFound('Sub-recipe');
  // A sub-recipe reads like a dish whose portion is its whole batch.
  const asDish = toDishes(ctx, [item])[0];
  const yieldQty = item.yieldQty && item.yieldQty > 0 ? item.yieldQty : 1;
  const book = new RecipeBook(ctx);
  const c = recipeItemCost(ctx, book, id, 1);
  const names = new Map(c.missing.length ? ctx.db.all<{ id: number; name: string }>(`SELECT id, name FROM items WHERE id IN (${c.missing.join(',')})`).map((r) => [r.id, r.name]) : []);
  const usedIn = ctx.db
    .all<{ name: string }>('SELECT DISTINCT d.name FROM recipe_items r JOIN items d ON d.id = r.dish_id WHERE r.ingredient_id = ? AND d.is_active = 1 ORDER BY d.name COLLATE NOCASE', [id])
    .map((r) => r.name);
  return { item, recipe: asDish.recipe, yieldQty, unitCost: c.cost, costMissing: c.missing.map((m) => names.get(m) ?? ''), usedIn };
}

/** Add or change a sub-recipe (a prepared item used inside dishes): its batch recipe and what one batch makes. */
export function saveSubRecipe(ctx: Ctx, id: number | null, input: SubRecipeInput): SubRecipe {
  assertCan(ctx, 'items.manage', 'You are not allowed to change the menu. Ask the owner for permission.');
  assertMenuOn(ctx);
  const name = input.name.trim();
  if (!name) throw fail.validation('Enter the name of the sub-recipe', { name: 'Enter the name' });
  const unit = input.unit.trim().toLowerCase() || 'kg';
  if (!(input.yieldQty > 0) || Math.abs(Math.round(input.yieldQty * 1000) - input.yieldQty * 1000) > 1e-6) {
    throw fail.validation('Enter how much one batch makes (up to 3 decimals).', { yieldQty: 'Enter the quantity' });
  }
  const lines = checkRecipe(ctx, id, input.recipe);
  if (!lines.length) throw fail.validation('Add at least one ingredient to the sub-recipe.', { recipe: 'Add an ingredient' });
  const before = id ? getSubRecipe(ctx, id) : null;
  if (before && before.item.unit !== unit) {
    const used = ctx.db.value<number>('SELECT COUNT(*) FROM recipe_items WHERE ingredient_id = ?', [id], 0);
    if (used && convertQty(1, unit, before.item.unit) === null) {
      throw fail.validation(`${before.item.name} is used in recipes in ${before.item.unit}; keep a unit that converts (for example kg and g).`, { unit: 'Keep a compatible unit' });
    }
  }
  const itemInput = { name, unit, rate: 0, trackStock: false, sellable: false };
  const item = id ? updateItem(ctx, id, itemInput) : createItem(ctx, itemInput);
  ctx.db.run('UPDATE items SET prep = 1, menu = 0, sellable = 0, packaging = 0, track_stock = 0, yield_qty = ? WHERE id = ?', [roundStockQty(input.yieldQty), item.id]);
  writeRecipe(ctx, item.id, lines);
  const newText = `${recipeText(lines)} makes ${formatQty(input.yieldQty)} ${unit}`;
  const oldText = before ? `${recipeText(before.recipe)} makes ${formatQty(before.yieldQty)} ${before.item.unit}` : null;
  if (oldText !== newText) {
    logActivity(ctx, 'menu.subrecipe', `${before ? 'Changed' : 'Added'} the sub-recipe ${name}: ${newText}${oldText ? ` (was: ${oldText})` : ''}`, { entityType: 'item', entityId: item.id });
  }
  return getSubRecipe(ctx, item.id);
}

/* ------------------------------ Ingredients ------------------------------ */

export interface IngredientInput {
  name: string;
  unit: string;
  reorderLevel?: number | null;
  /** A packaging material (container, carry bag ...) instead of a food ingredient. */
  packaging?: boolean;
}

export interface IngredientVariant {
  id: number;
  name: string;
  unit: string;
  /** 1 unit of the variant = factor units of the ingredient. */
  factor: number;
  isActive: boolean;
}

export type Ingredient = Item & {
  kind: 'ingredient' | 'packaging' | 'prep';
  /** Active dishes whose recipe (or packaging) uses it. */
  usedIn: number;
  /** Average cost per unit (paise); null when nothing was bought yet (or stock tracking is off). Sub-recipes: from their recipe. */
  avgCost: number | null;
  /** Brands / pack sizes bought under their own names that are stock of this ingredient. */
  variants: IngredientVariant[];
};

/** Ingredients, packaging and sub-recipes: items kept in stock but not sold (and anything used in a recipe). */
export function listIngredients(ctx: Ctx): Ingredient[] {
  const rows = ctx.db.all<{ id: number; used: number; packaging: number; prep: number }>(
    `SELECT i.id, i.packaging, i.prep,
            (SELECT COUNT(DISTINCT d.id) FROM items d WHERE d.is_active = 1 AND d.menu = 1
                AND (EXISTS (SELECT 1 FROM recipe_items r WHERE r.dish_id = d.id AND r.ingredient_id = i.id)
                  OR EXISTS (SELECT 1 FROM dish_packaging p WHERE p.dish_id = d.id AND p.item_id = i.id))) AS used
       FROM items i WHERE i.menu = 0 AND i.stock_item_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM sub_plans sp WHERE sp.item_id = i.id)
        AND (i.sellable = 0 OR i.prep = 1 OR i.packaging = 1 OR EXISTS (SELECT 1 FROM recipe_items r WHERE r.ingredient_id = i.id))
      ORDER BY i.name COLLATE NOCASE`,
  );
  const costs = avgCosts(
    ctx,
    rows.filter((r) => !r.prep).map((r) => r.id),
  );
  const book = new RecipeBook(ctx);
  const variants = new Map<number, IngredientVariant[]>();
  for (const v of ctx.db.all<{ id: number; name: string; unit: string; stock_factor: number | null; stock_item_id: number; is_active: number }>(
    'SELECT id, name, unit, stock_factor, stock_item_id, is_active FROM items WHERE stock_item_id IS NOT NULL ORDER BY name COLLATE NOCASE',
  )) {
    const list = variants.get(v.stock_item_id) ?? [];
    list.push({ id: v.id, name: v.name, unit: v.unit, factor: v.stock_factor ?? 1, isActive: !!v.is_active });
    variants.set(v.stock_item_id, list);
  }
  return rows.map((r) => {
    let avgCost = costs.get(r.id) ?? null;
    if (r.prep) {
      const c = recipeItemCost(ctx, book, r.id, 1);
      avgCost = c.missing.length ? null : c.cost;
    }
    return {
      ...getItem(ctx, r.id),
      kind: r.prep ? ('prep' as const) : r.packaging ? ('packaging' as const) : ('ingredient' as const),
      usedIn: r.used,
      avgCost,
      variants: variants.get(r.id) ?? [],
    };
  });
}

/** Add an ingredient or a packaging material: stocked, not sold. */
export function createIngredient(ctx: Ctx, input: IngredientInput): Ingredient {
  assertCan(ctx, 'items.manage', 'You are not allowed to add ingredients. Ask the owner for permission.');
  assertMenuOn(ctx);
  const item = createItem(ctx, { name: input.name.trim(), unit: input.unit.trim() || (input.packaging ? 'pcs' : 'kg'), rate: 0, trackStock: true, reorderLevel: input.reorderLevel ?? null });
  ctx.db.run('UPDATE items SET sellable = 0, packaging = ? WHERE id = ?', [input.packaging ? 1 : 0, item.id]);
  return { ...getItem(ctx, item.id), kind: input.packaging ? 'packaging' : 'ingredient', usedIn: 0, avgCost: null, variants: [] };
}

/**
 * Ingredient mapping: a brand or pack size bought under its own name (for example "Amul Butter 500 g") that
 * is stock of a common ingredient ("Butter", kg). New, or an existing purchase item (`itemId`).
 */
export function saveVariant(
  ctx: Ctx,
  ingredientId: number,
  input: { id?: number | null; itemId?: number | null; name?: string | null; unit?: string | null; factor: number },
): IngredientVariant {
  assertCan(ctx, 'items.manage', 'You are not allowed to change ingredients. Ask the owner for permission.');
  const ing = getItem(ctx, ingredientId);
  if (ing.menu || ing.prep || ing.stockItemId) throw fail.validation(`${ing.name} is not an ingredient that is kept in stock.`);
  if (!(input.factor > 0) || Math.abs(Math.round(input.factor * 1000) - input.factor * 1000) > 1e-6) {
    throw fail.validation(`Enter how many ${ing.unit} of ${ing.name} one unit is (up to 3 decimals).`, { factor: 'Enter the quantity' });
  }
  const factor = roundStockQty(input.factor);
  let id = input.id ?? input.itemId ?? null;
  if (id) {
    const it = getItem(ctx, id);
    if (it.id === ing.id) throw fail.validation('An ingredient cannot be a brand of itself.');
    if (it.menu || it.prep || it.packaging) throw fail.validation(`${it.name} is a ${it.menu ? 'dish' : it.prep ? 'sub-recipe' : 'packaging material'}, so it cannot be a brand of ${ing.name}.`);
    if (it.stockItemId && it.stockItemId !== ing.id) throw fail.validation(`${it.name} is already a brand of another ingredient.`);
    const used = ctx.db.value<number>('SELECT COUNT(*) FROM recipe_items WHERE ingredient_id = ?', [it.id], 0);
    if (used) throw fail.validation(`${it.name} is used in recipes; use ${ing.name} in those recipes first.`);
    if (!it.stockItemId) {
      const onHand = stockOnHand(ctx, [it.id]).get(it.id) ?? 0;
      if (onHand !== 0) throw fail.validation(`${it.name} has ${formatQty(onHand)} ${it.unit} in stock of its own. Bring it to 0 with a stock count first (and add that stock to ${ing.name}).`);
    }
    if (input.name?.trim() || input.unit?.trim()) updateItem(ctx, it.id, { name: input.name?.trim() || it.name, unit: input.unit?.trim() || it.unit, rate: it.rate, trackStock: false });
  } else {
    const name = input.name?.trim();
    if (!name) throw fail.validation('Enter the name you buy it under (for example the brand and pack size).', { name: 'Enter the name' });
    id = createItem(ctx, { name, unit: input.unit?.trim() || 'pcs', rate: 0, trackStock: false, sellable: false }).id;
  }
  ctx.db.run('UPDATE items SET stock_item_id = ?, stock_factor = ?, track_stock = 0, sellable = 0, updated_at = ? WHERE id = ?', [ing.id, factor, now(ctx), id]);
  const v = getItem(ctx, id);
  logActivity(ctx, 'menu.variant', `${v.name} is stock of ${ing.name}: 1 ${v.unit} = ${formatQty(factor)} ${ing.unit}`, { entityType: 'item', entityId: ing.id });
  return { id: v.id, name: v.name, unit: v.unit, factor, isActive: v.isActive };
}

/** Stop treating a brand / pack as stock of its ingredient (what was bought before stays in the ingredient's stock). */
export function removeVariant(ctx: Ctx, variantId: number): void {
  assertCan(ctx, 'items.manage', 'You are not allowed to change ingredients. Ask the owner for permission.');
  const v = getItem(ctx, variantId);
  if (!v.stockItemId) return;
  const ing = getItem(ctx, v.stockItemId);
  ctx.db.run('UPDATE items SET stock_item_id = NULL, stock_factor = NULL, updated_at = ? WHERE id = ?', [now(ctx), v.id]);
  logActivity(ctx, 'menu.variant', `${v.name} is no longer stock of ${ing.name}`, { entityType: 'item', entityId: ing.id });
}

/* ------------------------------ Packaging per order ------------------------------ */

export interface OrderPackagingLine {
  itemId: number;
  itemName: string;
  unit: string;
  qty: number;
  applies: PackagingApplies;
}

export function orderPackaging(ctx: Ctx): OrderPackagingLine[] {
  return ctx.db
    .all<{ item_id: number; name: string; unit: string; qty: number; applies: PackagingApplies }>(
      'SELECT o.item_id, i.name, i.unit, o.qty, o.applies FROM order_packaging o JOIN items i ON i.id = o.item_id ORDER BY o.line_no',
    )
    .map((r) => ({ itemId: r.item_id, itemName: r.name, unit: r.unit, qty: r.qty, applies: r.applies }));
}

/** Packaging used once per order, e.g. one carry bag for every parcel order. */
export function saveOrderPackaging(ctx: Ctx, input: PackagingLineInput[]): OrderPackagingLine[] {
  assertCan(ctx, 'items.manage', 'You are not allowed to change the menu. Ask the owner for permission.');
  assertMenuOn(ctx);
  const lines = checkPackaging(
    ctx,
    input.map((l) => ({ ...l, applies: l.applies ?? 'parcel' })),
    'lines',
  );
  const before = packagingText(orderPackaging(ctx));
  ctx.db.run('DELETE FROM order_packaging');
  lines.forEach((l, i) => ctx.db.insert('order_packaging', { line_no: i + 1, item_id: l.itemId, qty: l.qty, applies: l.applies }));
  const after = packagingText(lines);
  if (before !== after) logActivity(ctx, 'menu.packaging', `Packaging for every order: ${after} (was: ${before})`, {});
  return orderPackaging(ctx);
}

/* ------------------------------ Selling dishes ------------------------------ */

const ORDER_TEXT: Record<OrderType, string> = { dine_in: 'dine-in', parcel: 'parcel' };

/**
 * What bill lines that sell dishes take out of stock (menu on, or `force` for a bill that already did):
 * - the raw ingredients of each dish, sub-recipes opened up (note: "Butter Chicken x 2");
 * - the dish's packaging for this kind of order (note: "Packaging: Butter Chicken x 2 (parcel)");
 * - packaging used once per order (note: "Packaging: parcel order").
 * Quantities are in each item's stock unit. The note marks the movement as one of these (not the item sold).
 */
export function recipeMoves(
  ctx: Ctx,
  lines: Array<{ itemId: number | null; qty: number; lineNo: number; name: string }>,
  opts: { force?: boolean; orderType?: OrderType | null } = {},
): MoveInput[] {
  if (!opts.force && !menuEnabled(ctx)) return [];
  const ids = [...new Set(lines.map((l) => l.itemId).filter((x): x is number => !!x))];
  if (!ids.length) return [];
  const dishes = new Set(ctx.db.all<{ id: number }>(`SELECT id FROM items WHERE menu = 1 AND id IN (${ids.join(',')})`).map((r) => r.id));
  const book = new RecipeBook(ctx);
  const packs = packagingRows(ctx, [...dishes]);
  const type = opts.orderType ?? null;
  const fits = (applies: PackagingApplies) => applies === 'always' || (type !== null && applies === type);
  const moves: MoveInput[] = [];
  for (const l of lines) {
    if (!l.itemId || !dishes.has(l.itemId)) continue;
    const note = `${l.name} x ${formatQty(l.qty)}`;
    for (const [ingId, qty] of book.expand(l.itemId, l.qty)) {
      const q = roundStockQty(qty);
      if (q) moves.push({ itemId: ingId, qty: -q, kind: 'sale', line: l.lineNo, note });
    }
    for (const p of packs.filter((x) => x.dish_id === l.itemId && fits(x.applies))) {
      moves.push({ itemId: p.item_id, qty: -roundStockQty(l.qty * p.qty), kind: 'sale', line: l.lineNo, note: `Packaging: ${note}${type ? ` (${ORDER_TEXT[type]})` : ''}` });
    }
  }
  if (dishes.size && lines.some((l) => l.itemId && dishes.has(l.itemId))) {
    for (const o of orderPackaging(ctx).filter((x) => fits(x.applies))) {
      moves.push({ itemId: o.itemId, qty: -o.qty, kind: 'sale', line: null, note: `Packaging: ${type ? ORDER_TEXT[type] : ''} order`.replace('  ', ' ') });
    }
  }
  return moves;
}

/** Dish lines still take ingredients out only while both the menu and stock tracking are on. */
export function recipesMoveStock(ctx: Ctx): boolean {
  return menuEnabled(ctx) && stockEnabled(ctx);
}

/* ------------------------------ Menu costing ------------------------------ */

export function menuCosting(ctx: Ctx): ReportData {
  const dishes = listDishes(ctx);
  const rows: ReportRow[] = dishes.map((d) => ({
    cells: {
      dish: d.item.name,
      category: d.item.category ?? '',
      rate: d.item.rate,
      cost: d.recipeCost,
      margin: d.recipeCost === null ? null : d.item.rate - d.recipeCost,
      pct: d.foodCostPct,
      parcel: d.packaging.length ? d.packagingCost.parcel : null,
      recipe: d.recipe.map((l) => `${l.ingredientName} ${formatQty(l.qty)} ${l.unit}${l.cost === null ? ' (no cost yet)' : ''}`).join(', ') || 'No recipe',
    },
    style: d.recipe.length ? 'normal' : 'muted',
  }));
  const partial = dishes.filter((d) => d.costMissing.length).length;
  return {
    title: 'Menu costing',
    subtitle: `Recipe cost at today's average ingredient cost`,
    landscape: true,
    columns: [
      { key: 'dish', label: 'Dish', width: 22 },
      { key: 'category', label: 'Category', width: 12 },
      { key: 'rate', label: 'Price', type: 'money', width: 11 },
      { key: 'cost', label: 'Recipe cost', type: 'money', width: 11 },
      { key: 'margin', label: 'Margin', type: 'money', width: 11 },
      { key: 'pct', label: 'Food cost %', type: 'percent', width: 9 },
      { key: 'parcel', label: 'Packaging (parcel)', type: 'money', width: 11 },
      { key: 'recipe', label: 'Recipe (for one)', width: 40 },
    ],
    rows,
    summary: [
      { label: 'Dishes', value: dishes.length, type: 'number' },
      { label: 'With a recipe', value: dishes.filter((d) => d.recipe.length).length, type: 'number' },
    ],
    notes: [
      'Food cost % = recipe cost / price. Ingredient costs are their average purchase cost; sub-recipes are costed from their own ingredients; prices include GST if your rates include GST.',
      'Packaging (parcel) = the packaging one parcel portion uses (packaging used once per order is not included).',
      ...(partial
        ? [`${partial} dish${partial === 1 ? ' uses' : 'es use'} an ingredient without a cost yet (never bought, no opening stock): the recipe cost leaves it out, so the real cost is higher.`]
        : []),
    ],
  };
}

/* ------------------------------ Packaging report ------------------------------ */

/** Packaging taken out of stock by bills in a period: quantity and value, dine-in and parcel apart. */
export function packagingUsage(ctx: Ctx, from: string, to: string): ReportData {
  const rows = ctx.db.all<{ item_id: number; name: string; unit: string; order_type: OrderType | null; qty: number; value: number | null }>(
    `SELECT m.item_id, i.name, i.unit, b.order_type, -SUM(m.qty) AS qty, -SUM(m.qty * m.avg_cost) AS value
       FROM stock_moves m JOIN items i ON i.id = m.item_id JOIN bills b ON b.id = m.source_id
      WHERE m.source_type = 'bill' AND i.packaging = 1 AND m.date >= ? AND m.date <= ? AND b.status = 'active'
      GROUP BY m.item_id, b.order_type ORDER BY i.name COLLATE NOCASE`,
    [from, to],
  );
  const byItem = new Map<number, { name: string; unit: string; dineIn: number; parcel: number; value: number; valueKnown: boolean }>();
  for (const r of rows) {
    const e = byItem.get(r.item_id) ?? { name: r.name, unit: r.unit, dineIn: 0, parcel: 0, value: 0, valueKnown: true };
    if (r.order_type === 'parcel') e.parcel += r.qty;
    else e.dineIn += r.qty;
    if (r.value === null) e.valueKnown = false;
    else e.value += r.value;
    byItem.set(r.item_id, e);
  }
  let total = 0;
  const out: ReportRow[] = [...byItem.values()].map((e) => {
    if (e.valueKnown) total += Math.round(e.value);
    return {
      cells: {
        item: e.name,
        unit: e.unit,
        dineIn: roundStockQty(e.dineIn),
        parcel: roundStockQty(e.parcel),
        qty: roundStockQty(e.dineIn + e.parcel),
        value: e.valueKnown ? Math.round(e.value) : null,
      },
    };
  });
  out.push({ cells: { item: 'Total', unit: '', dineIn: null, parcel: null, qty: null, value: total }, style: 'total' });
  return {
    title: 'Packaging used',
    subtitle: `${formatDateLabel(from)} to ${formatDateLabel(to)}`,
    columns: [
      { key: 'item', label: 'Packaging', width: 28 },
      { key: 'unit', label: 'Unit', width: 8 },
      { key: 'dineIn', label: 'Dine-in', type: 'number', width: 10 },
      { key: 'parcel', label: 'Parcel', type: 'number', width: 10 },
      { key: 'qty', label: 'Total used', type: 'number', width: 10 },
      { key: 'value', label: 'Cost', type: 'money', width: 12 },
    ],
    rows: out,
    summary: [{ label: 'Packaging cost', value: total, type: 'money' }],
    notes: ['Packaging that bills took out of stock (stock tracking and the menu on), valued at its average purchase cost. Bills without dine-in / parcel count as dine-in.'],
  };
}
