/** DEMO-RESOURCE-003 — Shop / Customers resource descriptor. */

import { customerAddressesRelationManager } from './relation-managers/AddressesRelationManager';
import { customerPaymentsRelationManager } from './relation-managers/PaymentsRelationManager';
import {
  str,
  medium,
  editAction,
  blockedDeleteAction,
  restoreForceDeleteActions,
  metaSidebarSection,
} from '../shared/shop';
import {
  type DemoActionDef,
  type ResourceDef,
} from '../../../../types';
import {
  COUNTRY_CODE,
  enumLabel,
} from 'filament-ui-react/state';

/* ------------------------------------------------------------------ */
/* DEMO-RESOURCE-003 — Shop / Customers                                */
/* ------------------------------------------------------------------ */

/**
 * send_email: identical row action and edit-header action. Demo stub —
 * collects subject/body, sends no real email, success toast only.
 */
function sendEmailAction(): DemoActionDef {
  return {
    name: 'send_email',
    label: 'Send email',
    icon: 'envelope',
    color: 'info',
    modalWidth: 'lg',
    submitLabel: 'Send',
    form: [
      {
        name: 'to',
        kind: 'email',
        label: 'To',
        email: true,
        disabled: true,
      },
      { name: 'subject', kind: 'text', label: 'Subject', required: true },
      {
        name: 'body',
        kind: 'rich',
        label: 'Body',
        required: true,
        span: 'full',
      },
    ],
    fillForm: (record) => ({ to: record?.email }),
    run: (ctx, record) => {
      ctx.toast({
        title: `Email sent to ${str(record?.name)}`,
        status: 'success',
      });
    },
  };
}

export const CustomerResource: ResourceDef = {
  id: 'DEMO-RESOURCE-003',
  slug: 'shop/customers',
  collection: 'customers',
  label: 'Customers',
  modelLabel: 'Customer',
  recordTitleField: 'name',
  // Index/create/edit; no view page, no tabs, no widgets. Trashed
  // customers still open on edit.
  archetype: 'full',
  form: {
    columns: 3,
    sections: [
      {
        // Main section spans lg:3 on create / lg:2 on edit in source;
        // the descriptor span is static, sidebar is edit-only.
        span: 2,
        columns: 2,
        fields: [
          { name: 'name', kind: 'text', label: 'Name', required: true, maxLength: 255 },
          {
            name: 'email',
            kind: 'email',
            label: 'Email address',
            required: true,
            email: true,
            maxLength: 255,
            unique: true,
          },
          { name: 'phone', kind: 'text', label: 'Phone', maxLength: 255 },
          {
            name: 'birthday',
            kind: 'date',
            label: 'Birthday',
            // maxDate('today'): future dates rejected.
            validate: (value) => {
              if (value === null || value === undefined || value === '') return null;
              return str(value).slice(0, 10) >
                new Date().toISOString().slice(0, 10)
                ? 'The birthday must be a date before or equal to today.'
                : null;
            },
          },
        ],
      },
      metaSidebarSection('Created'),
    ],
  },
  columns: (ctx) => [
    {
      name: 'name',
      label: 'Name',
      sortable: true,
      searchable: true,
      individuallySearchable: true,
      formatState: medium,
    },
    {
      name: 'email',
      label: 'Email address',
      copyable: true,
      sortable: true,
      // Individual search only; excluded from the global table search.
      searchable: false,
      individuallySearchable: true,
    },
    {
      name: 'country',
      label: 'Country',
      toggleable: true,
      // Label of the first address's country, empty when none.
      getState: (record) => {
        const addressIds = Array.isArray(record.addressIds)
          ? (record.addressIds as string[])
          : [];
        const first = addressIds
          .map((id) => ctx.get('addresses', id))
          .find((address) => address !== null);
        return first?.country
          ? enumLabel(COUNTRY_CODE, str(first.country) as never)
          : '';
      },
    },
    {
      name: 'phone',
      label: 'Phone',
      sortable: true,
      searchable: true,
      toggleable: true,
    },
  ],
  filters: () => [{ name: 'trashed', kind: 'trashed', label: 'Trashed' }],
  // stackedOnMobile(): rows stack into cards on small screens (§4).
  stackedOnMobile: true,
  defaultSort: { column: 'name', direction: 'asc' },
  createDefaults: () => ({
    phone: '',
    birthday: null,
    photo: null,
    addressIds: [],
    deletedAt: null,
  }),
  // Inline row actions (not grouped): send_email, then Edit. No row Delete.
  recordActions: [sendEmailAction(), editAction('shop/customers')],
  // Bulk delete is blocked with the warning toast.
  bulkActions: [blockedDeleteAction()],
  tableDeleteBlocked: true,
  editHeaderActions: [
    sendEmailAction(),
    ...restoreForceDeleteActions('customers', 'shop/customers'),
  ],

  relationManagers: [customerAddressesRelationManager, customerPaymentsRelationManager],

  globalSearch: {
    attributes: (record) => [str(record.name), str(record.email)],
  },
};
