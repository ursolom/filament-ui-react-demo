/**
 * Lightweight admin-resource metadata: everything routing, route
 * data loading and shell chrome (global search) need WITHOUT
 * importing the resource descriptors themselves.
 *
 * The descriptors (form schemas, tables, relation managers,
 * widgets, actions) are ~224 KB of source across 15 resources;
 * importing them from the registry put all of them in the initial
 * admin chunk even on the login and dashboard routes. Now each
 * descriptor + its thin pages load on demand via the loaders in
 * ./index.ts, keyed by the slug declared here.
 *
 * `globalSearch` definitions live here as the single source and
 * the five searchable descriptors import them back, so search
 * behaviour cannot drift between chrome and descriptor. The
 * remaining fields are asserted against the descriptors in
 * meta.test.ts.
 */

import type { CollectionName } from 'filament-ui-react/state';
import type { DemoCtx, DemoRecord } from '../../../types';

export interface ResourceGlobalSearch {
  attributes: (record: DemoRecord, ctx: DemoCtx) => string[];
  detail?: (
    record: DemoRecord,
    ctx: DemoCtx,
  ) => { label: string; value: string } | undefined;
  /** 'edit' default; Posts link to view. */
  target?: 'edit' | 'view';
}

export interface ResourceMeta {
  slug: string;
  collection: CollectionName;
  label: string;
  modelLabel: string;
  recordTitleField: string;
  /** Manage-related-records slug (Posts → comments), when present. */
  manageRelatedSlug?: string;
  globalSearch?: ResourceGlobalSearch;
}

const str = (value: unknown): string =>
  value === null || value === undefined ? '' : String(value);

/** Global search definitions (DEMO_RESOURCE_INDEX §3: 5 resources). */
export const productGlobalSearch: ResourceGlobalSearch = {
  attributes: (record, ctx) => [
    str(record.name),
    str(record.sku),
    ctx.rel('brands', record.brandId, 'name'),
  ],
  detail: (record, ctx) => {
    const brand = ctx.rel('brands', record.brandId, 'name');
    return brand ? { label: 'Brand', value: brand } : undefined;
  },
};

export const orderGlobalSearch: ResourceGlobalSearch = {
  attributes: (record, ctx) => [
    str(record.number),
    ctx.rel('customers', record.customerId, 'name'),
  ],
  detail: (record, ctx) => {
    const customer = ctx.rel('customers', record.customerId, 'name');
    return customer ? { label: 'Customer', value: customer } : undefined;
  },
};

export const customerGlobalSearch: ResourceGlobalSearch = {
  attributes: (record) => [str(record.name), str(record.email)],
};

export const employeeGlobalSearch: ResourceGlobalSearch = {
  attributes: (record) => [
    str(record.name),
    str(record.email),
    str(record.jobTitle),
  ],
  detail: (record, ctx) => ({
    label: 'Department',
    value: ctx.rel('departments', record.departmentId, 'name'),
  }),
};

export const postGlobalSearch: ResourceGlobalSearch = {
  attributes: (record, ctx) =>
    [
      String(record.title ?? ''),
      String(record.slug ?? ''),
      ctx.rel('authors', record.authorId, 'name'),
      ctx.rel('postCategories', record.postCategoryId, 'name'),
    ].filter(Boolean),
  // TODO-VERIFY: the original shows Author AND Category details;
  // the descriptor supports a single detail, so Author wins.
  detail: (record, ctx) => {
    const author = ctx.rel('authors', record.authorId, 'name');
    return author ? { label: 'Author', value: author } : undefined;
  },
  target: 'view',
};

/** All 15 admin resources in navigation order (Shop, HR, Projects, Blog). */
export const RESOURCE_META: ResourceMeta[] = [
  { slug: 'shop/products', collection: 'products', label: 'Products', modelLabel: 'Product', recordTitleField: 'name', globalSearch: productGlobalSearch },
  { slug: 'shop/orders', collection: 'orders', label: 'Orders', modelLabel: 'Order', recordTitleField: 'number', globalSearch: orderGlobalSearch },
  { slug: 'shop/customers', collection: 'customers', label: 'Customers', modelLabel: 'Customer', recordTitleField: 'name', globalSearch: customerGlobalSearch },
  { slug: 'shop/brands', collection: 'brands', label: 'Brands', modelLabel: 'Brand', recordTitleField: 'name' },
  { slug: 'shop/categories', collection: 'productCategories', label: 'Product Categories', modelLabel: 'Product Category', recordTitleField: 'name' },
  { slug: 'hr/employees', collection: 'employees', label: 'Employees', modelLabel: 'Employee', recordTitleField: 'name', globalSearch: employeeGlobalSearch },
  { slug: 'hr/departments', collection: 'departments', label: 'Departments', modelLabel: 'Department', recordTitleField: 'name' },
  { slug: 'hr/leave-requests', collection: 'leaveRequests', label: 'Leave Requests', modelLabel: 'Leave Request', recordTitleField: 'id' },
  { slug: 'hr/expenses', collection: 'expenses', label: 'Expenses', modelLabel: 'Expense', recordTitleField: 'expenseNumber' },
  { slug: 'projects', collection: 'projects', label: 'Projects', modelLabel: 'Project', recordTitleField: 'name' },
  { slug: 'tasks', collection: 'tasks', label: 'Tasks', modelLabel: 'Task', recordTitleField: 'title' },
  { slug: 'timesheets', collection: 'timesheets', label: 'Timesheets', modelLabel: 'Timesheet', recordTitleField: 'id' },
  { slug: 'blog/posts', collection: 'posts', label: 'Posts', modelLabel: 'Post', recordTitleField: 'title', manageRelatedSlug: 'comments', globalSearch: postGlobalSearch },
  { slug: 'blog/categories', collection: 'postCategories', label: 'Categories', modelLabel: 'Category', recordTitleField: 'name' },
  { slug: 'blog/authors', collection: 'authors', label: 'Authors', modelLabel: 'Author', recordTitleField: 'name' },
];

export type AdminResourcePageKind =
  | 'list'
  | 'create'
  | 'edit'
  | 'view'
  | 'related';

export interface AdminResourceMatch {
  meta: ResourceMeta;
  page: AdminResourcePageKind;
  recordId?: string;
}

/** Match an /admin/{slug}[/create|/{id}|/{id}/edit|/{id}/comments] route. */
export function matchAdminResource(
  pathname: string,
): AdminResourceMatch | null {
  const rest = pathname.replace(/^\/admin\//, '');
  // Longest slug first so shop/products wins over shop dashboard etc.
  const sorted = [...RESOURCE_META].sort(
    (a, b) => b.slug.length - a.slug.length,
  );
  for (const meta of sorted) {
    if (rest === meta.slug) return { meta, page: 'list' };
    if (rest === `${meta.slug}/create`) return { meta, page: 'create' };
    if (rest.startsWith(`${meta.slug}/`)) {
      const tail = rest.slice(meta.slug.length + 1).split('/');
      if (tail.length === 1 && tail[0]) {
        return { meta, page: 'view', recordId: tail[0] };
      }
      if (tail.length === 2 && tail[1] === 'edit') {
        return { meta, page: 'edit', recordId: tail[0] };
      }
      if (
        tail.length === 2 &&
        meta.manageRelatedSlug &&
        tail[1] === meta.manageRelatedSlug
      ) {
        return { meta, page: 'related', recordId: tail[0] };
      }
    }
  }
  return null;
}

/** Record title from metadata alone (mirrors types/resource recordTitle). */
export function metaRecordTitle(meta: ResourceMeta, record: DemoRecord): string {
  const value = record[meta.recordTitleField];
  return value === null || value === undefined || value === ''
    ? `#${record.id}`
    : String(value);
}
