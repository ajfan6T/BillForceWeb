import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { BillforceApp } from '../src/core/app';
import { call, fails, makeApp, register, today } from './helpers';

/** Stock movements a bill (or purchase) made, as "name qty" sorted, from the database. */
function movesOf(app: BillforceApp, t: string, source: string, id: number): string[] {
  const ctx = app.ctx(t);
  return ctx.db
    .all<{ name: string; qty: number }>(
      'SELECT i.name, SUM(m.qty) AS qty FROM stock_moves m JOIN items i ON i.id = m.item_id WHERE m.source_type = ? AND m.source_id = ? GROUP BY i.name ORDER BY i.name',
      [source, id],
    )
    .map((r) => `${r.name} ${Math.round(r.qty * 1000) / 1000}`);
}

async function setUp() {
  const env = makeApp();
  const { app } = env;
  const t = await register(app, 'Spice Route');
  await call(app, 'settings.update', { section: 'stock', values: { enabled: true } }, t);
  await call(app, 'settings.update', { section: 'menu', values: { enabled: true } }, t);
  const ing = async (name: string, unit: string, packaging = false) => (await call(app, 'menu.createIngredient', { name, unit, packaging }, t)).id as number;
  const ids = {
    chicken: await ing('Chicken', 'kg'),
    curd: await ing('Curd', 'kg'),
    masala: await ing('Masala', 'kg'),
    oil: await ing('Oil', 'ltr'),
    container: await ing('Container', 'pcs', true),
    napkin: await ing('Napkin', 'pcs', true),
    bag: await ing('Carry bag', 'pcs', true),
  };
  return { ...env, t, ids };
}

test('sub-recipes, packaging and dine-in / parcel take the right stock out when a dish is billed', async () => {
  const { app, close, t, ids } = await setUp();
  try {
    // Spice mix: 1 kg batch = 0.8 kg masala + 0.2 ltr oil. Marination: 2 kg batch = 1.6 kg chicken + 300 g curd + 100 g spice mix.
    const spice = await call(app, 'menu.saveSubRecipe', { name: 'Spice mix', unit: 'kg', yieldQty: 1, recipe: [{ ingredientId: ids.masala, qty: 0.8, unit: 'kg' }, { ingredientId: ids.oil, qty: 200, unit: 'ml' }] }, t);
    const marination = await call(
      app,
      'menu.saveSubRecipe',
      {
        name: 'Chicken marination',
        unit: 'kg',
        yieldQty: 2,
        recipe: [
          { ingredientId: ids.chicken, qty: 1.6, unit: 'kg' },
          { ingredientId: ids.curd, qty: 300, unit: 'g' },
          { ingredientId: spice.item.id, qty: 100, unit: 'g' },
        ],
      },
      t,
    );
    assert.equal(marination.yieldQty, 2);
    assert.equal(marination.item.prep, true);
    // A sub-recipe never goes round in a circle.
    assert.equal(
      await fails(app, 'menu.saveSubRecipe', { id: spice.item.id, name: 'Spice mix', unit: 'kg', yieldQty: 1, recipe: [{ ingredientId: marination.item.id, qty: 1, unit: 'kg' }] }, t),
      'VALIDATION',
    );
    // Packaging is not a recipe ingredient, and a recipe ingredient is not packaging.
    assert.equal(await fails(app, 'menu.save', { name: 'X', rate: 100, recipe: [{ ingredientId: ids.bag, qty: 1, unit: 'pcs' }] }, t), 'VALIDATION');
    assert.equal(await fails(app, 'menu.save', { name: 'X', rate: 100, recipe: [], packaging: [{ itemId: ids.oil, qty: 1 }] }, t), 'VALIDATION');

    // Chicken Tikka: 250 g marination + 20 ml oil; 2 napkins always, a container for parcel.
    const tikka = await call(
      app,
      'menu.save',
      {
        name: 'Chicken Tikka',
        rate: 28000,
        recipe: [
          { ingredientId: marination.item.id, qty: 250, unit: 'g' },
          { ingredientId: ids.oil, qty: 20, unit: 'ml' },
        ],
        packaging: [
          { itemId: ids.napkin, qty: 2, applies: 'always' },
          { itemId: ids.container, qty: 1, applies: 'parcel' },
        ],
      },
      t,
    );
    assert.equal(tikka.recipe[0].prep, true);
    assert.deepEqual(
      tikka.packaging.map((p: any) => [p.itemName, p.qty, p.applies]),
      [
        ['Napkin', 2, 'always'],
        ['Container', 1, 'parcel'],
      ],
    );
    // One carry bag for every parcel order.
    await call(app, 'menu.saveOrderPackaging', { lines: [{ itemId: ids.bag, qty: 1, applies: 'parcel' }] }, t);

    // Dine-in, 2 plates: 500 g marination = 0.25 batch -> 400 g chicken, 75 g curd, 25 g spice mix (20 g masala, 5 ml oil) + 40 ml oil.
    const dine = await call(app, 'sales.create', { date: today, orderType: 'dine_in', items: [{ itemId: tikka.item.id, itemName: 'Chicken Tikka', qty: 2, rate: 28000 }], payments: [{ mode: 'cash', amount: 56000 }] }, t);
    assert.deepEqual(movesOf(app, t, 'bill', dine.id), ['Chicken -0.4', 'Curd -0.075', 'Masala -0.02', 'Napkin -4', 'Oil -0.045']);
    assert.equal((await call(app, 'sales.get', { id: dine.id }, t)).orderType, 'dine_in');

    // Parcel, 1 plate: the same food, the same price, plus a container and a carry bag.
    const parcel = await call(app, 'sales.create', { date: today, orderType: 'parcel', items: [{ itemId: tikka.item.id, itemName: 'Chicken Tikka', qty: 1, rate: 28000 }], payments: [{ mode: 'cash', amount: 28000 }] }, t);
    assert.equal(parcel.total, 28000);
    assert.deepEqual(movesOf(app, t, 'bill', parcel.id), ['Carry bag -1', 'Chicken -0.2', 'Container -1', 'Curd -0.038', 'Masala -0.01', 'Napkin -2', 'Oil -0.023']);
    const receipt = await call(app, 'sales.receiptHtml', { id: parcel.id }, t);
    assert.match(typeof receipt === 'string' ? receipt : receipt.html, /Order<\/span><span>Parcel/);

    // Changed to dine-in: the parcel packaging goes back.
    const bill = await call(app, 'sales.get', { id: parcel.id }, t);
    await call(app, 'sales.update', { id: parcel.id, date: today, orderType: 'dine_in', items: [{ itemId: tikka.item.id, itemName: 'Chicken Tikka', qty: 1, rate: 28000 }], payments: [{ mode: 'cash', amount: 28000 }], reason: null }, t);
    assert.ok(bill);
    assert.deepEqual(movesOf(app, t, 'bill', parcel.id), ['Chicken -0.2', 'Curd -0.038', 'Masala -0.01', 'Napkin -2', 'Oil -0.023']);

    // Packaging report: dine-in 6 napkins (4 + 2), nothing for parcel now.
    const report = await call(app, 'menu.packagingUsage', { from: today, to: today }, t);
    const row = report.rows.find((r: any) => r.cells.item === 'Napkin');
    assert.equal(row.cells.dineIn, 6);
    assert.equal(row.cells.parcel, 0);

    // Costing: the sub-recipe is costed from its own ingredients once they have a cost.
    const list = await call(app, 'menu.subRecipes', undefined, t);
    assert.deepEqual(list.map((s: any) => s.item.name), ['Chicken marination', 'Spice mix']);
    assert.deepEqual(list[0].usedIn, ['Chicken Tikka']);
  } finally {
    close();
  }
});

test('brands and pack sizes bought under their own names add to one common ingredient', async () => {
  const { app, close, t, ids } = await setUp();
  try {
    // "Amul Curd 400 g" packs are curd: 1 pack = 0.4 kg.
    const amul = await call(app, 'menu.saveVariant', { ingredientId: ids.curd, name: 'Amul Curd 400 g', unit: 'pack', factor: 0.4 }, t);
    const nandini = await call(app, 'menu.saveVariant', { ingredientId: ids.curd, name: 'Nandini Curd 1 kg', unit: 'pack', factor: 1 }, t);
    assert.equal(amul.factor, 0.4);
    const ingredients = await call(app, 'menu.ingredients', undefined, t);
    const curd = ingredients.find((i: any) => i.id === ids.curd);
    assert.deepEqual(curd.variants.map((v: any) => v.name), ['Amul Curd 400 g', 'Nandini Curd 1 kg']);
    // The packs are not ingredients of their own.
    assert.ok(!ingredients.some((i: any) => i.name === 'Amul Curd 400 g'));

    // Buying 5 Amul packs (₹50 each) and 2 Nandini packs (₹110 each): 2 kg + 2 kg of curd, ₹470.
    const p = await call(
      app,
      'purchases.create',
      {
        date: today,
        items: [
          { description: 'Amul Curd 400 g', qty: 5, unit: 'pack', rate: 5000, itemId: amul.id },
          { description: 'Nandini Curd 1 kg', qty: 2, unit: 'pack', rate: 11000, itemId: nandini.id },
        ],
        payments: [{ mode: 'cash', amount: 47000 }],
      },
      t,
    );
    assert.deepEqual(movesOf(app, t, 'purchase', p.id), ['Curd 4']);
    const after = (await call(app, 'menu.ingredients', undefined, t)).find((i: any) => i.id === ids.curd);
    assert.equal(after.stock, 4);
    assert.equal(after.avgCost, 11750, '₹470 / 4 kg = ₹117.50 a kg');

    // Unmapped, a pack no longer adds to curd (what was bought stays).
    await call(app, 'menu.removeVariant', { id: nandini.id }, t);
    assert.equal((await call(app, 'menu.ingredients', undefined, t)).find((i: any) => i.id === ids.curd).variants.length, 1);
    // A dish cannot be a brand of an ingredient.
    const dish = await call(app, 'menu.save', { name: 'Raita', rate: 6000, recipe: [{ ingredientId: ids.curd, qty: 100, unit: 'g' }] }, t);
    assert.equal(await fails(app, 'menu.saveVariant', { ingredientId: ids.curd, itemId: dish.item.id, factor: 1 }, t), 'VALIDATION');
  } finally {
    close();
  }
});
