/** DEMO-RESOURCE-011 — HR / Leave Requests resource descriptor. */

import {
  enumOptions,
  enumBadge,
  badgeColumn,
  num,
  str,
  nowIso,
  blockedDeleteAction,
  editLinkAction,
  viewLinkAction,
} from '../shared/hr';
import {
  type DemoActionDef,
  type DemoCtx,
  type DemoRecord,
  type ResourceDef,
} from '../../../../types';
import {
  LEAVE_STATUS,
  LEAVE_TYPE,
  enumLabel,
} from 'filament-ui-react/state';

/* ================================================================== */
/* DEMO-RESOURCE-011 — HR / Leave Requests (full-view)                 */
/* ================================================================== */

/** Inclusive day count floored at 0.5 (§3.1); times do not affect it. */
function computeDays(start: unknown, end: unknown): number | null {
  const startMs = Date.parse(str(start));
  const endMs = Date.parse(str(end));
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return null;
  const diffDays = Math.round((endMs - startMs) / 86400000);
  return Math.max(0.5, diffDays + 1);
}

function leaveApproveAction(): DemoActionDef {
  return {
    name: 'approve',
    label: 'Approve',
    icon: 'o-check',
    color: 'success',
    requiresConfirmation: true,
    hidden: (record) => record?.status !== 'pending',
    run: (ctx, record) => {
      if (!record) return;
      ctx.store.update('leaveRequests', record.id, {
        status: 'approved',
        reviewedAt: nowIso(),
      });
      ctx.toast({ title: 'Leave request approved', status: 'success' });
    },
  };
}

function leaveRejectAction(): DemoActionDef {
  return {
    name: 'reject',
    label: 'Reject',
    icon: 'o-x-mark',
    color: 'danger',
    modalWidth: 'md',
    submitLabel: 'Reject',
    hidden: (record) => record?.status !== 'pending',
    form: [
      {
        name: 'reviewerNotes',
        kind: 'textarea',
        label: 'Reason for rejection',
        required: true,
      },
    ],
    run: (ctx, record, data) => {
      if (!record) return;
      ctx.store.update('leaveRequests', record.id, {
        status: 'rejected',
        reviewerNotes: str(data.reviewerNotes),
        reviewedAt: nowIso(),
      });
      ctx.toast({ title: 'Leave request rejected', status: 'danger' });
    },
  };
}

export const LeaveRequestResource: ResourceDef = {
  id: 'DEMO-RESOURCE-011',
  slug: 'hr/leave-requests',
  collection: 'leaveRequests',
  label: 'Leave Requests',
  modelLabel: 'Leave Request',
  // TODO-VERIFY: record title attribute not set in source (§1).
  recordTitleField: 'id',
  archetype: 'full-view',
  form: {
    sections: [
      {
        heading: 'Leave Details',
        columns: 2,
        span: 'full',
        fields: [
          {
            name: 'employeeId',
            kind: 'select',
            label: 'Employee',
            required: true,
            relation: { collection: 'employees', labelField: 'name' },
            searchable: true,
          },
          {
            name: 'type',
            kind: 'toggle-buttons',
            label: 'Type',
            required: true,
            inline: true,
            span: 'full',
            options: enumOptions(LEAVE_TYPE),
          },
          {
            name: 'startDate',
            kind: 'date',
            label: 'Start date',
            required: true,
            onChangeDerive: (value, data) => {
              const days = computeDays(value, data.endDate);
              return days === null ? null : { daysRequested: days };
            },
          },
          {
            name: 'endDate',
            kind: 'date',
            label: 'End date',
            required: true,
            validate: (value, data) =>
              value && data.startDate && String(value) < String(data.startDate)
                ? 'The end date must be a date after or equal to start date.'
                : null,
            onChangeDerive: (value, data) => {
              const days = computeDays(data.startDate, value);
              return days === null ? null : { daysRequested: days };
            },
          },
          { name: 'startTime', kind: 'time', label: 'Start time (half days)' },
          { name: 'endTime', kind: 'time', label: 'End time (half days)' },
          {
            name: 'daysRequested',
            kind: 'number',
            label: 'Days requested',
            required: true,
            step: 0.5,
            minValue: 0,
            maxValue: 999.9,
            disabled: true,
          },
          {
            name: 'reason',
            kind: 'textarea',
            label: 'Reason',
            required: true,
            maxLength: 65535,
            span: 'full',
          },
        ],
      },
      {
        heading: 'Review',
        columns: 2,
        span: 'full',
        visibleWhen: (_data, operation) => operation === 'edit',
        fields: [
          {
            name: 'notice',
            kind: 'placeholder',
            label: 'Notice',
            span: 'full',
            content: () =>
              "Note: Approving this request will deduct days from the employee's leave balance.",
          },
          {
            name: 'status',
            kind: 'toggle-buttons',
            label: 'Status',
            required: true,
            inline: true,
            span: 'full',
            options: enumOptions(LEAVE_STATUS),
          },
          {
            name: 'approverId',
            kind: 'select',
            label: 'Approver',
            relation: { collection: 'employees', labelField: 'name' },
            searchable: true,
          },
          {
            name: 'reviewerNotes',
            kind: 'textarea',
            label: 'Reviewer notes',
            maxLength: 65535,
          },
        ],
      },
    ],
  },
  infolist: {
    sections: [
      {
        heading: 'Leave Details',
        columns: 3,
        span: 'full',
        entries: [
          {
            name: 'employeeId',
            label: 'Employee',
            getState: (record, ctx) => ctx.rel('employees', record.employeeId, 'name'),
          },
          {
            name: 'type',
            label: 'Type',
            kind: 'badge',
            color: enumBadge(LEAVE_TYPE).color,
            icon: enumBadge(LEAVE_TYPE).icon,
            format: (value) => enumLabel(LEAVE_TYPE, str(value) as never),
          },
          {
            name: 'status',
            label: 'Status',
            kind: 'badge',
            color: enumBadge(LEAVE_STATUS).color,
            icon: enumBadge(LEAVE_STATUS).icon,
            format: (value) => enumLabel(LEAVE_STATUS, str(value) as never),
          },
          { name: 'startDate', label: 'Start date', date: true },
          { name: 'endDate', label: 'End date', date: true },
          {
            name: 'daysRequested',
            label: 'Days requested',
            format: (value) => `${num(value)} days`,
          },
          {
            name: 'startTime',
            label: 'Start time (half days)',
            placeholder: 'N/A',
            format: (value) => (value ? str(value).slice(0, 5) : 'N/A'),
          },
          {
            name: 'endTime',
            label: 'End time (half days)',
            placeholder: 'N/A',
            format: (value) => (value ? str(value).slice(0, 5) : 'N/A'),
          },
          { name: 'reason', label: 'Reason', span: 'full' },
        ],
      },
      {
        heading: 'Review',
        columns: 2,
        span: 'full',
        entries: [
          {
            name: 'approverId',
            label: 'Approver',
            placeholder: 'Not yet assigned',
            getState: (record, ctx) =>
              ctx.rel('employees', record.approverId, 'name') || null,
          },
          {
            name: 'reviewedAt',
            label: 'Reviewed at',
            dateTime: true,
            placeholder: 'Not yet reviewed',
          },
          {
            name: 'reviewerNotes',
            label: 'Reviewer notes',
            placeholder: 'No notes',
            span: 'full',
          },
        ],
      },
    ],
  },
  columns: (ctx) => [
    {
      name: 'employeeId',
      label: 'Employee',
      sortable: true,
      searchable: true,
      getState: (record) => ctx.rel('employees', record.employeeId, 'name'),
    },
    badgeColumn('type', 'Type', LEAVE_TYPE),
    {
      // Inline SelectColumn: any transition, no reviewed_at/toast (§4).
      name: 'status',
      kind: 'select',
      label: 'Status',
      selectOptions: LEAVE_STATUS.map((o) => ({ value: o.value, label: o.label })),
      onUpdate: (record, value) => {
        if (typeof value !== 'string' || value === '') return;
        ctx.store.update('leaveRequests', record.id, {
          status: value as (typeof LEAVE_STATUS)[number]['value'],
        });
      },
    },
    { name: 'startDate', label: 'Start date', date: true, sortable: true },
    { name: 'endDate', label: 'End date', date: true, sortable: true },
    {
      name: 'daysRequested',
      label: 'Days requested',
      alignment: 'end',
      sortable: true,
      formatState: (value) => num(value).toFixed(1),
      summaries: [{ kind: 'sum', label: 'Sum' }],
    },
    {
      name: 'approverId',
      label: 'Approver',
      toggleable: true,
      toggledHiddenByDefault: true,
      placeholder: 'Not assigned',
      getState: (record) => ctx.rel('employees', record.approverId, 'name') || null,
    },
  ],
  // No filters — status filtering is via tabs (§4).
  defaultSort: { column: 'startDate', direction: 'desc' },
  tabs: [
    { id: 'all', label: 'All', badge: (ctx) => ctx.all('leaveRequests').length },
    ...LEAVE_STATUS.map((status) => ({
      id: status.value,
      label: status.label,
      badge: (ctx: DemoCtx) =>
        ctx.all('leaveRequests').filter((r) => r.status === status.value).length,
      filter: (record: DemoRecord) => record.status === status.value,
      serverFilter: { status: status.value },
    })),
  ],
  recordActions: [
    leaveApproveAction(),
    leaveRejectAction(),
    viewLinkAction('hr/leave-requests'),
    editLinkAction('hr/leave-requests'),
    blockedDeleteAction(),
  ],
  recordActionsGrouped: true,
  bulkActions: [
    {
      // Bulk approve/reject: pending only, silently skip others, no toast.
      name: 'approve',
      label: 'Approve',
      icon: 'o-check',
      color: 'success',
      requiresConfirmation: true,
      run: (ctx, _record, _data, selected) => {
        for (const request of selected ?? []) {
          if (request.status !== 'pending') continue;
          ctx.store.update('leaveRequests', request.id, {
            status: 'approved',
            reviewedAt: nowIso(),
          });
        }
      },
    },
    {
      name: 'reject',
      label: 'Reject',
      icon: 'o-x-mark',
      color: 'danger',
      form: [
        {
          name: 'reviewerNotes',
          kind: 'textarea',
          label: 'Reason for rejection',
          required: true,
        },
      ],
      run: (ctx, _record, data, selected) => {
        for (const request of selected ?? []) {
          if (request.status !== 'pending') continue;
          ctx.store.update('leaveRequests', request.id, {
            status: 'rejected',
            reviewerNotes: str(data.reviewerNotes),
            reviewedAt: nowIso(),
          });
        }
      },
    },
    blockedDeleteAction(),
  ],
  tableDeleteBlocked: true,
  viewHeaderActions: [leaveApproveAction(), leaveRejectAction()],
  createDefaults: () => ({
    // TODO-VERIFY: DB default status UNVERIFIED, expected pending (§3.1).
    status: 'pending',
    approverId: null,
    reviewerNotes: null,
    reviewedAt: null,
    startTime: null,
    endTime: null,
  }),
  beforeSave: (_ctx, data) => {
    const { notice: _notice, ...rest } = data;
    return {
      ...rest,
      // Recomputed server-side before create/save (§2).
      daysRequested: computeDays(data.startDate, data.endDate) ?? num(data.daysRequested),
      startTime: data.startTime ? str(data.startTime) : null,
      endTime: data.endTime ? str(data.endTime) : null,
      approverId: data.approverId ? str(data.approverId) : null,
      reviewerNotes: data.reviewerNotes ? str(data.reviewerNotes) : null,
    };
  },
};
