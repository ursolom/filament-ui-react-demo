/**
 * Admin panel resource loaders: one folder per resource under
 * resources/<Resource>/ (descriptor, pages/, relation-managers/,
 * widgets/), loaded on demand by slug.
 *
 * This module must stay import-light: it is reachable from the
 * admin panel shell, so a static import of any descriptor here
 * would put every resource back into the initial admin chunk.
 * Routing/search metadata lives in ./meta.ts; the descriptor and
 * its thin pages arrive only when a route for that resource is
 * actually opened (see ResourceRoute.tsx).
 */

import type { ComponentType } from 'react';
import type { DemoCtx, DemoRecord, ResourceDef } from '../../../types';
import type { AdminResourcePageKind } from './meta';

export { matchAdminResource, RESOURCE_META } from './meta';
export type {
  AdminResourceMatch,
  AdminResourcePageKind,
  ResourceMeta,
} from './meta';

/** Props every thin resource page receives; record is set on record pages. */
export interface ResourcePageProps {
  ctx: DemoCtx;
  record?: DemoRecord;
}

export type ResourcePageComponent = ComponentType<ResourcePageProps>;

/**
 * One loaded admin resource: its descriptor plus the thin page
 * components under resources/<Resource>/pages (Filament-style).
 * Manage resources register their Manage page as `list`; routes with
 * no registered page fall back to the generic engine page, preserving
 * the previous routing behaviour exactly.
 */
export interface AdminResourceEntry {
  def: ResourceDef;
  pages: {
    list: ResourcePageComponent;
    create?: ResourcePageComponent;
    edit?: ResourcePageComponent;
    view?: ResourcePageComponent;
    related?: ResourcePageComponent;
  };
}

type ResourceModule = Record<string, unknown>;

interface ResourceLoader {
  load: () => Promise<ResourceModule>;
  def: string;
  pages: Partial<Record<AdminResourcePageKind, string>>;
}

/**
 * Slug → dynamic import of that resource's folder plus the export
 * names of its descriptor and thin pages. The import() call is the
 * code-split point: one chunk per resource, with shared
 * engine/package code factored into common chunks.
 */
const RESOURCE_LOADERS: Record<string, ResourceLoader> = {
  'shop/products': {
    load: () => import('./Product'),
    def: 'ProductResource',
    pages: { list: 'ListProducts', create: 'CreateProduct', edit: 'EditProduct' },
  },
  'shop/orders': {
    load: () => import('./Order'),
    def: 'OrderResource',
    pages: { list: 'ListOrders', create: 'CreateOrder', edit: 'EditOrder' },
  },
  'shop/customers': {
    load: () => import('./Customer'),
    def: 'CustomerResource',
    pages: { list: 'ListCustomers', create: 'CreateCustomer', edit: 'EditCustomer' },
  },
  'shop/brands': {
    load: () => import('./Brand'),
    def: 'BrandResource',
    pages: { list: 'ListBrands', create: 'CreateBrand', edit: 'EditBrand' },
  },
  'shop/categories': {
    load: () => import('./ShopCategory'),
    def: 'ShopCategoryResource',
    pages: { list: 'ListShopCategories', create: 'CreateShopCategory', edit: 'EditShopCategory' },
  },
  'hr/employees': {
    load: () => import('./Employee'),
    def: 'EmployeeResource',
    pages: { list: 'ListEmployees', create: 'CreateEmployee', edit: 'EditEmployee' },
  },
  'hr/departments': {
    load: () => import('./Department'),
    def: 'DepartmentResource',
    pages: { list: 'ManageDepartments' },
  },
  'hr/leave-requests': {
    load: () => import('./LeaveRequest'),
    def: 'LeaveRequestResource',
    pages: { list: 'ListLeaveRequests', create: 'CreateLeaveRequest', edit: 'EditLeaveRequest', view: 'ViewLeaveRequest' },
  },
  'hr/expenses': {
    load: () => import('./Expense'),
    def: 'ExpenseResource',
    pages: { list: 'ListExpenses', create: 'CreateExpense', edit: 'EditExpense', view: 'ViewExpense' },
  },
  projects: {
    load: () => import('./Project'),
    def: 'ProjectResource',
    pages: { list: 'ListProjects', create: 'CreateProject', edit: 'EditProject', view: 'ViewProject' },
  },
  tasks: {
    load: () => import('./Task'),
    def: 'TaskResource',
    pages: { list: 'ListTasks', create: 'CreateTask', edit: 'EditTask' },
  },
  timesheets: {
    load: () => import('./Timesheet'),
    def: 'TimesheetResource',
    pages: { list: 'ListTimesheets', create: 'CreateTimesheet', edit: 'EditTimesheet' },
  },
  'blog/posts': {
    load: () => import('./Post'),
    def: 'PostResource',
    pages: { list: 'ListPosts', create: 'CreatePost', edit: 'EditPost', view: 'ViewPost', related: 'ManagePostComments' },
  },
  'blog/categories': {
    load: () => import('./BlogCategory'),
    def: 'BlogCategoryResource',
    pages: { list: 'ManageBlogCategories' },
  },
  'blog/authors': {
    load: () => import('./Author'),
    def: 'AuthorResource',
    pages: { list: 'ManageAuthors' },
  },
};

/** Load one resource's descriptor + thin pages by slug. */
export async function loadResourceEntry(
  slug: string,
): Promise<AdminResourceEntry> {
  const loader = RESOURCE_LOADERS[slug];
  if (!loader) throw new Error(`Unknown admin resource: ${slug}`);
  const mod = await loader.load();
  const pages: AdminResourceEntry['pages'] = {
    list: mod[loader.pages.list!] as ResourcePageComponent,
  };
  for (const kind of ['create', 'edit', 'view', 'related'] as const) {
    const name = loader.pages[kind];
    if (name) pages[kind] = mod[name] as ResourcePageComponent;
  }
  return { def: mod[loader.def] as ResourceDef, pages };
}
