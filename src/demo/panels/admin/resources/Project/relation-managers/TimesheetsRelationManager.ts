/** Timesheets relation manager for Projects (read-only). */

import { type RelationManagerDef } from '../../../../../types';

export const projectTimesheetsRelationManager: RelationManagerDef = {
  // Timesheets hasMany (projects.md §5.2): read-only, labeled summaries.
  relationship: 'timesheets',
  title: 'Timesheets',
  collection: 'timesheets',
  readOnly: true,
  canCreate: false,
  canEdit: false,
  canView: false,
  canDelete: false,
  rows: (ctx, parent) => ctx.all('timesheets').filter((t) => t.projectId === parent.id),
  columns: (ctx) => [
    {
      name: 'employeeId',
      label: 'Employee',
      sortable: true,
      getState: (record) => ctx.rel('employees', record.employeeId, 'name'),
    },
    { name: 'date', label: 'Date', date: true, sortable: true },
    {
      name: 'hours',
      label: 'Hours',
      numeric: true,
      alignment: 'end',
      sortable: true,
      summaries: [{ kind: 'sum', label: 'Total hours', numeric: true }],
    },
    { name: 'isBillable', label: 'Billable', kind: 'icon', boolean: true },
    {
      name: 'totalCost',
      label: 'Total cost',
      money: 'usd',
      alignment: 'end',
      sortable: true,
      summaries: [{ kind: 'sum', label: 'Total cost', money: 'usd' }],
    },
  ],
  defaultSort: { column: 'date', direction: 'desc' },
};
