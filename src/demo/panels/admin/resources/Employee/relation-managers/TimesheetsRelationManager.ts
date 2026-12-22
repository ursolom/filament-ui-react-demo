/** Timesheets relation manager for Employees (read-only). */

import { num } from '../../shared/hr';
import { type RelationManagerDef } from '../../../../../types';

export const employeeTimesheetsRelationManager: RelationManagerDef = {
  relationship: 'timesheets',
  title: 'Timesheets',
  collection: 'timesheets',
  readOnly: true,
  canCreate: false,
  canEdit: false,
  canView: false,
  canDelete: false,
  rows: (ctx, parent) =>
    ctx.all('timesheets').filter((t) => t.employeeId === parent.id),
  columns: (ctx) => [
    {
      name: 'projectId',
      label: 'Project',
      sortable: true,
      getState: (record) => ctx.rel('projects', record.projectId, 'name'),
    },
    { name: 'date', label: 'Date', date: true, sortable: true },
    {
      name: 'hours',
      label: 'Hours',
      alignment: 'end',
      sortable: true,
      formatState: (value) => num(value).toFixed(1),
    },
    { name: 'isBillable', kind: 'icon', label: 'Billable', boolean: true },
    {
      name: 'totalCost',
      label: 'Total cost',
      money: 'usd',
      alignment: 'end',
      sortable: true,
    },
  ],
  defaultSort: { column: 'date', direction: 'desc' },
};
