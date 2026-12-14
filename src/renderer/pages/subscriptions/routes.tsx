import type { AppRoute } from '../../routing';
import { PlanEditorPage, PlansPage } from './PlansPage';
import { SellSubscriptionPage, SubscriptionDayPage, SubscriptionDetailPage, SubscriptionsPage } from './SubscriptionsPage';
import './subscriptions.css';

const VIEW = ['billing.create', 'billing.view'] as const;

export const subscriptionPages: AppRoute[] = [
  { path: '/subscriptions', element: <SubscriptionsPage />, perm: [...VIEW] },
  { path: '/subscriptions/new', element: <SellSubscriptionPage />, perm: 'billing.create' },
  { path: '/subscriptions/today', element: <SubscriptionDayPage />, perm: [...VIEW] },
  { path: '/subscriptions/plans', element: <PlansPage />, perm: [...VIEW, 'items.manage'] },
  { path: '/subscriptions/plans/new', element: <PlanEditorPage />, perm: 'items.manage' },
  { path: '/subscriptions/plans/:id', element: <PlanEditorPage />, perm: [...VIEW, 'items.manage'] },
  { path: '/subscriptions/:id', element: <SubscriptionDetailPage />, perm: [...VIEW] },
];
