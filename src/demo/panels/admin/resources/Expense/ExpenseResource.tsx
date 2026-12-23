/** DEMO-RESOURCE-012 — HR / Expenses resource descriptor. */

import {
  expenseApproveAction,
  expenseFlagAction,
  expenseReimburseAction,
  expenseRejectAction,
  expenseSubmitAction,
} from './actions/expense-workflow-actions';
import {
  ExpenseStatsWidget,
  ExpenseStatsQuery,
} from './widgets/ExpenseStatsWidget';
import {
  enumOptions,
  enumBadge,
  badgeColumn,
  num,
  str,
  today,
  round2,
  blockedDeleteAction,
  editLinkAction,
  viewLinkAction,
} from '../shared/hr';
import {
  type DemoCtx,
  type DemoRecord,
  type FieldDef,
  type ResourceDef,
} from '../../../../types';
import {
  CURRENCY_CODE,
  EXPENSE_CATEGORY,
  EXPENSE_STATUS,
  enumLabel,
} from 'filament-ui-react/state';

/* ================================================================== */
/* DEMO-RESOURCE-012 — HR / Expenses (full-view, wizard create)        */
/* ================================================================== */

interface ExpenseLineInput {
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  date: string;
}

function normaliseLines(value: unknown): ExpenseLineInput[] | null {
  if (!Array.isArray(value)) return null;
  return value.map((raw) => {
    const line = (raw ?? {}) as Record<string, unknown>;
    const quantity = Math.trunc(num(line.quantity)) || 1;
    const unitPrice = num(line.unitPrice);
    return {
      description: str(line.description),
      quantity,
      unitPrice,
      amount: round2(quantity * unitPrice),
      date: str(line.date) || today(),
    };
  });
}

const linesTotal = (lines: ExpenseLineInput[]): number =>
  round2(lines.reduce((sum, line) => sum + line.amount, 0));

function generateExpenseNumber(): string {
  const random = Math.floor(Math.random() * 999999) + 1;
  return `EXP-${String(random).padStart(6, '0')}`;
}

const expenseDetailsFields = (withStatus: boolean): FieldDef[] => [
  {
    name: 'expenseNumber',
    kind: 'text',
    label: 'Expense number',
    required: true,
    disabled: true,
    maxLength: 255,
  },
  {
    name: 'employeeId',
    kind: 'select',
    label: 'Employee',
    required: true,
    relation: { collection: 'employees', labelField: 'name' },
    searchable: true,
  },
  {
    name: 'projectId',
    kind: 'select',
    label: 'Project',
    relation: { collection: 'projects', labelField: 'name' },
    searchable: true,
  },
  {
    name: 'category',
    kind: 'toggle-buttons',
    label: 'Category',
    required: true,
    inline: true,
    span: 'full',
    options: enumOptions(EXPENSE_CATEGORY),
  },
  ...(withStatus
    ? [
        {
          name: 'status',
          kind: 'toggle-buttons',
          label: 'Status',
          required: true,
          inline: true,
          span: 'full',
          defaultValue: 'draft',
          options: enumOptions(EXPENSE_STATUS),
        } satisfies FieldDef,
      ]
    : []),
  {
    name: 'description',
    kind: 'textarea',
    label: 'Description',
    required: true,
    maxLength: 65535,
    span: 'full',
  },
  ...(!withStatus
    ? [
        {
          name: 'policyNotice',
          kind: 'placeholder',
          label: 'Policy notice',
          span: 'full',
          content: () =>
            'Expenses over $500 require manager approval. Expenses over $5,000 require VP approval.',
        } satisfies FieldDef,
      ]
    : []),
];

const expenseLinesField = (hiddenLabel: boolean): FieldDef => ({
  name: 'expenseLines',
  kind: 'repeater',
  label: 'Expense lines',
  hiddenLabel,
  span: 'full',
  minItems: 1,
  defaultValue: [
    { description: '', quantity: 1, unitPrice: 0, amount: 0, date: today() },
  ],
  // Repeater afterStateUpdated recomputes total_amount (§3.2).
  onChangeDerive: (value) => {
    const lines = normaliseLines(value);
    return lines ? { totalAmount: linesTotal(lines) } : null;
  },
  itemFields: [
    { name: 'description', kind: 'text', label: 'Description', required: true, maxLength: 255 },
    {
      name: 'quantity',
      kind: 'number',
      label: 'Quantity',
      required: true,
      integer: true,
      minValue: 1,
      maxValue: 2147483647,
      defaultValue: 1,
      onChangeDerive: (value, data) => ({
        amount: round2((Math.trunc(num(value)) || 0) * num(data.unitPrice)),
      }),
    },
    {
      name: 'unitPrice',
      kind: 'number',
      label: 'Unit price',
      required: true,
      prefix: '$',
          step: 0.01,
      minValue: 0,
      maxValue: 99999999.99,
      onChangeDerive: (value, data) => ({
        amount: round2((Math.trunc(num(data.quantity)) || 0) * num(value)),
      }),
    },
    {
      name: 'amount',
      kind: 'number',
      label: 'Amount',
      prefix: '$',
          step: 0.01,
      minValue: 0,
      maxValue: 99999999.99,
      disabled: true,
    },
    { name: 'date', kind: 'date', label: 'Date', required: true },
  ],
});

const expenseReviewFields: FieldDef[] = [
  {
    name: 'totalAmount',
    kind: 'number',
    label: 'Total amount',
    prefix: '$',
          step: 0.01,
    minValue: 0,
    maxValue: 99999999.99,
    disabled: true,
  },
  {
    // Only option USD, disabled (§3.3). State CurrencyCode is lowercase
    // 'usd' (src/state/enums.ts), so the value is canonicalised to 'usd'
    // with the documented 'USD' label.
    name: 'currency',
    kind: 'select',
    label: 'Currency',
    required: true,
    disabled: true,
    defaultValue: 'usd',
    options: CURRENCY_CODE.filter((c) => c.value === 'usd').map(() => ({
      value: 'usd',
      label: 'USD',
    })),
  },
  // Directory `expense-receipts`; no type/size restrictions (§3.3).
  { name: 'receiptPath', kind: 'file', label: 'Receipt path' },
  { name: 'notes', kind: 'textarea', label: 'Notes', maxLength: 65535, span: 'full' },
];

export const ExpenseResource: ResourceDef = {
  id: 'DEMO-RESOURCE-012',
  slug: 'hr/expenses',
  collection: 'expenses',
  label: 'Expenses',
  modelLabel: 'Expense',
  recordTitleField: 'expenseNumber',
  archetype: 'full-view',
  wizard: [
    {
      label: 'Details',
      icon: 'o-information-circle',
      schema: { sections: [{ columns: 2, fields: expenseDetailsFields(false) }] },
    },
    {
      label: 'Line Items',
      icon: 'o-list-bullet',
      schema: { sections: [{ fields: [expenseLinesField(false)] }] },
    },
    {
      label: 'Review',
      icon: 'o-check-circle',
      schema: { sections: [{ columns: 2, fields: expenseReviewFields }] },
    },
  ],
  // Edit form duplicates the wizard fields plus status (§3).
  form: {
    sections: [
      { heading: 'Details', columns: 2, fields: expenseDetailsFields(true) },
      { heading: 'Line Items', fields: [expenseLinesField(true)] },
      { heading: 'Summary', columns: 2, fields: expenseReviewFields },
    ],
  },
  infolist: {
    sections: [
      {
        heading: 'Expense Details',
        columns: 3,
        span: 'full',
        entries: [
          { name: 'expenseNumber', label: 'Expense number', copyable: true },
          {
            name: 'employeeId',
            label: 'Employee',
            getState: (record, ctx) => ctx.rel('employees', record.employeeId, 'name'),
          },
          {
            name: 'category',
            label: 'Category',
            kind: 'badge',
            color: enumBadge(EXPENSE_CATEGORY).color,
            icon: enumBadge(EXPENSE_CATEGORY).icon,
            format: (value) => enumLabel(EXPENSE_CATEGORY, str(value) as never),
          },
          {
            name: 'status',
            label: 'Status',
            kind: 'badge',
            color: enumBadge(EXPENSE_STATUS).color,
            icon: enumBadge(EXPENSE_STATUS).icon,
            format: (value) => enumLabel(EXPENSE_STATUS, str(value) as never),
          },
          { name: 'totalAmount', label: 'Total amount', money: 'usd' },
          { name: 'currency', label: 'Currency' },
          {
            name: 'projectId',
            label: 'Project',
            placeholder: 'No project',
            getState: (record, ctx) => ctx.rel('projects', record.projectId, 'name') || null,
          },
          {
            name: 'submittedAt',
            label: 'Submitted at',
            dateTime: true,
            placeholder: 'Not submitted',
          },
          {
            name: 'approvedAt',
            label: 'Approved at',
            dateTime: true,
            placeholder: 'Not approved',
          },
          { name: 'description', label: 'Description', span: 'full' },
          { name: 'notes', label: 'Notes', placeholder: 'No notes', span: 'full' },
          // Receipt is not shown (§3.4).
        ],
      },
      {
        heading: 'Line Items',
        span: 'full',
        entries: [
          {
            name: 'expenseLines',
            label: 'Expense lines',
            getState: (record, ctx) =>
              ctx.all('expenseLines').filter((line) => line.expenseId === record.id),
            repeatable: {
              entries: [
                { name: 'description', label: 'Description' },
                { name: 'quantity', label: 'Quantity' },
                { name: 'unitPrice', label: 'Unit price', money: 'usd' },
                { name: 'amount', label: 'Amount', money: 'usd' },
                { name: 'date', label: 'Date', date: true },
              ],
            },
          },
        ],
      },
    ],
  },
  columns: (ctx) => [
    {
      name: 'expenseNumber',
      label: 'Expense number',
      copyable: true,
      sortable: true,
      searchable: true,
    },
    {
      name: 'employeeId',
      label: 'Employee',
      sortable: true,
      searchable: true,
      getState: (record) => ctx.rel('employees', record.employeeId, 'name'),
    },
    badgeColumn('category', 'Category', EXPENSE_CATEGORY),
    badgeColumn('status', 'Status', EXPENSE_STATUS),
    {
      name: 'totalAmount',
      label: 'Total amount',
      money: 'usd',
      alignment: 'end',
      sortable: true,
      summaries: [{ kind: 'sum', label: 'Sum', money: 'usd' }],
    },
    {
      name: 'projectId',
      label: 'Project',
      sortable: true,
      toggleable: true,
      placeholder: 'No project',
      getState: (record) => ctx.rel('projects', record.projectId, 'name') || null,
    },
    {
      name: 'submittedAt',
      label: 'Submitted at',
      dateTime: true,
      sortable: true,
      toggleable: true,
    },
  ],
  // No filters — tabs instead (§4).
  defaultSort: { column: 'createdAt', direction: 'desc' },
  tabs: [
    { id: 'all', label: 'All', badge: (ctx) => ctx.all('expenses').length },
    ...EXPENSE_STATUS.map((status) => ({
      id: status.value,
      label: status.label,
      badgeColor: status.color,
      badge: (ctx: DemoCtx) =>
        ctx.all('expenses').filter((r) => r.status === status.value).length,
      filter: (record: DemoRecord) => record.status === status.value,
      serverFilter: { status: status.value },
    })),
  ],
  // ExpenseStats (§6), bound to the filtered query.

  headerStats: ExpenseStatsWidget,
  headerStatsQuery: ExpenseStatsQuery,

  recordActions: [
    viewLinkAction('hr/expenses'),
    editLinkAction('hr/expenses'),
    // Table workflow order: approve, reject, submit, reimburse, flag (§4).
    expenseApproveAction(),
    expenseRejectAction(),
    expenseSubmitAction(),
    expenseReimburseAction(),
    expenseFlagAction(),
    blockedDeleteAction(),
  ],
  recordActionsGrouped: true,
  bulkActions: [blockedDeleteAction()],
  tableDeleteBlocked: true,
  viewHeaderActions: [
    expenseSubmitAction(),
    expenseApproveAction(),
    expenseRejectAction(),
    expenseReimburseAction(),
    expenseFlagAction(),
  ],
  createDefaults: () => ({
    expenseNumber: generateExpenseNumber(),
    status: 'draft',
    currency: 'usd',
    totalAmount: 0,
    projectId: null,
    submittedAt: null,
    approvedAt: null,
    approvedBy: null,
    receiptPath: null,
    notes: null,
    expenseLines: [
      { description: '', quantity: 1, unitPrice: 0, amount: 0, date: today() },
    ],
  }),
  // Same relationship-repeater hydration as Order items.
  fillEditData: (ctx, record) => ({
    expenseLines: ctx
      .all('expenseLines')
      .filter((line) => line.expenseId === record.id)
      .map((line) => ({
        description: line.description,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        amount: line.amount,
        date: line.date,
      })),
  }),
  beforeSave: (_ctx, data, operation) => {
    const { policyNotice: _policyNotice, ...rest } = data;
    const lines = normaliseLines(data.expenseLines);
    return {
      ...rest,
      // Line amounts + total recomputed on save; create forces draft (§3.2).
      ...(lines ? { expenseLines: lines, totalAmount: linesTotal(lines) } : {}),
      ...(operation === 'create'
        ? {
            status: 'draft',
            expenseNumber: data.expenseNumber
              ? str(data.expenseNumber)
              : generateExpenseNumber(),
          }
        : {}),
      currency: 'usd',
      projectId: data.projectId ? str(data.projectId) : null,
      receiptPath: data.receiptPath ? str(data.receiptPath) : null,
      notes: data.notes ? str(data.notes) : null,
    };
  },
  afterSave: (ctx, record, data) => {
    const lines = normaliseLines(data.expenseLines);
    if (!lines) return;
    // Replace the expense's lines with the repeater state (create + edit).
    for (const existing of ctx
      .all('expenseLines')
      .filter((line) => line.expenseId === record.id)) {
      ctx.store.remove('expenseLines', existing.id);
    }
    for (const line of lines) {
      ctx.store.create('expenseLines', { expenseId: record.id, ...line });
    }
  },
};
