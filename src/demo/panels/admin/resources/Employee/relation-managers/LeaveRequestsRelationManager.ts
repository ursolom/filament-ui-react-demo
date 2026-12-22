/** Leave requests relation manager for Employees (read-only). */

import {
  badgeColumn,
  num,
} from '../../shared/hr';
import { type RelationManagerDef } from '../../../../../types';
import {
  LEAVE_STATUS,
  LEAVE_TYPE,
} from 'filament-ui-react/state';

export const employeeLeaveRequestsRelationManager: RelationManagerDef = {
  relationship: 'leaveRequests',
  title: 'Leave Requests',
  collection: 'leaveRequests',
  readOnly: true,
  canCreate: false,
  canEdit: false,
  canView: false,
  canDelete: false,
  rows: (ctx, parent) =>
    ctx.all('leaveRequests').filter((r) => r.employeeId === parent.id),
  columns: () => [
    badgeColumn('type', 'Type', LEAVE_TYPE),
    badgeColumn('status', 'Status', LEAVE_STATUS),
    { name: 'startDate', label: 'Start date', date: true, sortable: true },
    { name: 'endDate', label: 'End date', date: true, sortable: true },
    {
      name: 'daysRequested',
      label: 'Days requested',
      alignment: 'end',
      sortable: true,
      formatState: (value) => num(value).toFixed(1),
    },
  ],
  defaultSort: { column: 'startDate', direction: 'desc' },
};
