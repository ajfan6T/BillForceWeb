import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { BillforceApp } from '../src/core/app';
import { addDays, dayOfWeek } from '../src/shared/dates';
import { call, fails, makeApp, register, today } from './helpers';

function movesOf(app: BillforceApp, t: string, mealId: number): string[] {
  return app
    .ctx(t)
    .db.all<{ name: string; qty: number }>(
      "SELECT i.name, SUM(m.qty) AS qty FROM stock_moves m JOIN items i ON i.id = m.item_id WHERE m.source_type = 'sub_meal' AND m.source_id = ? GROUP BY i.name ORDER BY i.name",
      [mealId],
    )
    .map((r) => `${r.name} ${Math.round(r.qty * 1000) / 1000}`);
}

async function setUp() {
  const env = makeApp();
  const { app } = env;
  const t = await register(app, 'Tiffin House');
  await call(app, 'settings.update', { section: 'stock', values: { enabled: true } }, t);
  await call(app, 'settings.update', { section: 'menu', values: { enabled: true } }, t);
  const rice = (await call(app, 'menu.createIngredient', { name: 'Rice', unit: 'kg' }, t)).id as number;
  const box = (await call(app, 'menu.createIngredient', { name: 'Meal box', unit: 'pcs', packaging: true }, t)).id as number;
  const thali = await call(app, 'menu.save', { name: 'Veg Thali', rate: 12000, recipe: [{ ingredientId: rice, qty: 200, unit: 'g' }], packaging: [{ itemId: box, qty: 1, applies: 'parcel' }] }, t);
  const juice = await call(app, 'menu.save', { name: 'Orange Juice', rate: 6000, recipe: [] }, t);
  const customer = await call(app, 'customers.create', { name: 'Anita Rao', phone: '98450 12345' }, t);
  return { ...env, t, thali: thali.item.id as number, juice: juice.item.id as number, customer: customer.id as number };
}

test('a meal pass planned day by day: sale, meals served / skipped / changed, stock, payments and cancelling', async () => {
  const { app, close, t, thali, juice, customer } = await setUp();
  try {
    const menu = [1, 2, 3, 4, 5].map((d) => ({ slot: d, meal: 'Lunch', itemId: thali, qty: 1 }));
    const plan = await call(
      app,
      'subscriptions.savePlan',
      { name: 'Lunch & Dinner 5 days', category: 'Meal Pass', durationDays: 5, price: 150000, meals: ['Lunch', 'Dinner'], menuBy: 'day', skipWeekdays: [], orderType: 'parcel', menu: [...menu, { slot: 2, meal: 'Dinner', itemId: juice, qty: 2 }] },
      t,
    );
    assert.equal(plan.menu.length, 6);
    assert.equal(plan.unplanned, 4);
    // The plan is billed as an item that the billing screen does not offer, and it is no ingredient.
    assert.ok(!(await call(app, 'menu.ingredients', undefined, t)).some((i: any) => i.name === plan.name));
    assert.equal(await fails(app, 'subscriptions.savePlan', { ...plan, id: null, menu: [] }, t), 'VALIDATION'); // same name

    const start = addDays(today, -1);
    const sub = await call(app, 'subscriptions.sell', { planId: plan.id, customerId: customer, startDate: start, payments: [{ mode: 'cash', amount: 50000 }] }, t);
    assert.match(sub.subNo, /^SUB\//);
    assert.equal(sub.price, 150000);
    assert.equal(sub.paid, 50000);
    assert.equal(sub.due, 100000);
    assert.equal(sub.endDate, addDays(start, 4));
    assert.equal(sub.days.length, 5);
    assert.deepEqual(sub.counts, { total: 10, served: 0, skipped: 0, cancelled: 0, pending: 10 });
    assert.deepEqual(sub.days[1].meals.map((m: any) => [m.meal, m.items.map((i: any) => `${i.itemName} ${i.qty}`).join()]), [
      ['Lunch', 'Veg Thali 1'],
      ['Dinner', 'Orange Juice 2'],
    ]);
    assert.equal(sub.state, 'active');

    // The bill: on the customer's account, with only the subscription changing it.
    const bill = await call(app, 'sales.get', { id: sub.bill.id }, t);
    assert.equal(bill.total, 150000);
    assert.equal(bill.credit, 100000);
    assert.equal(bill.orderType, null);
    assert.equal(await fails(app, 'sales.cancel', { id: bill.id, reason: 'x' }, t), 'VALIDATION');

    // Serving day 1's lunch takes its rice and parcel box out of stock, dated that day.
    const day1Lunch = sub.days[0].meals[0];
    const served = await call(app, 'subscriptions.setMeals', { mealIds: [day1Lunch.id], status: 'served' }, t);
    assert.equal(served.changed, 1);
    assert.ok(served.warnings.some((w: string) => w.includes('Rice')));
    assert.deepEqual(movesOf(app, t, day1Lunch.id), ['Meal box -1', 'Rice -0.2']);
    assert.equal(app.ctx(t).db.value('SELECT date FROM stock_moves WHERE source_type = ? AND source_id = ? LIMIT 1', ['sub_meal', day1Lunch.id]), start);
    // Meals of later days cannot be served yet; undoing a served meal puts the stock back.
    assert.equal(await fails(app, 'subscriptions.setMeals', { mealIds: [sub.days[3].meals[0].id], status: 'served' }, t), 'VALIDATION');
    await call(app, 'subscriptions.setMeals', { mealIds: [day1Lunch.id], status: 'pending' }, t);
    assert.deepEqual(movesOf(app, t, day1Lunch.id), []);
    await call(app, 'subscriptions.setMeals', { mealIds: [day1Lunch.id], status: 'served' }, t);
    await call(app, 'subscriptions.setMeals', { mealIds: [sub.days[0].meals[1].id], status: 'skipped', note: 'Out of town' }, t);

    // This customer's day-2 lunch is changed to juice.
    const changed = await call(app, 'subscriptions.mealItems', { mealId: sub.days[1].meals[0].id, items: [{ itemId: juice, qty: 1 }] }, t);
    assert.deepEqual(changed.items.map((i: any) => i.itemName), ['Orange Juice']);
    assert.equal(await fails(app, 'subscriptions.mealItems', { mealId: day1Lunch.id, items: [] }, t), 'VALIDATION'); // served already

    // Kitchen list for today (day 2): one juice for lunch, two for dinner.
    const sheet = await call(app, 'subscriptions.day', { date: today }, t);
    assert.deepEqual(sheet.dishes, [
      { meal: 'Lunch', itemName: 'Orange Juice', qty: 1 },
      { meal: 'Dinner', itemName: 'Orange Juice', qty: 2 },
    ]);
    assert.equal(sheet.meals[0].customerName, 'Anita Rao');

    // The rest is paid later: a receipt linked to the subscription.
    assert.equal(await fails(app, 'subscriptions.pay', { id: sub.id, mode: 'upi', amount: 100001 }, t), 'VALIDATION');
    const paid = await call(app, 'subscriptions.pay', { id: sub.id, mode: 'upi', amount: 100000 }, t);
    assert.equal(paid.due, 0);
    assert.deepEqual(paid.payments.map((p: any) => [p.kind, p.mode, p.amount]), [
      ['bill', 'cash', 50000],
      ['receipt', 'upi', 100000],
    ]);
    assert.equal((await call(app, 'customers.get', { id: customer }, t)).balance, 0);

    const list = await call(app, 'subscriptions.list', { state: 'active' }, t);
    assert.equal(list.length, 1);
    assert.deepEqual([list[0].counts.served, list[0].counts.skipped, list[0].counts.pending], [1, 1, 8]);

    // Cancelling after a meal was served keeps the bill; the meals left are cancelled.
    assert.equal(await fails(app, 'subscriptions.cancel', { id: sub.id, reason: 'Moved away', cancelBill: true }, t), 'VALIDATION');
    const cancelled = await call(app, 'subscriptions.cancel', { id: sub.id, reason: 'Moved away' }, t);
    assert.equal(cancelled.state, 'cancelled');
    assert.deepEqual(cancelled.counts, { total: 10, served: 1, skipped: 1, cancelled: 8, pending: 0 });
    assert.equal((await call(app, 'sales.get', { id: bill.id }, t)).status, 'active');
    assert.equal(await fails(app, 'subscriptions.setMeals', { mealIds: [day1Lunch.id], status: 'pending' }, t), 'VALIDATION');
  } finally {
    close();
  }
});

test('a weekly menu with Sundays off, and cancelling a pass not started yet with its bill', async () => {
  const { app, close, t, thali, juice, customer } = await setUp();
  try {
    // Monday to Saturday: thali, juice on Wednesdays and Saturdays.
    const menu = [1, 2, 3, 4, 5, 6].map((d) => ({ slot: d, meal: 'Lunch', itemId: d === 3 || d === 6 ? juice : thali, qty: 1 }));
    const plan = await call(
      app,
      'subscriptions.savePlan',
      { name: 'Weekday Lunch 14', category: 'Meal Pass', durationDays: 14, price: 280000, meals: ['Lunch'], menuBy: 'weekday', skipWeekdays: [0], orderType: 'dine_in', menu: [...menu, { slot: 0, meal: 'Lunch', itemId: thali, qty: 1 }] },
      t,
    );
    assert.equal(plan.menu.length, 6); // nothing on Sundays
    assert.equal(plan.unplanned, 0);
    const start = addDays(today, 3);
    const sub = await call(app, 'subscriptions.sell', { planId: plan.id, customerId: customer, startDate: start, payments: [{ mode: 'upi', amount: 280000 }] }, t);
    assert.equal(sub.state, 'upcoming');
    assert.equal(sub.days.length, 14);
    assert.ok(sub.days.every((d: any) => dayOfWeek(d.date) !== 0));
    for (const d of sub.days) {
      const w = dayOfWeek(d.date);
      assert.equal(d.meals[0].items[0].itemName, w === 3 || w === 6 ? 'Orange Juice' : 'Veg Thali');
    }
    assert.ok(sub.endDate > addDays(start, 13)); // two Sundays off

    const cancelled = await call(app, 'subscriptions.cancel', { id: sub.id, reason: 'Changed mind', cancelBill: true }, t);
    assert.equal(cancelled.bill.status, 'cancelled');
    assert.equal(cancelled.paid, 0);
    assert.equal(cancelled.counts.cancelled, 14);
    // The plan can be stopped and started.
    assert.equal((await call(app, 'subscriptions.setPlanActive', { id: plan.id, active: false }, t)).isActive, false);
    assert.equal(await fails(app, 'subscriptions.sell', { planId: plan.id, customerId: customer, startDate: today, payments: [] }, t), 'VALIDATION');
  } finally {
    close();
  }
});
