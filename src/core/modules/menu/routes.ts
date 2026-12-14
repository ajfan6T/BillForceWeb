import { z } from 'zod';
import { route, zDate, zId, zPaise } from '../../api/router';
import * as menu from './service';
import { canSeeCosts } from '../stock/costs';

/** Recipe costs only for those who may see cost prices. */
const dishView = (ctx: Parameters<typeof canSeeCosts>[0], d: menu.Dish): menu.Dish & { costHidden: boolean } =>
  canSeeCosts(ctx)
    ? { ...d, costHidden: false }
    : { ...d, recipe: d.recipe.map((l) => ({ ...l, cost: null })), recipeCost: null, costMissing: [], foodCostPct: null, costHidden: true };

const VIEW = ['billing.create', 'items.manage', 'billing.view', 'stock.manage', 'reports.financial'] as const;

const zOptName = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

const zRecipe = z
  .array(
    z.object({
      ingredientId: zId,
      qty: z.number({ error: 'Enter the quantity' }).positive('Enter the quantity').max(1_000_000),
      unit: z.string().trim().min(1, 'Choose the unit').max(20),
      note: zOptName(200),
    }),
  )
  .max(60, 'At most 60 ingredients in a recipe');

const zApplies = z.enum(['always', 'parcel', 'dine_in']);
const zPackaging = z
  .array(z.object({ itemId: zId, qty: z.number({ error: 'Enter the quantity' }).positive('Enter the quantity').max(10_000), applies: zApplies.optional() }))
  .max(30, 'At most 30 packaging lines');

const zDishInput = z.object({
  name: z.string().trim().min(1, 'Enter the name of the dish').max(120),
  code: zOptName(40),
  unit: z.string().trim().max(20).nullish(),
  rate: zPaise,
  category: zOptName(60),
  /** GST fields: left out = unchanged. */
  hsn: z.string().trim().max(8).nullable().optional(),
  gstRate: z.number().min(0).max(40).nullable().optional(),
  recipe: zRecipe,
  /** Left out = unchanged. */
  packaging: zPackaging.optional(),
});

/** Sub-recipe costs only for those who may see cost prices. */
const subView = (ctx: Parameters<typeof canSeeCosts>[0], d: menu.SubRecipe): menu.SubRecipe & { costHidden: boolean } =>
  canSeeCosts(ctx) ? { ...d, costHidden: false } : { ...d, recipe: d.recipe.map((l) => ({ ...l, cost: null })), unitCost: null, costMissing: [], costHidden: true };

export const menuRoutes = {
  'menu.list': route({
    access: [...VIEW],
    input: z.object({ includeInactive: z.boolean().optional() }).optional(),
    handler: (ctx, input) => menu.listDishes(ctx, input ?? {}).map((d) => dishView(ctx, d)),
  }),
  'menu.get': route({ access: [...VIEW], input: z.object({ id: zId }), handler: (ctx, input) => dishView(ctx, menu.getDish(ctx, input.id)) }),
  'menu.save': route({
    access: 'items.manage',
    mutation: true,
    input: zDishInput.extend({ id: zId.nullish() }),
    handler: (ctx, { id, ...input }) => dishView(ctx, menu.saveDish(ctx, id ?? null, input)),
  }),
  'menu.candidates': route({ access: 'items.manage', handler: (ctx) => menu.menuCandidates(ctx) }),
  'menu.addItems': route({
    access: 'items.manage',
    mutation: true,
    input: z.object({ itemIds: z.array(zId).min(1, 'Choose at least one item').max(2000) }),
    handler: (ctx, input) => menu.addItemsToMenu(ctx, input.itemIds),
  }),
  'menu.ingredients': route({
    access: [...VIEW],
    handler: (ctx) => (canSeeCosts(ctx) ? menu.listIngredients(ctx) : menu.listIngredients(ctx).map((i) => ({ ...i, avgCost: null }))),
  }),
  'menu.createIngredient': route({
    access: 'items.manage',
    mutation: true,
    input: z.object({
      name: z.string().trim().min(1, 'Enter the name of the ingredient').max(120),
      unit: z.string().trim().min(1, 'Choose the unit').max(20),
      reorderLevel: z.number().min(0).max(1_000_000_000).nullish(),
      packaging: z.boolean().optional(),
    }),
    handler: (ctx, input) => menu.createIngredient(ctx, input),
  }),

  /** Sub-recipes: marinades, dressings, gravies ... used inside dishes. */
  'menu.subRecipes': route({
    access: [...VIEW],
    input: z.object({ includeInactive: z.boolean().optional() }).optional(),
    handler: (ctx, input) => menu.listSubRecipes(ctx, input ?? {}).map((d) => subView(ctx, d)),
  }),
  'menu.saveSubRecipe': route({
    access: 'items.manage',
    mutation: true,
    input: z.object({
      id: zId.nullish(),
      name: z.string().trim().min(1, 'Enter the name of the sub-recipe').max(120),
      unit: z.string().trim().min(1, 'Choose the unit').max(20),
      yieldQty: z.number({ error: 'Enter how much one batch makes' }).positive('Enter how much one batch makes').max(1_000_000),
      recipe: zRecipe,
    }),
    handler: (ctx, { id, ...input }) => subView(ctx, menu.saveSubRecipe(ctx, id ?? null, input)),
  }),

  /** Brands / pack sizes bought under their own names that are stock of an ingredient. */
  'menu.saveVariant': route({
    access: 'items.manage',
    mutation: true,
    input: z.object({
      ingredientId: zId,
      id: zId.nullish(),
      itemId: zId.nullish(),
      name: z.string().trim().max(120).nullish(),
      unit: z.string().trim().max(20).nullish(),
      factor: z.number({ error: 'Enter the quantity' }).positive('Enter the quantity').max(1_000_000),
    }),
    handler: (ctx, { ingredientId, ...input }) => menu.saveVariant(ctx, ingredientId, input),
  }),
  'menu.removeVariant': route({
    access: 'items.manage',
    mutation: true,
    input: z.object({ id: zId }),
    handler: (ctx, input) => {
      menu.removeVariant(ctx, input.id);
      return null;
    },
  }),

  /** Packaging used once per order (a carry bag for every parcel ...). */
  'menu.orderPackaging': route({ access: [...VIEW], handler: (ctx) => menu.orderPackaging(ctx) }),
  'menu.saveOrderPackaging': route({
    access: 'items.manage',
    mutation: true,
    input: z.object({ lines: zPackaging }),
    handler: (ctx, input) => menu.saveOrderPackaging(ctx, input.lines),
  }),
  'menu.packagingUsage': route({
    access: ['stock.manage', 'purchases.manage', 'reports.financial'],
    input: z.object({ from: zDate, to: zDate }),
    handler: (ctx, input) => menu.packagingUsage(ctx, input.from, input.to),
  }),
  'menu.costing': route({ access: ['stock.manage', 'purchases.manage', 'suppliers.view', 'reports.financial'], handler: (ctx) => menu.menuCosting(ctx) }),
};
