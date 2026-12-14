import type { AppRoute } from '../../routing';
import { MenuPage } from './MenuPage';
import { IngredientsPage, PackagingPage } from './IngredientsPage';
import { MenuCostingPage, PackagingUsagePage } from './MenuCosting';
import { SubRecipesPage } from './SubRecipesPage';

const VIEW = ['billing.create', 'items.manage', 'billing.view', 'stock.manage', 'reports.financial'] as const;

export const menuPages: AppRoute[] = [
  { path: '/menu', element: <MenuPage />, perm: [...VIEW] },
  { path: '/menu/ingredients', element: <IngredientsPage />, perm: [...VIEW] },
  { path: '/menu/sub-recipes', element: <SubRecipesPage />, perm: [...VIEW] },
  { path: '/menu/packaging', element: <PackagingPage />, perm: [...VIEW] },
  { path: '/reports/packaging', element: <PackagingUsagePage />, perm: ['stock.manage', 'reports.financial'] },
  { path: '/reports/menu-costing', element: <MenuCostingPage />, perm: ['stock.manage', 'purchases.manage', 'suppliers.view', 'reports.financial'] },
];
