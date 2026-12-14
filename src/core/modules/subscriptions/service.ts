/**
 * Subscriptions: meal, juice or chicken passes sold for a number of service days.
 *
 * Subscription menu (plans): a plan has a category (Meal Pass, Juice Pass …), a duration in service
 * days (5, 7, 14, 15, 30 …), the meals of a day (Breakfast, Lunch …), weekdays without service, a
 * price, and a menu: the dishes of every meal, planned day by day over the whole pass (day 1, 2 … N:
 * a different menu each week or month) or by weekday (the same menu every Monday …).
 *
 * Subscription sales: selling a plan to a customer makes a normal bill (GST, payments, the customer's
 * account, invoice) for the plan's item, and every meal of the pass with its dishes, copied from the
 * plan's menu. Each meal can then be changed on its own. Serving a meal takes its dishes' recipes (and
 * packaging) out of stock; skipped and remaining meals are tracked, and later payments are receipts
 * linked to the subscription.
 */
import type { Ctx } from '../../context';
import { assertCan, currentUserId, now, today } from '../../context';
import { fail } from '../../errors';
import { logActivity } from '../../audit';
import { nextDocNumber } from '../../numbering';
import { formatINR, formatQty } from '../../../shared/money';
import { addDays, dayOfWeek, formatDate, isValidISODate } from '../../../shared/dates';
import { hsnProblem, isGstRate } from '../../../shared/gst';
import { createItem } from '../items/service';
import { getCustomerRow } from '../customers/service';
import { createReceipt } from '../customers/receipts';
import { cancelBill, createBill, getBill, type BillPaymentInput } from '../sales/service';
import { recipeMoves } from '../menu/service';
import { removeDocumentMoves, shortStockWarnings, writeDocumentMoves, type MoveInput } from '../stock/service';
import { stockEnabled } from '../stock/valuation';
import type { SettlementMode } from '../../../shared/constants';

export type MenuBy = 'day' | 'weekday';
export type SubOrderType = 'dine_in' | 'parcel';
export type MealStatus = 'pending' | 'served' | 'skipped' | 'cancelled';
/** Status shown for a subscription: from its dates and meals. */
export type SubscriptionState = 'upcoming' | 'active' | 'completed' | 'cancelled';

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MAX_MEALS = 6;

/* ------------------------------------------------------------------ */
/* Plans (subscription menu)                                           */
/* ------------------------------------------------------------------ */

export interface PlanMenuInput {
  /** Service day 1 … duration (menu by day) or weekday 0 = Sunday … 6 (menu by weekday). */
  slot: number;
  meal: string;
  itemId: number;
  qty: number;
}

export interface PlanInput {
  name: string;
  category: string;
  durationDays: number;
  /** Price of the whole pass in paise (as billed: GST on top when rates exclude GST). */
  price: number;
  gstRate?: number | null;
  hsn?: string | null;
  meals: string[];
  menuBy: MenuBy;
  skipWeekdays: number[];
  orderType: SubOrderType;
  description?: string | null;
  menu: PlanMenuInput[];
}

export interface PlanMenuLine {
  slot: number;
  meal: string;
  itemId: number;
  itemName: string;
  unit: string;
  qty: number;
}

export interface Plan {
  id: number;
  itemId: number;
  name: string;
  category: string;
  durationDays: number;
  price: number;
  gstRate: number | null;
  hsn: string | null;
  meals: string[];
  menuBy: MenuBy;
  skipWeekdays: number[];
  orderType: SubOrderType;
  description: string | null;
  isActive: boolean;
  menu: PlanMenuLine[];
  /** Slots (days or weekdays) × meals with no dish planned. */
  unplanned: number;
  /** Subscriptions sold (not cancelled) / running now. */
  sold: number;
  running: number;
}

interface PlanRow {
  id: number;
  item_id: number;
  name: string;
  category: string;
  duration_days: number;
  price: number;
  gst_rate: number | null;
  hsn: string | null;
  meals: string;
  menu_by: MenuBy;
  skip_weekdays: string;
  order_type: SubOrderType;
  description: string | null;
  is_active: number;
}

const json = <T>(s: string, fallback: T): T => {
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
};

/** The slots a plan's menu is planned on: days 1 … N, or the weekdays it serves. */
export function planSlots(menuBy: MenuBy, durationDays: number, skipWeekdays: number[]): number[] {
  if (menuBy === 'weekday') return [0, 1, 2, 3, 4, 5, 6].filter((d) => !skipWeekdays.includes(d));
  return Array.from({ length: durationDays }, (_, i) => i + 1);
}

function planMenu(ctx: Ctx, planIds: number[]): Map<number, PlanMenuLine[]> {
  const out = new Map<number, PlanMenuLine[]>();
  if (!planIds.length) return out;
  const rows = ctx.db.all<{ plan_id: number; slot: number; meal: string; item_id: number; name: string; unit: string; qty: number }>(
    `SELECT m.plan_id, m.slot, m.meal, m.item_id, i.name, i.unit, m.qty FROM sub_plan_menu m JOIN items i ON i.id = m.item_id
      WHERE m.plan_id IN (${planIds.join(',')}) ORDER BY m.plan_id, m.slot, m.meal, m.line_no`,
  );
  for (const r of rows) {
    const list = out.get(r.plan_id) ?? [];
    list.push({ slot: r.slot, meal: r.meal, itemId: r.item_id, itemName: r.name, unit: r.unit, qty: r.qty });
    out.set(r.plan_id, list);
  }
  return out;
}

function toPlans(ctx: Ctx, rows: PlanRow[]): Plan[] {
  const menus = planMenu(
    ctx,
    rows.map((r) => r.id),
  );
  const td = today(ctx);
  const counts = new Map(
    ctx.db
      .all<{ plan_id: number; sold: number; running: number }>(
        `SELECT plan_id, COUNT(*) AS sold, SUM(CASE WHEN start_date <= ? AND end_date >= ? THEN 1 ELSE 0 END) AS running
           FROM subscriptions WHERE status = 'active' AND plan_id IS NOT NULL GROUP BY plan_id`,
        [td, td],
      )
      .map((r) => [r.plan_id, r]),
  );
  return rows.map((r) => {
    const meals = json<string[]>(r.meals, []);
    const skip = json<number[]>(r.skip_weekdays, []);
    const menu = menus.get(r.id) ?? [];
    const planned = new Set(menu.map((m) => `${m.slot}|${m.meal}`));
    const slots = planSlots(r.menu_by, r.duration_days, skip);
    let unplanned = 0;
    for (const s of slots) for (const m of meals) if (!planned.has(`${s}|${m}`)) unplanned++;
    const c = counts.get(r.id);
    return {
      id: r.id,
      itemId: r.item_id,
      name: r.name,
      category: r.category,
      durationDays: r.duration_days,
      price: r.price,
      gstRate: r.gst_rate,
      hsn: r.hsn,
      meals,
      menuBy: r.menu_by,
      skipWeekdays: skip,
      orderType: r.order_type,
      description: r.description,
      isActive: !!r.is_active,
      menu,
      unplanned,
      sold: c?.sold ?? 0,
      running: c?.running ?? 0,
    };
  });
}

export function listPlans(ctx: Ctx): Plan[] {
  return toPlans(ctx, ctx.db.all<PlanRow>('SELECT * FROM sub_plans ORDER BY is_active DESC, category COLLATE NOCASE, name COLLATE NOCASE'));
}

function getPlanRow(ctx: Ctx, id: number): PlanRow {
  const r = ctx.db.get<PlanRow>('SELECT * FROM sub_plans WHERE id = ?', [id]);
  if (!r) throw fail.notFound('Subscription plan');
  return r;
}

export function getPlan(ctx: Ctx, id: number): Plan {
  return toPlans(ctx, [getPlanRow(ctx, id)])[0];
}

/** Categories used so far (for suggestions), with the usual ones first. */
export function planCategories(ctx: Ctx): string[] {
  const used = ctx.db.all<{ category: string }>('SELECT DISTINCT category FROM sub_plans ORDER BY category COLLATE NOCASE').map((r) => r.category);
  const all = [...new Set([...used, 'Meal Pass', 'Juice Pass', 'Chicken Pass', 'Breakfast Pass', 'Salad Pass'])];
  return all;
}

function cleanPlan(ctx: Ctx, input: PlanInput, id: number | null) {
  const name = input.name.trim();
  const category = input.category.trim();
  if (!name) throw fail.validation('Enter the name of the plan', { name: 'Enter the name' });
  if (!category) throw fail.validation('Choose or type the category (Meal Pass, Juice Pass …)', { category: 'Choose a category' });
  const clash = ctx.db.get<{ id: number }>('SELECT id FROM sub_plans WHERE name = ? COLLATE NOCASE AND id <> ?', [name, id ?? 0]);
  if (clash) throw fail.validation(`A plan named "${name}" already exists`, { name: 'Name already used' });
  if (!Number.isInteger(input.durationDays) || input.durationDays < 1 || input.durationDays > 366) {
    throw fail.validation('The pass lasts 1 to 366 service days', { durationDays: 'Enter 1 to 366 days' });
  }
  if (!Number.isInteger(input.price) || input.price < 0) throw fail.validation('Enter the price of the pass', { price: 'Enter the price' });
  if (input.gstRate !== undefined && input.gstRate !== null && !isGstRate(input.gstRate)) throw fail.validation('Choose a GST rate from the list', { gstRate: 'Choose a GST rate' });
  const hsn = input.hsn?.trim() || null;
  const hsnBad = hsnProblem(hsn);
  if (hsnBad) throw fail.validation(hsnBad, { hsn: hsnBad });
  const meals = input.meals.map((m) => m.trim()).filter(Boolean);
  if (!meals.length) throw fail.validation('Add at least one meal (for example Lunch)', { meals: 'Add a meal' });
  if (meals.length > MAX_MEALS) throw fail.validation(`A day can have at most ${MAX_MEALS} meals`, { meals: `At most ${MAX_MEALS}` });
  const seen = new Set<string>();
  for (const m of meals) {
    if (m.length > 40) throw fail.validation(`Meal name "${m.slice(0, 20)}…" is too long`, { meals: 'Too long' });
    if (seen.has(m.toLowerCase())) throw fail.validation(`"${m}" is in the meals twice`, { meals: 'Meals must differ' });
    seen.add(m.toLowerCase());
  }
  const skip = [...new Set(input.skipWeekdays)].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort();
  if (skip.length >= 7) throw fail.validation('Leave at least one weekday with service', { skipWeekdays: 'Choose fewer days off' });
  const slots = new Set(planSlots(input.menuBy, input.durationDays, skip));
  const itemIds = [...new Set(input.menu.map((l) => l.itemId))];
  const items = new Map(
    itemIds.length
      ? ctx.db
          .all<{ id: number; name: string; menu: number; sellable: number; is_active: number }>(`SELECT id, name, menu, sellable, is_active FROM items WHERE id IN (${itemIds.join(',')})`)
          .map((r) => [r.id, r])
      : [],
  );
  const menu: PlanMenuInput[] = [];
  for (const l of input.menu) {
    if (!slots.has(l.slot) || !meals.includes(l.meal)) continue; // a day or meal taken out of the plan
    const it = items.get(l.itemId);
    if (!it) throw fail.validation('A dish on the menu was not found. Choose it again.', { menu: 'Dish not found' });
    if (!it.menu && !it.sellable) throw fail.validation(`"${it.name}" is not sold: choose dishes or items from the menu`, { menu: 'Choose a dish' });
    if (!(l.qty > 0) || l.qty > 1000) throw fail.validation(`Enter the quantity of "${it.name}"`, { menu: 'Enter the quantity' });
    menu.push({ ...l, qty: Math.round(l.qty * 1000) / 1000 });
  }
  const desc = input.description?.trim() || null;
  return { name, category, meals, skip, hsn, menu, desc };
}

export function savePlan(ctx: Ctx, id: number | null, input: PlanInput): Plan {
  assertCan(ctx, 'items.manage', 'You are not allowed to change subscription plans. Ask the owner for permission.');
  const c = cleanPlan(ctx, input, id);
  const before = id ? getPlanRow(ctx, id) : null;
  const at = now(ctx);
  let itemId: number;
  if (before) {
    itemId = before.item_id;
    const clash = ctx.db.get<{ id: number }>('SELECT id FROM items WHERE name = ? AND id <> ?', [c.name, itemId]);
    if (clash) throw fail.validation(`An item named "${c.name}" already exists: give the plan another name`, { name: 'Name already used' });
    ctx.db.run('UPDATE items SET name = ?, rate = ?, gst_rate = ?, hsn = ?, category = ?, updated_at = ? WHERE id = ?', [c.name, input.price, input.gstRate ?? null, c.hsn, c.category, at, itemId]);
  } else {
    // The plan is billed as an item at its price, so any cashier can sell it; it is not offered on the billing screen.
    itemId = createItem(ctx, { name: c.name, unit: 'pass', rate: input.price, category: c.category, gstRate: input.gstRate ?? null, hsn: c.hsn, trackStock: false, sellable: false }).id;
  }
  const cols = {
    name: c.name,
    category: c.category,
    duration_days: input.durationDays,
    price: input.price,
    gst_rate: input.gstRate ?? null,
    hsn: c.hsn,
    meals: JSON.stringify(c.meals),
    menu_by: input.menuBy,
    skip_weekdays: JSON.stringify(c.skip),
    order_type: input.orderType,
    description: c.desc,
  };
  let planId: number;
  if (before) {
    ctx.db.update('sub_plans', before.id, { ...cols, updated_at: at });
    planId = before.id;
  } else {
    planId = ctx.db.insert('sub_plans', { ...cols, item_id: itemId, created_at: at });
  }
  ctx.db.run('DELETE FROM sub_plan_menu WHERE plan_id = ?', [planId]);
  const lineNo = new Map<string, number>();
  for (const l of c.menu) {
    const k = `${l.slot}|${l.meal}`;
    const n = (lineNo.get(k) ?? 0) + 1;
    lineNo.set(k, n);
    ctx.db.insert('sub_plan_menu', { plan_id: planId, slot: l.slot, meal: l.meal, line_no: n, item_id: l.itemId, qty: l.qty });
  }
  logActivity(
    ctx,
    before ? 'sub_plan.update' : 'sub_plan.create',
    `${before ? 'Changed' : 'Added'} subscription plan "${c.name}" (${c.category}, ${input.durationDays} days, ${formatINR(input.price)})`,
    { entityType: 'sub_plan', entityId: planId },
  );
  return getPlan(ctx, planId);
}

export function setPlanActive(ctx: Ctx, id: number, active: boolean): Plan {
  assertCan(ctx, 'items.manage', 'You are not allowed to change subscription plans. Ask the owner for permission.');
  const r = getPlanRow(ctx, id);
  ctx.db.update('sub_plans', id, { is_active: active ? 1 : 0, updated_at: now(ctx) });
  logActivity(ctx, 'sub_plan.update', `${active ? 'Started selling' : 'Stopped selling'} subscription plan "${r.name}"`, { entityType: 'sub_plan', entityId: id });
  return getPlan(ctx, id);
}

/* ------------------------------------------------------------------ */
/* Subscriptions (sales)                                               */
/* ------------------------------------------------------------------ */

/** The service dates of a pass: `days` dates from the start, leaving out the weekdays off. */
export function serviceDates(start: string, days: number, skipWeekdays: number[]): string[] {
  const out: string[] = [];
  let d = start;
  for (let guard = 0; out.length < days && guard < 3000; guard++) {
    if (!skipWeekdays.includes(dayOfWeek(d))) out.push(d);
    d = addDays(d, 1);
  }
  return out;
}

export interface SellInput {
  planId: number;
  customerId: number;
  startDate: string;
  /** Date of the bill (defaults to today). */
  date?: string | null;
  payments: BillPaymentInput[];
  notes?: string | null;
}

interface SubRow {
  id: number;
  sub_no: string;
  plan_id: number | null;
  plan_name: string;
  category: string;
  customer_id: number;
  start_date: string;
  end_date: string;
  duration_days: number;
  meals: string;
  skip_weekdays: string;
  order_type: SubOrderType;
  price: number;
  bill_id: number | null;
  status: 'active' | 'cancelled';
  notes: string | null;
  created_by: number | null;
  created_at: string;
  cancelled_at: string | null;
  cancel_reason: string | null;
}

export interface SubMealItem {
  itemId: number | null;
  itemName: string;
  qty: number;
}

export interface SubMeal {
  id: number;
  dayNo: number;
  date: string;
  meal: string;
  mealNo: number;
  status: MealStatus;
  servedAt: string | null;
  note: string | null;
  items: SubMealItem[];
}

export interface SubPayment {
  kind: 'bill' | 'receipt';
  id: number;
  no: string;
  date: string;
  mode: string;
  amount: number;
}

export interface MealCounts {
  total: number;
  served: number;
  skipped: number;
  cancelled: number;
  pending: number;
}

export interface Subscription {
  id: number;
  subNo: string;
  planId: number | null;
  planName: string;
  category: string;
  customer: { id: number; name: string; phone: string | null; address: string | null };
  startDate: string;
  endDate: string;
  durationDays: number;
  meals: string[];
  skipWeekdays: number[];
  orderType: SubOrderType;
  price: number;
  paid: number;
  due: number;
  bill: { id: number; billNo: string; status: 'active' | 'cancelled' } | null;
  status: 'active' | 'cancelled';
  state: SubscriptionState;
  notes: string | null;
  createdAt: string;
  createdByName: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  counts: MealCounts;
  payments: SubPayment[];
  days: Array<{ dayNo: number; date: string; meals: SubMeal[] }>;
  warnings?: string[];
}

function getSubRow(ctx: Ctx, id: number): SubRow {
  const r = ctx.db.get<SubRow>('SELECT * FROM subscriptions WHERE id = ?', [id]);
  if (!r) throw fail.notFound('Subscription');
  return r;
}

function mealCounts(ctx: Ctx, ids: number[]): Map<number, MealCounts> {
  const out = new Map<number, MealCounts>();
  if (!ids.length) return out;
  for (const r of ctx.db.all<{ subscription_id: number; status: MealStatus; n: number }>(
    `SELECT subscription_id, status, COUNT(*) AS n FROM sub_meals WHERE subscription_id IN (${ids.join(',')}) GROUP BY subscription_id, status`,
  )) {
    const c = out.get(r.subscription_id) ?? { total: 0, served: 0, skipped: 0, cancelled: 0, pending: 0 };
    c[r.status] += r.n;
    c.total += r.n;
    out.set(r.subscription_id, c);
  }
  return out;
}

/** Money received for subscriptions: on their bill, plus receipts linked to them. */
function paidAmounts(ctx: Ctx, rows: SubRow[]): Map<number, number> {
  const out = new Map<number, number>();
  const billIds = rows.map((r) => r.bill_id).filter((x): x is number => !!x);
  const billPaid = new Map(
    billIds.length
      ? ctx.db.all<{ id: number; paid: number; status: string }>(`SELECT id, paid, status FROM bills WHERE id IN (${billIds.join(',')})`).map((b) => [b.id, b.status === 'active' ? b.paid : 0])
      : [],
  );
  const ids = rows.map((r) => r.id);
  const receipts = new Map(
    ids.length
      ? ctx.db
          .all<{ subscription_id: number; amt: number }>(
            `SELECT subscription_id, SUM(amount + discount) AS amt FROM customer_receipts WHERE status = 'active' AND subscription_id IN (${ids.join(',')}) GROUP BY subscription_id`,
          )
          .map((r) => [r.subscription_id, r.amt])
      : [],
  );
  for (const r of rows) out.set(r.id, (r.bill_id ? (billPaid.get(r.bill_id) ?? 0) : 0) + (receipts.get(r.id) ?? 0));
  return out;
}

function stateOf(r: SubRow, c: MealCounts | undefined, td: string): SubscriptionState {
  if (r.status === 'cancelled') return 'cancelled';
  if (td < r.start_date) return 'upcoming';
  if (!c || c.pending === 0 || td > r.end_date) return 'completed';
  return 'active';
}

function readMeals(ctx: Ctx, where: string, params: unknown[]): SubMeal[] {
  const meals = ctx.db.all<{ id: number; day_no: number; date: string; meal: string; meal_no: number; status: MealStatus; served_at: string | null; note: string | null }>(
    `SELECT id, day_no, date, meal, meal_no, status, served_at, note FROM sub_meals WHERE ${where} ORDER BY date, meal_no, id`,
    params,
  );
  const items = new Map<number, SubMealItem[]>();
  if (meals.length) {
    for (const it of ctx.db.all<{ meal_id: number; item_id: number | null; item_name: string; qty: number }>(
      `SELECT meal_id, item_id, item_name, qty FROM sub_meal_items WHERE meal_id IN (${meals.map((m) => m.id).join(',')}) ORDER BY meal_id, line_no`,
    )) {
      const list = items.get(it.meal_id) ?? [];
      list.push({ itemId: it.item_id, itemName: it.item_name, qty: it.qty });
      items.set(it.meal_id, list);
    }
  }
  return meals.map((m) => ({
    id: m.id,
    dayNo: m.day_no,
    date: m.date,
    meal: m.meal,
    mealNo: m.meal_no,
    status: m.status,
    servedAt: m.served_at,
    note: m.note,
    items: items.get(m.id) ?? [],
  }));
}

export function getSubscription(ctx: Ctx, id: number): Subscription {
  const r = getSubRow(ctx, id);
  const cust = getCustomerRow(ctx, r.customer_id);
  const counts = mealCounts(ctx, [r.id]).get(r.id) ?? { total: 0, served: 0, skipped: 0, cancelled: 0, pending: 0 };
  const paid = paidAmounts(ctx, [r]).get(r.id) ?? 0;
  const payments: SubPayment[] = [];
  let bill: Subscription['bill'] = null;
  if (r.bill_id) {
    const b = getBill(ctx, r.bill_id);
    bill = { id: b.id, billNo: b.billNo, status: b.status };
    if (b.status === 'active') for (const p of b.payments) payments.push({ kind: 'bill', id: b.id, no: b.billNo, date: b.date, mode: p.mode, amount: p.amount });
  }
  for (const p of ctx.db.all<{ id: number; receipt_no: string; date: string; mode: string; amount: number; discount: number }>(
    "SELECT id, receipt_no, date, mode, amount, discount FROM customer_receipts WHERE subscription_id = ? AND status = 'active' ORDER BY date, id",
    [r.id],
  )) {
    payments.push({ kind: 'receipt', id: p.id, no: p.receipt_no, date: p.date, mode: p.mode, amount: p.amount + p.discount });
  }
  const meals = readMeals(ctx, 'subscription_id = ?', [r.id]);
  const days: Subscription['days'] = [];
  for (const m of meals) {
    const last = days[days.length - 1];
    if (last && last.date === m.date) last.meals.push(m);
    else days.push({ dayNo: m.dayNo, date: m.date, meals: [m] });
  }
  const createdByName = r.created_by ? ctx.db.value<string | null>('SELECT full_name FROM users WHERE id = ?', [r.created_by], null) : null;
  return {
    id: r.id,
    subNo: r.sub_no,
    planId: r.plan_id,
    planName: r.plan_name,
    category: r.category,
    customer: { id: cust.id, name: cust.name, phone: cust.phone, address: cust.address },
    startDate: r.start_date,
    endDate: r.end_date,
    durationDays: r.duration_days,
    meals: json<string[]>(r.meals, []),
    skipWeekdays: json<number[]>(r.skip_weekdays, []),
    orderType: r.order_type,
    price: r.price,
    paid,
    due: Math.max(0, r.price - paid),
    bill,
    status: r.status,
    state: stateOf(r, counts, today(ctx)),
    notes: r.notes,
    createdAt: r.created_at,
    createdByName,
    cancelledAt: r.cancelled_at,
    cancelReason: r.cancel_reason,
    counts,
    payments,
    days,
  };
}

export function sellSubscription(ctx: Ctx, input: SellInput): Subscription {
  const plan = getPlan(ctx, input.planId);
  if (!plan.isActive) throw fail.validation(`Plan "${plan.name}" is not being sold now. Turn it on first.`);
  const cust = getCustomerRow(ctx, input.customerId);
  if (!cust.is_active) throw fail.validation(`${cust.name} is marked inactive. Turn the customer on first.`);
  if (!isValidISODate(input.startDate)) throw fail.validation('Choose the start date', { startDate: 'Choose the start date' });
  const dates = serviceDates(input.startDate, plan.durationDays, plan.skipWeekdays);
  const end = dates[dates.length - 1];
  const num = nextDocNumber(ctx, 'subscription', input.date || today(ctx));
  const bill = createBill(ctx, {
    date: input.date ?? null,
    customerId: cust.id,
    items: [{ itemId: plan.itemId, itemName: plan.name, unit: 'pass', qty: 1, rate: plan.price }],
    payments: input.payments,
    remarks: `Subscription ${num.number}: ${plan.durationDays} days, ${formatDate(input.startDate)} to ${formatDate(end)}`,
    orderType: null,
  });
  const id = ctx.db.insert('subscriptions', {
    sub_no: num.number,
    seq: num.seq,
    fy_start: num.fyStart,
    plan_id: plan.id,
    plan_name: plan.name,
    category: plan.category,
    customer_id: cust.id,
    start_date: input.startDate,
    end_date: end,
    duration_days: plan.durationDays,
    meals: JSON.stringify(plan.meals),
    skip_weekdays: JSON.stringify(plan.skipWeekdays),
    order_type: plan.orderType,
    price: bill.total,
    bill_id: bill.id,
    notes: input.notes?.trim() || null,
    created_by: currentUserId(ctx),
    created_at: now(ctx),
  });
  // Every meal of the pass, with the plan's dishes for that day (or weekday).
  const bySlot = new Map<string, PlanMenuLine[]>();
  for (const l of plan.menu) {
    const k = `${l.slot}|${l.meal}`;
    bySlot.set(k, [...(bySlot.get(k) ?? []), l]);
  }
  dates.forEach((date, i) => {
    const slot = plan.menuBy === 'weekday' ? dayOfWeek(date) : i + 1;
    plan.meals.forEach((meal, mi) => {
      const mealId = ctx.db.insert('sub_meals', { subscription_id: id, day_no: i + 1, date, meal, meal_no: mi + 1 });
      (bySlot.get(`${slot}|${meal}`) ?? []).forEach((l, li) => {
        ctx.db.insert('sub_meal_items', { meal_id: mealId, line_no: li + 1, item_id: l.itemId, item_name: l.itemName, qty: l.qty });
      });
    });
  });
  logActivity(ctx, 'subscription.create', `Sold ${plan.name} (${num.number}) to ${cust.name} for ${formatINR(bill.total)}: ${formatDate(input.startDate)} to ${formatDate(end)}`, {
    entityType: 'subscription',
    entityId: id,
    details: { billId: bill.id, total: bill.total },
  });
  return { ...getSubscription(ctx, id), warnings: bill.warnings };
}

export interface SubscriptionListRow {
  id: number;
  subNo: string;
  customerId: number;
  customerName: string;
  customerPhone: string | null;
  planName: string;
  category: string;
  startDate: string;
  endDate: string;
  price: number;
  paid: number;
  due: number;
  counts: MealCounts;
  state: SubscriptionState;
}

export function listSubscriptions(ctx: Ctx, q: { q?: string | null; state?: SubscriptionState | null; customerId?: number | null }): SubscriptionListRow[] {
  const where: string[] = [];
  const params: unknown[] = [];
  if (q.customerId) {
    where.push('s.customer_id = ?');
    params.push(q.customerId);
  }
  const t = q.q?.trim();
  if (t) {
    where.push('(s.sub_no LIKE ? OR c.name LIKE ? OR c.phone LIKE ? OR s.plan_name LIKE ? OR s.category LIKE ?)');
    const like = `%${t}%`;
    params.push(like, like, like, like, like);
  }
  const rows = ctx.db.all<SubRow & { customer_name: string; customer_phone: string | null }>(
    `SELECT s.*, c.name AS customer_name, c.phone AS customer_phone FROM subscriptions s JOIN customers c ON c.id = s.customer_id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY s.start_date DESC, s.id DESC LIMIT 2000`,
    params,
  );
  const counts = mealCounts(
    ctx,
    rows.map((r) => r.id),
  );
  const paid = paidAmounts(ctx, rows);
  const td = today(ctx);
  return rows
    .map((r) => {
      const c = counts.get(r.id) ?? { total: 0, served: 0, skipped: 0, cancelled: 0, pending: 0 };
      const p = paid.get(r.id) ?? 0;
      return {
        id: r.id,
        subNo: r.sub_no,
        customerId: r.customer_id,
        customerName: r.customer_name,
        customerPhone: r.customer_phone,
        planName: r.plan_name,
        category: r.category,
        startDate: r.start_date,
        endDate: r.end_date,
        price: r.price,
        paid: p,
        due: r.status === 'cancelled' ? 0 : Math.max(0, r.price - p),
        counts: c,
        state: stateOf(r, c, td),
      };
    })
    .filter((r) => !q.state || r.state === q.state);
}

function assertActive(r: SubRow, what: string): void {
  if (r.status === 'cancelled') throw fail.validation(`Subscription ${r.sub_no} is cancelled: its meals cannot be ${what}.`);
}

export interface PaymentInput {
  amount: number;
  mode: SettlementMode;
  accountId?: number | null;
  reference?: string | null;
  date?: string | null;
}

/** A payment received later for a subscription: a receipt from the customer, linked to it. */
export function recordPayment(ctx: Ctx, id: number, input: PaymentInput): Subscription {
  const r = getSubRow(ctx, id);
  if (r.status === 'cancelled') throw fail.validation(`Subscription ${r.sub_no} is cancelled.`);
  const sub = getSubscription(ctx, id);
  if (sub.due <= 0) throw fail.validation(`Subscription ${r.sub_no} is fully paid.`);
  if (input.amount > sub.due) throw fail.validation(`Only ${formatINR(sub.due)} is due on ${r.sub_no}.`, { amount: `At most ${formatINR(sub.due)}` });
  const rc = createReceipt(ctx, {
    customerId: r.customer_id,
    date: input.date ?? null,
    amount: input.amount,
    mode: input.mode,
    accountId: input.accountId ?? null,
    reference: input.reference ?? null,
    remarks: `Subscription ${r.sub_no} (${r.plan_name})`,
  });
  ctx.db.run('UPDATE customer_receipts SET subscription_id = ? WHERE id = ?', [id, rc.id]);
  logActivity(ctx, 'subscription.payment', `Received ${formatINR(input.amount)} for subscription ${r.sub_no} (${rc.receiptNo})`, { entityType: 'subscription', entityId: id });
  return getSubscription(ctx, id);
}

function mealRow(ctx: Ctx, mealId: number) {
  const m = ctx.db.get<{ id: number; subscription_id: number; date: string; meal: string; status: MealStatus }>('SELECT id, subscription_id, date, meal, status FROM sub_meals WHERE id = ?', [
    mealId,
  ]);
  if (!m) throw fail.notFound('Meal');
  return m;
}

/** Stock a served meal takes out: its dishes' recipes and packaging, and dishes that are stocked themselves. */
function mealMoves(ctx: Ctx, mealId: number, orderType: SubOrderType): MoveInput[] {
  const lines = ctx.db.all<{ line_no: number; item_id: number | null; item_name: string; qty: number }>('SELECT line_no, item_id, item_name, qty FROM sub_meal_items WHERE meal_id = ? ORDER BY line_no', [
    mealId,
  ]);
  const own: MoveInput[] = lines.filter((l) => l.item_id).map((l) => ({ itemId: l.item_id!, qty: -l.qty, kind: 'sale', line: l.line_no }));
  const recipe = recipeMoves(
    ctx,
    lines.map((l) => ({ itemId: l.item_id, qty: l.qty, lineNo: l.line_no, name: l.item_name })),
    { force: true, orderType },
  );
  return [...own, ...recipe];
}

/**
 * Mark meals served (stock goes out, dated the day of the meal), skipped (the customer did not take it)
 * or back to pending. Meals of later days cannot be served yet.
 */
export function setMealsStatus(ctx: Ctx, mealIds: number[], status: 'served' | 'skipped' | 'pending', note?: string | null): { changed: number; warnings: string[] } {
  const td = today(ctx);
  const tracked = stockEnabled(ctx);
  const warnings: string[] = [];
  const subs = new Map<number, SubRow>();
  let changed = 0;
  for (const mealId of [...new Set(mealIds)]) {
    const m = mealRow(ctx, mealId);
    const sub = subs.get(m.subscription_id) ?? getSubRow(ctx, m.subscription_id);
    subs.set(sub.id, sub);
    assertActive(sub, 'changed');
    if (m.status === 'cancelled') throw fail.validation('This meal was cancelled with the subscription.');
    if (m.status === status) continue;
    if (status === 'served' && m.date > td) throw fail.validation(`The ${m.meal} of ${formatDate(m.date)} cannot be marked served before that day.`);
    if (status === 'served') {
      const moves = tracked ? mealMoves(ctx, m.id, sub.order_type) : [];
      if (moves.length) {
        warnings.push(
          ...shortStockWarnings(
            ctx,
            moves.map((x) => ({ itemId: x.itemId, qty: -x.qty })),
            { sourceType: 'sub_meal', sourceId: m.id },
          ),
        );
        writeDocumentMoves(ctx, 'sub_meal', m.id, m.date, moves);
      }
      ctx.db.update('sub_meals', m.id, { status, served_at: now(ctx), served_by: currentUserId(ctx), ...(note !== undefined ? { note: note?.trim() || null } : {}) });
    } else {
      if (m.status === 'served') removeDocumentMoves(ctx, 'sub_meal', m.id);
      ctx.db.update('sub_meals', m.id, { status, served_at: null, served_by: null, ...(note !== undefined ? { note: note?.trim() || null } : {}) });
    }
    changed++;
  }
  if (changed) {
    const verb = status === 'served' ? 'Served' : status === 'skipped' ? 'Skipped' : 'Reopened';
    for (const sub of subs.values()) {
      logActivity(ctx, 'subscription.meal', `${verb} ${changed === 1 ? 'a meal' : `${changed} meals`} of subscription ${sub.sub_no}`, { entityType: 'subscription', entityId: sub.id });
    }
  }
  return { changed, warnings: [...new Set(warnings)] };
}

/** Change the dishes of one meal of a subscription (meal-wise planning for this customer). */
export function setMealItems(ctx: Ctx, mealId: number, items: Array<{ itemId: number; qty: number }>, note?: string | null): SubMeal {
  const m = mealRow(ctx, mealId);
  const sub = getSubRow(ctx, m.subscription_id);
  assertActive(sub, 'changed');
  if (m.status !== 'pending') throw fail.validation('Only meals not served yet can be changed. Mark it pending first.');
  const ids = [...new Set(items.map((i) => i.itemId))];
  const names = new Map(
    ids.length ? ctx.db.all<{ id: number; name: string; menu: number; sellable: number }>(`SELECT id, name, menu, sellable FROM items WHERE id IN (${ids.join(',')})`).map((r) => [r.id, r]) : [],
  );
  ctx.db.run('DELETE FROM sub_meal_items WHERE meal_id = ?', [m.id]);
  items.forEach((it, i) => {
    const row = names.get(it.itemId);
    if (!row) throw fail.validation('A dish was not found. Choose it again.');
    if (!row.menu && !row.sellable) throw fail.validation(`"${row.name}" is not sold: choose dishes or items from the menu`);
    if (!(it.qty > 0)) throw fail.validation(`Enter the quantity of "${row.name}"`);
    ctx.db.insert('sub_meal_items', { meal_id: m.id, line_no: i + 1, item_id: row.id, item_name: row.name, qty: Math.round(it.qty * 1000) / 1000 });
  });
  if (note !== undefined) ctx.db.update('sub_meals', m.id, { note: note?.trim() || null });
  logActivity(ctx, 'subscription.meal', `Changed the ${m.meal} of ${formatDate(m.date)} on subscription ${sub.sub_no}`, { entityType: 'subscription', entityId: sub.id });
  return readMeals(ctx, 'id = ?', [m.id])[0];
}

/** Cancel a subscription: its pending meals are cancelled; with `cancelBill`, its bill too (nothing served yet). */
export function cancelSubscription(ctx: Ctx, id: number, input: { reason: string; cancelBill?: boolean }): Subscription {
  const r = getSubRow(ctx, id);
  if (r.status === 'cancelled') throw fail.validation(`Subscription ${r.sub_no} is already cancelled.`);
  const why = input.reason.trim();
  if (!why) throw fail.validation('Enter the reason for cancelling', { reason: 'Enter a reason' });
  const served = ctx.db.value<number>("SELECT COUNT(*) FROM sub_meals WHERE subscription_id = ? AND status = 'served'", [id], 0);
  if (input.cancelBill && served) throw fail.validation(`${served} meal${served === 1 ? ' was' : 's were'} served already, so the bill stays. Refund the rest with a sales return if needed.`);
  ctx.db.update('subscriptions', id, { status: 'cancelled', cancelled_by: currentUserId(ctx), cancelled_at: now(ctx), cancel_reason: why, updated_at: now(ctx) });
  ctx.db.run("UPDATE sub_meals SET status = 'cancelled' WHERE subscription_id = ? AND status = 'pending'", [id]);
  if (input.cancelBill && r.bill_id) {
    const b = getBill(ctx, r.bill_id);
    if (b.status === 'active') cancelBill(ctx, b.id, `Subscription ${r.sub_no} cancelled: ${why}`);
  }
  logActivity(ctx, 'subscription.cancel', `Cancelled subscription ${r.sub_no} (${r.plan_name}): ${why}`, { entityType: 'subscription', entityId: id, details: { reason: why } });
  return getSubscription(ctx, id);
}

/* ------------------------------------------------------------------ */
/* Kitchen list                                                        */
/* ------------------------------------------------------------------ */

export interface DayMeal extends SubMeal {
  subscriptionId: number;
  subNo: string;
  planName: string;
  customerName: string;
  customerPhone: string | null;
  orderType: SubOrderType;
}

export interface DaySheet {
  date: string;
  meals: DayMeal[];
  /** What to cook: dishes per meal, summed over all subscriptions (meals not skipped). */
  dishes: Array<{ meal: string; itemName: string; qty: number }>;
}

/** All meals of running subscriptions on a day, and the dishes to make. */
export function daySheet(ctx: Ctx, date: string): DaySheet {
  if (!isValidISODate(date)) throw fail.validation('Choose a date');
  const subs = new Map(
    ctx.db
      .all<{ id: number; sub_no: string; plan_name: string; order_type: SubOrderType; name: string; phone: string | null }>(
        `SELECT s.id, s.sub_no, s.plan_name, s.order_type, c.name, c.phone FROM subscriptions s JOIN customers c ON c.id = s.customer_id
          WHERE s.status = 'active' AND s.start_date <= ? AND s.end_date >= ?`,
        [date, date],
      )
      .map((r) => [r.id, r]),
  );
  if (!subs.size) return { date, meals: [], dishes: [] };
  const meals = readMeals(ctx, `date = ? AND status <> 'cancelled' AND subscription_id IN (${[...subs.keys()].join(',')})`, [date]).map((m) => {
    const id = ctx.db.value<number>('SELECT subscription_id FROM sub_meals WHERE id = ?', [m.id]);
    const s = subs.get(id)!;
    return { ...m, subscriptionId: id, subNo: s.sub_no, planName: s.plan_name, customerName: s.name, customerPhone: s.phone, orderType: s.order_type };
  });
  meals.sort((a, b) => a.mealNo - b.mealNo || a.meal.localeCompare(b.meal) || a.customerName.localeCompare(b.customerName));
  const sum = new Map<string, { meal: string; itemName: string; qty: number; order: number }>();
  for (const m of meals) {
    if (m.status === 'skipped') continue;
    for (const it of m.items) {
      const k = `${m.meal}|${it.itemName}`;
      const e = sum.get(k) ?? { meal: m.meal, itemName: it.itemName, qty: 0, order: m.mealNo };
      e.qty = Math.round((e.qty + it.qty) * 1000) / 1000;
      sum.set(k, e);
    }
  }
  const dishes = [...sum.values()].sort((a, b) => a.order - b.order || a.meal.localeCompare(b.meal) || a.itemName.localeCompare(b.itemName)).map(({ order: _o, ...d }) => d);
  return { date, meals, dishes };
}

/** "Veg Thali x 2, Buttermilk" */
export function mealItemsText(items: SubMealItem[]): string {
  return items.map((i) => (i.qty === 1 ? i.itemName : `${i.itemName} x ${formatQty(i.qty)}`)).join(', ');
}
