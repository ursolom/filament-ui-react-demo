/** DEMO-RESOURCE-009 — HR / Employees resource descriptor. */

import { employeeLeaveRequestsRelationManager } from './relation-managers/LeaveRequestsRelationManager';
import { employeeTimesheetsRelationManager } from './relation-managers/TimesheetsRelationManager';
import {
  EmployeeStatsWidget,
  EmployeeStatsQuery,
} from './widgets/EmployeeStatsWidget';
import {
  enumOptions,
  enumBadge,
  badgeColumn,
  num,
  str,
  today,
  blockedDeleteAction,
  editLinkAction,
  matchesValue,
} from '../shared/hr';
import {
  type DemoActionDef,
  type DemoCtx,
  type DemoRecord,
  type FieldDef,
  type FormSchemaDef,
  type ResourceDef,
} from '../../../../types';
import { type FilterDef } from 'filament-ui-react/components/tables';
import { EMPLOYMENT_TYPE } from 'filament-ui-react/state';
import { employeeGlobalSearch } from '../meta';

/* ================================================================== */
/* DEMO-RESOURCE-009 — HR / Employees                                  */
/* ================================================================== */

const SKILLS = [
  'PHP',
  'Laravel',
  'JavaScript',
  'TypeScript',
  'React',
  'Vue.js',
  'Python',
  'SQL',
  'Docker',
  'AWS',
];

const employeeForm: FormSchemaDef = {
  sections: [
    {
      heading: 'Personal',
      icon: 'o-user',
      columns: 2,
      fields: [
        { name: 'name', kind: 'text', label: 'Name', required: true, maxLength: 255 },
        {
          name: 'email',
          kind: 'email',
          label: 'Email',
          required: true,
          email: true,
          maxLength: 255,
          unique: true,
        },
        // TODO-VERIFY: input mask `(999) 999-9999` has no FieldDef prop.
        { name: 'phone', kind: 'tel', label: 'Phone', maxLength: 255 },
        {
          name: 'dateOfBirth',
          kind: 'date',
          label: 'Date of birth',
          validate: (value) =>
            value && String(value) > today()
              ? 'The date of birth must be a date before or equal to today.'
              : null,
        },
        {
          name: 'teamColor',
          kind: 'color',
          label: 'Team color',
          pattern: /^#[0-9a-fA-F]{6}$/,
          patternMessage: 'The team color must be a hex color.',
        },
        {
          name: 'skills',
          kind: 'checkbox-list',
          label: 'Skills',
          span: 'full',
          columns: 5,
          options: SKILLS.map((skill) => ({ value: skill, label: skill })),
        },
      ],
    },
    {
      heading: 'Employment',
      icon: 'o-briefcase',
      columns: 2,
      fields: [
        {
          name: 'departmentId',
          kind: 'select',
          label: 'Department',
          relation: { collection: 'departments', labelField: 'name' },
          searchable: true,
        },
        { name: 'jobTitle', kind: 'text', label: 'Job title', required: true, maxLength: 255 },
        {
          name: 'managerId',
          kind: 'select',
          label: 'Manager',
          relation: { collection: 'employees', labelField: 'name' },
          searchable: true,
        },
        {
          name: 'employmentType',
          kind: 'toggle-buttons',
          label: 'Employment type',
          required: true,
          inline: true,
          span: 'full',
          defaultValue: 'full_time',
          options: enumOptions(EMPLOYMENT_TYPE),
        },
        { name: 'hireDate', kind: 'date', label: 'Hire date', required: true },
        {
          name: 'salary',
          kind: 'number',
          label: 'Salary',
          prefix: '$',
          step: 0.01,
          minValue: 0,
          maxValue: 99999999.99,
          visibleWhen: (data) =>
            data.employmentType === 'full_time' || data.employmentType === 'part_time',
        },
        {
          name: 'hourlyRate',
          kind: 'number',
          label: 'Hourly rate',
          prefix: '$',
          step: 0.01,
          minValue: 0,
          maxValue: 999999.99,
          visibleWhen: (data) =>
            data.employmentType === 'contractor' || data.employmentType === 'intern',
        },
        // columnStart(1) in source (starts a new row) — no FieldDef prop.
        { name: 'isActive', kind: 'toggle', label: 'Active', defaultValue: true },
      ],
    },
    {
      heading: 'Documents & Metadata',
      icon: 'o-document-text',
      fields: [
        // TODO-VERIFY: key label "Property" / value label "Value" and
        // reorderable rows have no FieldDef props. No upload field (§3).
        { name: 'metadata', kind: 'key-value', label: 'Metadata', span: 'full' },
      ],
    },
  ],
  tabs: [
    { label: 'Personal', icon: 'o-user', sectionIndexes: [0] },
    { label: 'Employment', icon: 'o-briefcase', sectionIndexes: [1] },
    { label: 'Documents & Metadata', icon: 'o-document-text', sectionIndexes: [2] },
  ],
};

/** Read-only profile slide-over (no submit in source — see header note). */
function viewProfileAction(): DemoActionDef {
  const entry = (
    name: string,
    label: string,
    format?: (record: DemoRecord, ctx: DemoCtx) => string,
  ): FieldDef => ({
    name,
    kind: 'placeholder',
    label,
    content: (data, ctx) => {
      const record = data as DemoRecord;
      const value = format ? format(record, ctx) : str(record[name]);
      return value === '' ? '—' : value;
    },
  });
  const typeBadge = enumBadge(EMPLOYMENT_TYPE);
  return {
    name: 'view_profile',
    label: 'View profile',
    icon: 'o-eye',
    color: 'gray',
    slideOver: true,
    fillForm: (record) => ({ ...(record ?? {}) }),
    form: [
      entry('name', 'Name'),
      entry('email', 'Email'),
      entry('phone', 'Phone'),
      entry(
        'departmentId',
        'Department',
        (record, ctx) => ctx.rel('departments', record.departmentId, 'name') || 'No department',
      ),
      entry('jobTitle', 'Job title'),
      entry(
        'managerId',
        'Manager',
        (record, ctx) => ctx.rel('employees', record.managerId, 'name') || 'No manager',
      ),
      entry('employmentType', 'Employment type', (record) =>
        String(typeBadge.formatState(record.employmentType)),
      ),
      entry('salary', 'Salary', (record) => `$${num(record.salary).toFixed(2)}`),
      entry('hireDate', 'Hire date'),
      // Label generated "Is active" (INFERRED in spec §4).
      entry('isActive', 'Is active', (record) => (record.isActive ? 'Yes' : 'No')),
    ],
  };
}

function changeDepartmentField(): FieldDef {
  return {
    name: 'departmentId',
    kind: 'select',
    label: 'Department',
    required: true,
    relation: { collection: 'departments', labelField: 'name' },
    searchable: true,
  };
}

export const EmployeeResource: ResourceDef = {
  id: 'DEMO-RESOURCE-009',
  slug: 'hr/employees',
  collection: 'employees',
  label: 'Employees',
  modelLabel: 'Employee',
  recordTitleField: 'name',
  archetype: 'full',
  form: employeeForm,
  columns: (ctx) => [
    { name: 'name', label: 'Name', sortable: true, searchable: true },
    { name: 'email', label: 'Email', sortable: true, searchable: true, copyable: true },
    {
      name: 'departmentId',
      label: 'Department',
      sortable: true,
      searchable: true,
      toggleable: true,
      placeholder: 'No department',
      getState: (record) => ctx.rel('departments', record.departmentId, 'name') || null,
    },
    { name: 'jobTitle', label: 'Job title', sortable: true, searchable: true, toggleable: true },
    {
      name: 'managerId',
      label: 'Manager',
      sortable: true,
      searchable: true,
      toggleable: true,
      toggledHiddenByDefault: true,
      placeholder: 'No manager',
      getState: (record) => ctx.rel('employees', record.managerId, 'name') || null,
    },
    badgeColumn('employmentType', 'Employment type', EMPLOYMENT_TYPE),
    {
      name: 'salary',
      label: 'Salary',
      money: 'usd',
      alignment: 'end',
      sortable: true,
      toggleable: true,
    },
    {
      name: 'teamColor',
      kind: 'color',
      label: 'Team color',
      toggleable: true,
      toggledHiddenByDefault: true,
    },
    { name: 'hireDate', label: 'Hire date', date: true, sortable: true, toggleable: true },
    { name: 'isActive', kind: 'icon', label: 'Active', boolean: true, sortable: true },
  ],
  filters: (ctx): FilterDef<DemoRecord>[] => [
    {
      name: 'employmentType',
      kind: 'select',
      label: 'Employment type',
      options: EMPLOYMENT_TYPE.map((o) => ({ value: o.value, label: o.label })),
      apply: (record, value) => matchesValue(record.employmentType, value),
    },
    {
      name: 'departmentId',
      kind: 'select',
      label: 'Department',
      searchable: true,
      options: ctx
        .all('departments')
        .map((d) => ({ value: d.id, label: str(d.name) })),
      apply: (record, value) => matchesValue(record.departmentId, value),
    },
    {
      name: 'isActive',
      kind: 'ternary',
      label: 'Active',
      apply: (record, value) => {
        if (value === null || value === undefined || value === '') return true;
        const wanted = value === true || value === 'true' || value === '1' || value === 1;
        return Boolean(record.isActive) === wanted;
      },
    },
    { name: 'trashed', kind: 'trashed', label: 'Trashed' },
  ],
  defaultSort: { column: 'name', direction: 'asc' },
  tabs: [
    {
      id: 'all',
      label: 'All',
      badge: (ctx) => ctx.all('employees').length,
    },
    {
      id: 'active',
      label: 'Active',
      badge: (ctx) => ctx.all('employees').filter((e) => e.isActive).length,
      filter: (record) => Boolean(record.isActive),
      serverFilter: { isActive: 'true' },
    },
    {
      id: 'inactive',
      label: 'Inactive',
      badge: (ctx) => ctx.all('employees').filter((e) => !e.isActive).length,
      filter: (record) => !record.isActive,
      serverFilter: { isActive: 'false' },
    },
  ],
  // EmployeeStats (§6), bound to the filtered query.

  headerStats: EmployeeStatsWidget,
  headerStatsQuery: EmployeeStatsQuery,

  listHeaderActions: [
    {
      name: 'leave_requests',
      label: 'Leave requests',
      icon: 'o-calendar',
      color: 'gray',
      href: '/admin/hr/leave-requests',
      // Badge = pending leave count, badge color warning (§2). DemoActionDef
      // has no badge-color prop; the count itself is exact.
      badge: (ctx) =>
        ctx.all('leaveRequests').filter((r) => r.status === 'pending').length,
    },
  ],
  recordActions: [
    viewProfileAction(),
    editLinkAction('hr/employees'),
    {
      name: 'toggle_active',
      label: (record) => (record?.isActive ? 'Deactivate' : 'Activate'),
      icon: (record) => (record?.isActive ? 'o-x-mark' : 'o-check'),
      color: (record) => (record?.isActive ? 'danger' : 'success'),
      requiresConfirmation: true,
      run: (ctx, record) => {
        if (!record) return;
        ctx.store.update('employees', record.id, { isActive: !record.isActive });
      },
    },
    {
      name: 'change_department',
      label: 'Change department',
      icon: 'o-building-office-2',
      color: 'gray',
      modalWidth: 'md',
      submitLabel: 'Save',
      form: [changeDepartmentField()],
      fillForm: (record) => ({ departmentId: record?.departmentId ?? '' }),
      run: (ctx, record, data) => {
        if (!record) return;
        ctx.store.update('employees', record.id, {
          departmentId: str(data.departmentId),
        });
      },
    },
    blockedDeleteAction(),
  ],
  recordActionsGrouped: true,
  bulkActions: [
    {
      name: 'change_department',
      label: 'Change department',
      icon: 'o-building-office-2',
      color: 'gray',
      modalWidth: 'md',
      submitLabel: 'Save',
      form: [changeDepartmentField()],
      run: (ctx, _record, data, selected) => {
        for (const employee of selected ?? []) {
          ctx.store.update('employees', employee.id, {
            departmentId: str(data.departmentId),
          });
        }
      },
    },
    {
      name: 'toggle_active',
      label: 'Toggle active',
      icon: 'o-power',
      color: 'warning',
      form: [
        {
          name: 'isActive',
          kind: 'toggle-buttons',
          required: true,
          inline: true,
          options: [
            { value: '1', label: 'Active' },
            { value: '0', label: 'Inactive' },
          ],
        },
      ],
      run: (ctx, _record, data, selected) => {
        const isActive = data.isActive === '1' || data.isActive === 1 || data.isActive === true;
        for (const employee of selected ?? []) {
          ctx.store.update('employees', employee.id, { isActive });
        }
      },
    },
    blockedDeleteAction(),
  ],
  tableDeleteBlocked: true,
  createDefaults: () => ({
    employmentType: 'full_time',
    hireDate: today(),
    isActive: true,
    departmentId: null,
    managerId: null,
    phone: '',
    dateOfBirth: '',
    teamColor: '',
    salary: 0,
    hourlyRate: 0,
    skills: [],
    metadata: {},
  }),
  beforeSave: (_ctx, data) => ({
    ...data,
    departmentId: str(data.departmentId),
    phone: str(data.phone),
    dateOfBirth: str(data.dateOfBirth),
    teamColor: str(data.teamColor),
    salary: num(data.salary),
    hourlyRate: num(data.hourlyRate),
    skills: Array.isArray(data.skills) ? data.skills : [],
    metadata:
      data.metadata && typeof data.metadata === 'object' ? data.metadata : {},
  }),

  relationManagers: [
    employeeTimesheetsRelationManager,
    employeeLeaveRequestsRelationManager,
  ],

  globalSearch: employeeGlobalSearch,
};
