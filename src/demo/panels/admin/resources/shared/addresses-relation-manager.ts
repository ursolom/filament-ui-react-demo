/** Shared addresses relation-manager factory (Customers and Brands). */

import {
  str,
  enumOptions,
  createRecord,
  medium,
  realBulkDeleteAction,
} from './shop';
import {
  type DemoRecord,
  type RelationManagerDef,
} from '../../../../types';
import {
  COUNTRY_CODE,
  enumLabel,
} from 'filament-ui-react/state';

/* ------------------------------------------------------------------ */
/* Shared: addresses manager (DEMO-RESOURCE-003 §5.1, 004 §5.2)       */
/* ------------------------------------------------------------------ */

/**
 * morphToMany addresses manager, identical for Customers and Brands:
 * Attach existing + Create in the header; Edit / Detach / Delete rows;
 * bulk Detach / Delete (all real). The owner side id array is
 * `addressIds` on both customers and brands (relationships.ts).
 */
export function addressesManager(owner: 'customers' | 'brands'): RelationManagerDef {
  const attachedIds = (parent: DemoRecord): string[] =>
    Array.isArray(parent.addressIds) ? (parent.addressIds as string[]) : [];
  return {
    relationship: 'addresses',
    title: 'Addresses',
    collection: 'addresses',
    rows: (ctx, parent) =>
      attachedIds(parent)
        .map((id) => ctx.get('addresses', id))
        .filter((row): row is DemoRecord => row !== null),
    columns: () => [
      { name: 'street', label: 'Street', formatState: medium },
      { name: 'zip', label: 'Zip' },
      { name: 'city', label: 'City' },
      {
        name: 'country',
        label: 'Country',
        // Enum label (INFERRED — NOT EXPLICITLY DEFINED IN SOURCE).
        getState: (record) =>
          record.country
            ? enumLabel(COUNTRY_CODE, str(record.country) as never)
            : '',
      },
    ],
    defaultSort: { column: 'city', direction: 'asc' },
    // stackedOnMobile() is documented for the customer addresses
    // manager (shop-customers.md §5.1), not the brand variant.
    stackedOnMobile: owner === 'customers',
    form: {
      sections: [
        {
          fields: [
            { name: 'street', kind: 'text', label: 'Street' },
            { name: 'zip', kind: 'text', label: 'Zip' },
            { name: 'city', kind: 'text', label: 'City' },
            { name: 'state', kind: 'text', label: 'State' },
            {
              name: 'country',
              kind: 'select',
              label: 'Country',
              searchable: true,
              options: enumOptions(COUNTRY_CODE),
            },
          ],
        },
      ],
    },
    createDefaults: () => ({
      street: null,
      zip: null,
      city: null,
      state: null,
      country: null,
    }),
    // Create also attaches the new address to the owner (morphToMany).
    onCreate: (ctx, parent, data) => {
      const address = createRecord(ctx, 'addresses', {
        street: null,
        zip: null,
        city: null,
        state: null,
        country: null,
        ...data,
      });
      ctx.store.attach(owner, parent.id, 'addressIds', 'addresses', address.id);
    },
    associate: {
      label: 'Attach',
      options: (ctx, parent) => {
        const attached = new Set(attachedIds(parent));
        return ctx
          .all('addresses')
          .filter((address) => !attached.has(address.id))
          .map((address) => ({
            value: address.id,
            // full_address generated column: "street, zip city".
            label:
              [str(address.street), [str(address.zip), str(address.city)].filter(Boolean).join(' ')]
                .filter(Boolean)
                .join(', ') || `#${address.id}`,
          }));
      },
      run: (ctx, parent, targetId) => {
        ctx.store.attach(owner, parent.id, 'addressIds', 'addresses', targetId);
      },
    },
    detach: {
      label: 'Detach',
      run: (ctx, parent, record) => {
        ctx.store.detach(owner, parent.id, 'addressIds', record.id);
      },
    },
    canCreate: true,
    canEdit: true,
    canView: false,
    canDelete: true,
    bulkActions: [
      {
        name: 'detach',
        label: 'Detach',
        icon: 'o-x-mark',
        color: 'danger',
        requiresConfirmation: true,
        run: (ctx, _record, _data, selected) => {
          // Bulk actions receive no parent record; resolve the owner as
          // the one whose addressIds contain every selected address.
          const selectedIds = (selected ?? []).map((record) => record.id);
          if (selectedIds.length === 0) return;
          const candidates = ctx
            .all(owner)
            .filter((candidate) =>
              selectedIds.every((id) => attachedIds(candidate).includes(id)),
            );
          if (candidates.length !== 1) return;
          for (const id of selectedIds) {
            ctx.store.detach(owner, candidates[0].id, 'addressIds', id);
          }
        },
      },
      realBulkDeleteAction('addresses'),
    ],
  };
}

