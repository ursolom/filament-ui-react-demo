/** Employees relation manager for Departments (read-only, unreachable on manage page). */

import { badgeColumn } from '../../shared/hr';
import { type RelationManagerDef } from '../../../../../types';
import { EMPLOYMENT_TYPE } from 'filament-ui-react/state';

export const departmentEmployeesRelationManager: RelationManagerDef = {
  // Defined in source but unreachable on a ManageRecords page (§5);
  // included readOnly per task — a faithful engine does not surface it.
  relationship: 'employees',
  title: 'Employees',
  collection: 'employees',
  readOnly: true,
  canCreate: false,
  canEdit: false,
  canView: false,
  canDelete: false,
  rows: (ctx, parent) =>
    ctx.all('employees').filter((e) => e.departmentId === parent.id),
  columns: () => [
    { name: 'name', label: 'Name', searchable: true, sortable: true },
    { name: 'email', label: 'Email', searchable: true, copyable: true },
    { name: 'jobTitle', label: 'Job title', sortable: true, toggleable: true },
    badgeColumn('employmentType', 'Employment type', EMPLOYMENT_TYPE),
    { name: 'isActive', kind: 'icon', label: 'Active', boolean: true },
  ],
  defaultSort: { column: 'name', direction: 'asc' },
};
