/** DEMO-RESOURCE-010 — HR / Departments resource descriptor. */

import { departmentEmployeesRelationManager } from './relation-managers/EmployeesRelationManager';
import {
  num,
  str,
  slugify,
  blockedDeleteAction,
} from '../shared/hr';
import {
  type FormSchemaDef,
  type ResourceDef,
} from '../../../../types';

/* ================================================================== */
/* DEMO-RESOURCE-010 — HR / Departments (manage)                       */
/* ================================================================== */

const departmentForm: FormSchemaDef = {
  // One section only: no outer grid columns (columns: 2 here made
  // the section occupy half the manage modal, leaving an empty
  // half). The section itself lays its fields out in 2 columns.
  sections: [
    {
      columns: 2,
      fields: [
        {
          name: 'name',
          kind: 'text',
          label: 'Name',
          required: true,
          maxLength: 255,
          // live(onBlur), create-only slug auto-fill (§3).
          onChangeDerive: (value, _data, operation) =>
            operation === 'create' ? { slug: slugify(str(value)) } : null,
        },
        {
          name: 'slug',
          kind: 'text',
          label: 'Slug',
          required: true,
          disabled: true,
          maxLength: 255,
          unique: true,
        },
        {
          name: 'parentId',
          kind: 'select',
          label: 'Parent department',
          span: 'full',
          searchable: true,
          // Top-level departments only (whereNull(parent_id), §3).
          options: (ctx) =>
            ctx
              .all('departments')
              .filter((d) => !d.parentId)
              .map((d) => ({ value: d.id, label: str(d.name) })),
        },
        {
          name: 'description',
          kind: 'textarea',
          label: 'Description',
          rows: 3,
          maxLength: 65535,
          span: 'full',
        },
        {
          name: 'budget',
          kind: 'number',
          label: 'Budget',
          required: true,
          prefix: '$',
          step: 0.01,
          minValue: 0,
          maxValue: 9999999999.99,
          defaultValue: 0,
        },
        {
          name: 'headcountLimit',
          kind: 'number',
          label: 'Headcount limit',
          required: true,
          integer: true,
          minValue: 0,
          maxValue: 2147483647,
          defaultValue: 0,
        },
        // No format constraint set (contrast employee hex()).
        { name: 'color', kind: 'color', label: 'Color' },
        { name: 'isActive', kind: 'toggle', label: 'Active', defaultValue: true },
      ],
    },
  ],
};

export const DepartmentResource: ResourceDef = {
  id: 'DEMO-RESOURCE-010',
  slug: 'hr/departments',
  collection: 'departments',
  label: 'Departments',
  modelLabel: 'Department',
  recordTitleField: 'name',
  archetype: 'manage',
  form: departmentForm,
  columns: (ctx) => [
    { name: 'name', label: 'Name', sortable: true, searchable: true },
    {
      name: 'parentId',
      label: 'Parent',
      toggleable: true,
      placeholder: 'Top level',
      getState: (record) => ctx.rel('departments', record.parentId, 'name') || null,
    },
    {
      name: 'employeesCount',
      label: 'Headcount',
      alignment: 'end',
      getState: (record) =>
        ctx.all('employees').filter((e) => e.departmentId === record.id).length,
    },
    { name: 'budget', label: 'Budget', money: 'USD', alignment: 'end', sortable: true },
    { name: 'color', kind: 'color', label: 'Color', toggleable: true },
    { name: 'isActive', kind: 'icon', label: 'Active', boolean: true },
  ],
  // No filters (§4).
  // Row highlighting (§4): employees_count > headcount_limit with a
  // positive limit gets bg-danger-50 dark:bg-danger-950/50; limit 0
  // means no limit and is never tinted.
  recordClasses: (record, ctx) => {
    const limit = num(record.headcountLimit);
    const count = ctx
      .all('employees')
      .filter((employee) => employee.departmentId === record.id).length;
    return limit > 0 && count > limit ? 'fi-record-danger' : undefined;
  },
  defaultSort: { column: 'name', direction: 'asc' },
  recordActions: [
    {
      // Edit is a modal on the manage page (§2), same form as create.
      name: 'edit',
      label: 'Edit',
      icon: 'pencil-square',
      form: departmentForm.sections.flatMap((section) => section.fields),
      fillForm: (record) => ({ ...(record ?? {}) }),
      run: (ctx, record, data) => {
        if (!record) return;
        ctx.store.update('departments', record.id, {
          name: str(data.name),
          slug: str(data.slug) || str(record.slug),
          parentId: data.parentId ? str(data.parentId) : null,
          description: data.description ? str(data.description) : null,
          budget: num(data.budget),
          headcountLimit: Math.trunc(num(data.headcountLimit)),
          color: str(data.color),
          isActive: Boolean(data.isActive),
        });
      },
    },
    {
      name: 'adjust_budget',
      label: 'Adjust budget',
      icon: 'o-banknotes',
      color: 'success',
      modalWidth: 'sm', // Width::ExtraSmall — closest descriptor width.
      submitLabel: 'Save',
      form: [
        {
          name: 'budget',
          kind: 'number',
          label: 'Budget',
          required: true,
          prefix: '$',
          step: 0.01,
          minValue: 0,
          maxValue: 9999999999.99,
        },
      ],
      fillForm: (record) => ({ budget: record?.budget ?? 0 }),
      run: (ctx, record, data) => {
        if (!record) return;
        ctx.store.update('departments', record.id, { budget: num(data.budget) });
      },
    },
    {
      // Instant flip, no confirmation (contrast employees, §4).
      name: 'toggle_active',
      label: (record) => (record?.isActive ? 'Deactivate' : 'Activate'),
      icon: (record) => (record?.isActive ? 'o-x-mark' : 'o-check'),
      color: (record) => (record?.isActive ? 'danger' : 'success'),
      run: (ctx, record) => {
        if (!record) return;
        ctx.store.update('departments', record.id, { isActive: !record.isActive });
      },
    },
    {
      name: 'replicate',
      label: 'Replicate',
      icon: 'o-document-duplicate',
      requiresConfirmation: true,
      run: (ctx, record) => {
        if (!record) return;
        const suffix = Math.random().toString(36).slice(2, 7).padEnd(5, '0');
        ctx.store.create('departments', {
          parentId: record.parentId ? str(record.parentId) : null,
          name: str(record.name),
          slug: `${slugify(str(record.name))}-${suffix}`,
          description: record.description ? str(record.description) : null,
          budget: num(record.budget),
          headcountLimit: Math.trunc(num(record.headcountLimit)),
          color: str(record.color),
          isActive: Boolean(record.isActive),
        });
      },
    },
    blockedDeleteAction(),
  ],
  recordActionsGrouped: true,
  bulkActions: [blockedDeleteAction()],
  tableDeleteBlocked: true,
  createDefaults: () => ({ budget: 0, headcountLimit: 0, isActive: true, parentId: null }),
  beforeSave: (_ctx, data, operation) => ({
    ...data,
    slug:
      operation === 'create' && !data.slug ? slugify(str(data.name)) : str(data.slug),
    parentId: data.parentId ? str(data.parentId) : null,
    description: data.description ? str(data.description) : null,
    budget: num(data.budget),
    headcountLimit: Math.trunc(num(data.headcountLimit)),
    color: str(data.color),
  }),

  relationManagers: [departmentEmployeesRelationManager],

};
