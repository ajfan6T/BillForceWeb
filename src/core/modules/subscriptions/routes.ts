import { z } from 'zod';
import { route, zDate, zId, zOptText, zPaise, zPositivePaise, zSettlementMode } from '../../api/router';
import * as subs from './service';

const VIEW = ['billing.create', 'billing.view'] as const;

const zPayment = z.object({ mode: zSettlementMode, amount: zPositivePaise, accountId: zId.nullish(), reference: zOptText(60) });

const zPlan = z.object({
  name: z.string().trim().min(1, 'Enter the name of the plan').max(100),
  category: z.string().trim().min(1, 'Choose the category').max(60),
  durationDays: z.number().int().min(1, 'At least 1 day').max(366, 'At most 366 days'),
  price: zPaise,
  gstRate: z.number().min(0).max(40).nullish(),
  hsn: zOptText(8),
  meals: z.array(z.string().trim().max(40)).min(1, 'Add a meal').max(6, 'At most 6 meals'),
  menuBy: z.enum(['day', 'weekday']),
  skipWeekdays: z.array(z.number().int().min(0).max(6)).max(6),
  orderType: z.enum(['dine_in', 'parcel']),
  description: zOptText(500),
  menu: z
    .array(z.object({ slot: z.number().int().min(0).max(366), meal: z.string().trim().min(1).max(40), itemId: zId, qty: z.number().positive().max(1000) }))
    .max(20000, 'The menu is too long'),
});

export const subscriptionsRoutes = {
  'subscriptions.plans': route({ access: [...VIEW, 'items.manage'], handler: (ctx) => subs.listPlans(ctx) }),
  'subscriptions.plan': route({ access: [...VIEW, 'items.manage'], input: z.object({ id: zId }), handler: (ctx, input) => subs.getPlan(ctx, input.id) }),
  'subscriptions.categories': route({ access: [...VIEW, 'items.manage'], handler: (ctx) => subs.planCategories(ctx) }),
  'subscriptions.savePlan': route({
    access: 'items.manage',
    mutation: true,
    input: zPlan.extend({ id: zId.nullish() }),
    handler: (ctx, { id, ...input }) => subs.savePlan(ctx, id ?? null, input),
  }),
  'subscriptions.setPlanActive': route({
    access: 'items.manage',
    mutation: true,
    input: z.object({ id: zId, active: z.boolean() }),
    handler: (ctx, input) => subs.setPlanActive(ctx, input.id, input.active),
  }),

  'subscriptions.list': route({
    access: [...VIEW],
    input: z.object({ q: z.string().max(100).nullish(), state: z.enum(['upcoming', 'active', 'completed', 'cancelled']).nullish(), customerId: zId.nullish() }),
    handler: (ctx, input) => subs.listSubscriptions(ctx, input),
  }),
  'subscriptions.get': route({ access: [...VIEW], input: z.object({ id: zId }), handler: (ctx, input) => subs.getSubscription(ctx, input.id) }),
  'subscriptions.sell': route({
    access: 'billing.create',
    mutation: true,
    input: z.object({
      planId: zId,
      customerId: zId,
      startDate: zDate,
      date: zDate.nullish(),
      payments: z.array(zPayment).max(10).default([]),
      notes: zOptText(500),
    }),
    handler: (ctx, input) => subs.sellSubscription(ctx, input),
  }),
  'subscriptions.pay': route({
    access: 'billing.create',
    mutation: true,
    input: zPayment.extend({ id: zId, date: zDate.nullish() }),
    handler: (ctx, { id, ...input }) => subs.recordPayment(ctx, id, input),
  }),
  'subscriptions.setMeals': route({
    access: 'billing.create',
    mutation: true,
    input: z.object({ mealIds: z.array(zId).min(1).max(2000), status: z.enum(['served', 'skipped', 'pending']), note: zOptText(200).optional() }),
    handler: (ctx, input) => subs.setMealsStatus(ctx, input.mealIds, input.status, input.note),
  }),
  'subscriptions.mealItems': route({
    access: 'billing.create',
    mutation: true,
    input: z.object({ mealId: zId, items: z.array(z.object({ itemId: zId, qty: z.number().positive().max(1000) })).max(30), note: zOptText(200).optional() }),
    handler: (ctx, input) => subs.setMealItems(ctx, input.mealId, input.items, input.note),
  }),
  'subscriptions.cancel': route({
    access: 'billing.cancel',
    mutation: true,
    input: z.object({ id: zId, reason: z.string().trim().min(1, 'Enter the reason for cancelling').max(300), cancelBill: z.boolean().optional() }),
    handler: (ctx, input) => subs.cancelSubscription(ctx, input.id, input),
  }),
  'subscriptions.day': route({ access: [...VIEW], input: z.object({ date: zDate }), handler: (ctx, input) => subs.daySheet(ctx, input.date) }),
};
