/** DEMO-RESOURCE-015 — Timesheets resource descriptor. */

import {
  TimesheetStatsWidget,
  TimesheetStatsQuery,
} from './widgets/TimesheetStatsWidget';
import {
  relationFilterOptions,
  num,
  today,
  blockedDeleteAction,
  editAction,
} from '../shared/projects';
import { formatDateDisplay } from '../../../../lib/formatting';
import {
  type DemoActionDef,
  type DemoCtx,
  type FieldDef,
  type ResourceDef,
} from '../../../../types';

/* ------------------------------------------------------------------ */
/* DEMO-RESOURCE-015 — Timesheets                                      */
/* ------------------------------------------------------------------ */

// FieldDef.onChangeDerive receives no ctx, so the employee options
// callback captures the latest ctx to resolve the employee's hourly
// rate for the auto-fill (project-timesheets.md §3 field 1).
// TODO-VERIFY: engine should pass ctx to onChangeDerive.
let capturedCtx: DemoCtx | null = null;

const timesheetTotal = (hours: unknown, hourlyRate: unknown): number =>
  Math.round(num(hours) * num(hourlyRate) * 100) / 100;

export const TimesheetResource: ResourceDef = {
  id: 'DEMO-RESOURCE-015',
  slug: 'timesheets',
  collection: 'timesheets',
  label: 'Timesheets',
  modelLabel: 'Timesheet',
  // Record title attribute not set in source (INFERRED); falls back to #id.
  recordTitleField: 'id',
  archetype: 'full',
  form: {
    sections: [
      {
        heading: 'Timesheet Entry',
        columns: 2,
        fields: [
          {
            name: 'employeeId',
            kind: 'select',
            label: 'Employee',
            required: true,
            searchable: true,
            options: (ctx) => {
              capturedCtx = ctx;
              return ctx
                .all('employees')
                .map((r) => ({ value: r.id, label: String(r.name ?? r.id) }));
            },
            // live(): copies the employee's hourly_rate when they have one.
            onChangeDerive: (value, data) => {
              const employee = capturedCtx?.get('employees', value);
              if (!employee || employee.hourlyRate == null) return null;
              return {
                hourlyRate: employee.hourlyRate,
                totalCost: timesheetTotal(data.hours, employee.hourlyRate),
              };
            },
          },
          {
            name: 'projectId',
            kind: 'select',
            label: 'Project',
            required: true,
            searchable: true,
            relation: { collection: 'projects', labelField: 'name' },
          },
          {
            name: 'taskId',
            kind: 'select',
            label: 'Task',
            searchable: true,
            // Filtered to the selected project's tasks; all tasks
            // when no project is chosen (project-timesheets.md §3).
            options: (ctx, data) =>
              ctx
                .all('tasks')
                .filter(
                  (task) => !data.projectId || task.projectId === data.projectId,
                )
                .map((task) => ({
                  value: task.id,
                  label: String(task.title ?? task.id),
                }))
                .sort((a, b) => a.label.localeCompare(b.label)),
            validate: (value, data, ctx) => {
              if (!value || !data.projectId) return null;
              const task = ctx.get('tasks', value);
              return task && task.projectId !== data.projectId
                ? 'The selected task does not belong to the selected project.'
                : null;
            },
          },
          { name: 'date', kind: 'date', label: 'Date', required: true },
          {
            name: 'hours',
            kind: 'number',
            label: 'Hours',
            required: true,
            step: 0.5,
            minValue: 0,
            maxValue: 999.9,
            suffix: 'hours',
            // live(onBlur) recomputes total cost (minutes ignored).
            onChangeDerive: (value, data) => ({
              totalCost: timesheetTotal(value, data.hourlyRate),
            }),
          },
          {
            name: 'minutes',
            kind: 'number',
            label: 'Minutes',
            required: true,
            integer: true,
            minValue: 0,
            maxValue: 59,
            suffix: 'min',
            defaultValue: 0,
            // Mask `99` in source; no descriptor mask field — TODO-VERIFY.
          },
          {
            name: 'isBillable',
            kind: 'toggle',
            label: 'Billable',
            span: 'full',
            defaultValue: true,
          },
          {
            name: 'hourlyRate',
            kind: 'number',
            label: 'Hourly rate',
            required: true,
            prefix: '$',
          step: 0.01,
            minValue: 0,
            maxValue: 999999.99,
            onChangeDerive: (value, data) => ({
              totalCost: timesheetTotal(data.hours, value),
            }),
          },
          {
            name: 'totalCost',
            kind: 'number',
            label: 'Total cost',
            prefix: '$',
          step: 0.01,
            minValue: 0,
            maxValue: 99999999.99,
            disabled: true,
          },
          {
            name: 'description',
            kind: 'textarea',
            label: 'Description',
            rows: 2,
            maxLength: 65535,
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
      summaries: [{ kind: 'count' }],
    },
    {
      name: 'projectId',
      label: 'Project',
      sortable: true,
      searchable: true,
      getState: (record) => ctx.rel('projects', record.projectId, 'name'),
    },
    {
      name: 'taskId',
      label: 'Task title',
      searchable: true,
      toggleable: true,
      limit: 30,
      placeholder: 'No task',
      getState: (record) => ctx.rel('tasks', record.taskId, 'title') || null,
    },
    {
      name: 'date',
      label: 'Date',
      date: true,
      sortable: true,
      summaries: [{ kind: 'range' }],
    },
    {
      name: 'hours',
      label: 'Hours',
      numeric: true,
      alignment: 'end',
      sortable: true,
      summaries: [
        { kind: 'sum', label: 'Total', numeric: true },
        { kind: 'average', label: 'Avg', numeric: true },
      ],
    },
    { name: 'isBillable', label: 'Billable', kind: 'icon', boolean: true, toggleable: true },
    {
      name: 'hourlyRate',
      label: 'Hourly rate',
      money: 'usd',
      alignment: 'end',
      sortable: true,
      toggleable: true,
      copyable: true,
    },
    {
      name: 'totalCost',
      label: 'Total cost',
      money: 'usd',
      alignment: 'end',
      sortable: true,
      summaries: [{ kind: 'sum', money: 'usd' }],
    },
  ],
  filters: (ctx) => [
    {
      name: 'employee',
      kind: 'select',
      label: 'Employee',
      attribute: 'employeeId',
      options: relationFilterOptions(ctx, 'employees'),
    },
    {
      name: 'project',
      kind: 'select',
      label: 'Project',
      attribute: 'projectId',
      options: relationFilterOptions(ctx, 'projects'),
    },
    { name: 'is_billable', kind: 'ternary', label: 'Billable', attribute: 'isBillable' },
    {
      name: 'date_range',
      kind: 'filter',
      label: 'Date range',
      // Server range filter targets the entry date field.
      attribute: 'date',
      // Custom from/until DatePickers in source; the descriptor has no
      // filter-form schema, so only predicate + indicators are declared.
      // TODO-VERIFY: engine rendering of the date-range filter form.
      apply: (record, value) => {
        const range = (value ?? {}) as { from?: string; until?: string };
        const date = String(record.date ?? '').slice(0, 10);
        if (range.from && date < range.from) return false;
        if (range.until && date > range.until) return false;
        return true;
      },
      indicators: (value) => {
        const range = (value ?? {}) as { from?: string; until?: string };
        return [
          ...(range.from ? [`From ${range.from}`] : []),
          ...(range.until ? [`Until ${range.until}`] : []),
        ];
      },
    },
  ],
  defaultSort: { column: 'date', direction: 'desc' },
  // Grouping (project-timesheets.md §4): employee.name "Employee",
  // project.name "Project", date "Date" (date-grouped); all
  // collapsible, user-selectable, none applied by default.
  groups: (ctx) => [
    {
      name: 'employee.name',
      label: 'Employee',
      collapsible: true,
      getValue: (record) => ctx.rel('employees', record.employeeId, 'name') || null,
    },
    {
      name: 'project.name',
      label: 'Project',
      collapsible: true,
      getValue: (record) => ctx.rel('projects', record.projectId, 'name') || null,
    },
    {
      name: 'date',
      label: 'Date',
      collapsible: true,
      getValue: (record) => String(record.date ?? '').slice(0, 10),
      getTitle: (value) => formatDateDisplay(value),
    },
  ],
  // TimesheetStats (project-timesheets.md §6), bound to the filtered
  // query. The computed-but-unshown avgHoursPerDay is not displayed.

  headerStats: TimesheetStatsWidget,
  headerStatsQuery: TimesheetStatsQuery,

  recordActions: [
    {
      // Icon-button only, no label/tooltip in source; flips is_billable,
      // disabled when the entry date is before 7 days ago. DemoActionDef
      // color is static, so the success/gray swap cannot be expressed —
      // TODO-VERIFY dynamic action color; icon still swaps.
      name: 'toggle_billable',
      label: (record) => (record?.isBillable ? 'Mark non-billable' : 'Mark billable'),
      variant: 'icon-button',
      color: (record) => (record?.isBillable ? 'success' : 'gray'),
      icon: (record) => (record?.isBillable ? 'currency-dollar' : 'no-symbol'),
      disabled: (record) => {
        const cutoff = new Date();
        cutoff.setDate(cutoff.getDate() - 7);
        return String(record?.date ?? '').slice(0, 10) < cutoff.toISOString().slice(0, 10);
      },
      run: (ctx, record) => {
        if (!record) return;
        ctx.store.update('timesheets', record.id, { isBillable: !record.isBillable });
      },
    },
    editAction('timesheets'),
    // No row Delete (project-timesheets.md §4).
  ],
  bulkActions: [
    {
      name: 'mark_billable',
      label: 'Mark billable',
      icon: 'currency-dollar',
      color: (record) => (record?.isBillable ? 'success' : 'gray'),
      requiresConfirmation: true,
      run: (ctx, _record, _data, selected) => {
        // No 7-day guard on bulk, no toast (project-timesheets.md §4).
        for (const row of selected ?? []) {
          ctx.store.update('timesheets', row.id, { isBillable: true });
        }
      },
    },
    {
      name: 'mark_non_billable',
      label: 'Mark non-billable',
      icon: 'no-symbol',
      color: 'gray',
      requiresConfirmation: true,
      run: (ctx, _record, _data, selected) => {
        for (const row of selected ?? []) {
          ctx.store.update('timesheets', row.id, { isBillable: false });
        }
      },
    },
    blockedDeleteAction(),
  ],
  // Bulk delete blocked; there is no row delete to block.
  tableDeleteBlocked: true,
  createDefaults: () => ({
    date: today(),
    minutes: 0,
    isBillable: true,
    taskId: null,
    description: null,
    totalCost: 0,
  }),
  // Server-side recompute on create/edit: total_cost = hours × hourly_rate.
  // Minutes are stored but never affect cost (project-timesheets.md §3).
  beforeSave: (ctx, data) => {
    let hourlyRate = data.hourlyRate;
    if (hourlyRate == null && data.employeeId) {
      hourlyRate = ctx.get('employees', data.employeeId)?.hourlyRate ?? hourlyRate;
    }
    return {
      ...data,
      hourlyRate,
      totalCost: timesheetTotal(data.hours, hourlyRate),
    };
  },
};
