/**
 * Admin panel resource registry: one folder per resource under
 * resources/<Resource>/ (descriptor, pages/, relation-managers/,
 * widgets/), registered here in navigation order.
 */

import type { ComponentType } from 'react';
import type { DemoCtx, DemoRecord, ResourceDef } from '../../../types';
import {
  AuthorResource,
  ManageAuthors,
} from './Author';
import {
  BlogCategoryResource,
  ManageBlogCategories,
} from './BlogCategory';
import {
  BrandResource,
  CreateBrand,
  EditBrand,
  ListBrands,
} from './Brand';
import {
  CreateCustomer,
  CustomerResource,
  EditCustomer,
  ListCustomers,
} from './Customer';
import {
  DepartmentResource,
  ManageDepartments,
} from './Department';
import {
  CreateEmployee,
  EditEmployee,
  EmployeeResource,
  ListEmployees,
} from './Employee';
import {
  CreateExpense,
  EditExpense,
  ExpenseResource,
  ListExpenses,
  ViewExpense,
} from './Expense';
import {
  CreateLeaveRequest,
  EditLeaveRequest,
  LeaveRequestResource,
  ListLeaveRequests,
  ViewLeaveRequest,
} from './LeaveRequest';
import {
  CreateOrder,
  EditOrder,
  ListOrders,
  OrderResource,
} from './Order';
import {
  CreatePost,
  EditPost,
  ListPosts,
  ManagePostComments,
  PostResource,
  ViewPost,
} from './Post';
import {
  CreateProduct,
  EditProduct,
  ListProducts,
  ProductResource,
} from './Product';
import {
  CreateProject,
  EditProject,
  ListProjects,
  ProjectResource,
  ViewProject,
} from './Project';
import {
  CreateShopCategory,
  EditShopCategory,
  ListShopCategories,
  ShopCategoryResource,
} from './ShopCategory';
import {
  CreateTask,
  EditTask,
  ListTasks,
  TaskResource,
} from './Task';
import {
  CreateTimesheet,
  EditTimesheet,
  ListTimesheets,
  TimesheetResource,
} from './Timesheet';

/** Props every thin resource page receives; record is set on record pages. */
export interface ResourcePageProps {
  ctx: DemoCtx;
  record?: DemoRecord;
}

export type ResourcePageComponent = ComponentType<ResourcePageProps>;

/**
 * One registered admin resource: its descriptor plus the thin page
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

/** All 15 admin resources in navigation order (Shop, HR, Projects, Blog). */
export const ADMIN_RESOURCES: AdminResourceEntry[] = [
  {
    def: ProductResource,
    pages: { list: ListProducts, create: CreateProduct, edit: EditProduct },
  },
  {
    def: OrderResource,
    pages: { list: ListOrders, create: CreateOrder, edit: EditOrder },
  },
  {
    def: CustomerResource,
    pages: { list: ListCustomers, create: CreateCustomer, edit: EditCustomer },
  },
  {
    def: BrandResource,
    pages: { list: ListBrands, create: CreateBrand, edit: EditBrand },
  },
  {
    def: ShopCategoryResource,
    pages: {
      list: ListShopCategories,
      create: CreateShopCategory,
      edit: EditShopCategory,
    },
  },
  {
    def: EmployeeResource,
    pages: { list: ListEmployees, create: CreateEmployee, edit: EditEmployee },
  },
  { def: DepartmentResource, pages: { list: ManageDepartments } },
  {
    def: LeaveRequestResource,
    pages: {
      list: ListLeaveRequests,
      create: CreateLeaveRequest,
      edit: EditLeaveRequest,
      view: ViewLeaveRequest,
    },
  },
  {
    def: ExpenseResource,
    pages: {
      list: ListExpenses,
      create: CreateExpense,
      edit: EditExpense,
      view: ViewExpense,
    },
  },
  {
    def: ProjectResource,
    pages: {
      list: ListProjects,
      create: CreateProject,
      edit: EditProject,
      view: ViewProject,
    },
  },
  {
    def: TaskResource,
    pages: { list: ListTasks, create: CreateTask, edit: EditTask },
  },
  {
    def: TimesheetResource,
    pages: { list: ListTimesheets, create: CreateTimesheet, edit: EditTimesheet },
  },
  {
    def: PostResource,
    pages: {
      list: ListPosts,
      create: CreatePost,
      edit: EditPost,
      view: ViewPost,
      related: ManagePostComments,
    },
  },
  { def: BlogCategoryResource, pages: { list: ManageBlogCategories } },
  { def: AuthorResource, pages: { list: ManageAuthors } },
];

/** Every resource descriptor, in registration order. */
export const ALL_RESOURCES: ResourceDef[] = ADMIN_RESOURCES.map((entry) => entry.def);

export type AdminResourcePageKind = 'list' | 'create' | 'edit' | 'view' | 'related';

export interface AdminResourceMatch {
  entry: AdminResourceEntry;
  page: AdminResourcePageKind;
  recordId?: string;
}

/** Match an /admin/{slug}[/create|/{id}|/{id}/edit|/{id}/comments] route. */
export function matchAdminResource(pathname: string): AdminResourceMatch | null {
  const rest = pathname.replace(/^\/admin\//, '');
  // Longest slug first so shop/products wins over shop dashboard etc.
  const sorted = [...ADMIN_RESOURCES].sort(
    (a, b) => b.def.slug.length - a.def.slug.length,
  );
  for (const entry of sorted) {
    const { def } = entry;
    if (rest === def.slug) return { entry, page: 'list' };
    if (rest === `${def.slug}/create`) return { entry, page: 'create' };
    if (rest.startsWith(`${def.slug}/`)) {
      const tail = rest.slice(def.slug.length + 1).split('/');
      if (tail.length === 1 && tail[0]) {
        return { entry, page: 'view', recordId: tail[0] };
      }
      if (tail.length === 2 && tail[1] === 'edit') {
        return { entry, page: 'edit', recordId: tail[0] };
      }
      if (
        tail.length === 2 &&
        def.manageRelated &&
        tail[1] === def.manageRelated.slug
      ) {
        return { entry, page: 'related', recordId: tail[0] };
      }
    }
  }
  return null;
}
