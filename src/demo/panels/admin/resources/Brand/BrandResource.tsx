/** DEMO-RESOURCE-004 — Shop / Brands resource descriptor. */

import { brandAddressesRelationManager } from './relation-managers/AddressesRelationManager';
import { brandProductsRelationManager } from './relation-managers/ProductsRelationManager';
import {
  str,
  medium,
  editAction,
  blockedDeleteAction,
  metaSidebarSection,
  nameWithSlugField,
  slugField,
} from '../shared/shop';
import {
  type DemoActionDef,
  type ResourceDef,
} from '../../../../types';

/* ------------------------------------------------------------------ */
/* DEMO-RESOURCE-004 — Shop / Brands                                   */
/* ------------------------------------------------------------------ */

/** visit_website: row action and edit-header action, identical. */
function visitWebsiteAction(): DemoActionDef {
  return {
    name: 'visit_website',
    label: 'Visit website',
    icon: 'arrow-top-right-on-square',
    color: 'gray',
    tooltip: 'Open brand website',
    hidden: (record) => str(record?.website) === '',
    href: (record) => str(record?.website),
    openInNewTab: true,
  };
}

export const BrandResource: ResourceDef = {
  id: 'DEMO-RESOURCE-004',
  slug: 'shop/brands',
  collection: 'brands',
  label: 'Brands',
  modelLabel: 'Brand',
  recordTitleField: 'name',
  // Index/create/edit; no view page, no tabs, no widgets, no filters,
  // not globally searchable.
  archetype: 'full',
  form: {
    columns: 3,
    sections: [
      {
        // Main section spans lg:3 on create / lg:2 on edit in source;
        // name+slug sit in a 2-column grid, the rest stack full width.
        span: 2,
        columns: 2,
        fields: [
          nameWithSlugField(),
          slugField(),
          {
            name: 'website',
            kind: 'url',
            label: 'Website',
            required: true,
            url: true,
            maxLength: 255,
            span: 'full',
          },
          {
            name: 'isVisible',
            kind: 'toggle',
            label: 'Visibility',
            defaultValue: true,
            span: 'full',
          },
          {
            name: 'description',
            kind: 'rich',
            label: 'Description',
            span: 'full',
          },
        ],
      },
      metaSidebarSection('Created'),
    ],
  },
  columns: () => [
    {
      name: 'name',
      label: 'Name',
      sortable: true,
      searchable: true,
      formatState: medium,
    },
    {
      // Plain text, not a link (the icon action opens it).
      name: 'website',
      label: 'Website',
      sortable: true,
      searchable: true,
      toggleable: true,
    },
    {
      name: 'isVisible',
      kind: 'icon',
      label: 'Visibility',
      boolean: true,
      sortable: true,
    },
    {
      name: 'updatedAt',
      label: 'Last modified at',
      date: true,
      sortable: true,
      toggleable: true,
      toggledHiddenByDefault: true,
    },
  ],
  // reorderable('sort'): drag-and-drop rows persisted to `sort`.
  reorderableField: 'sort',
  defaultSort: { column: 'sort', direction: 'asc' },
  createDefaults: (ctx) => ({
    website: null,
    description: null,
    position: 0,
    isVisible: true,
    seoTitle: null,
    seoDescription: null,
    sort: ctx.all('brands').length,
    addressIds: [],
  }),
  // Export header action columns (BrandExporter, DEMO_RESOURCE_INDEX §4):
  // id (label "ID"), name, slug, website, created_at,
  // updated_at (label "Last modified at").
  exportColumns: ['id', 'name', 'slug', 'website', 'createdAt', 'updatedAt'],
  // Row actions: globe-alt visit-website icon, trash (blocked
  // delete) icon, then Edit as a text link.
  recordActions: [
    { ...visitWebsiteAction(), variant: 'icon-button' as const },
    {
      name: 'toggle_visibility',
      label: (record) => (record?.isVisible ? 'Hide brand' : 'Show brand'),
      tooltip: undefined,
      variant: 'icon-button' as const,
      icon: (record) => (record?.isVisible ? 'eye-slash' : 'eye'),
      color: (record) => (record?.isVisible ? 'danger' : 'success'),
      run: (ctx, record) => {
        if (!record) return;
        ctx.store.update('brands', record.id, { isVisible: !record.isVisible });
      },
    },
    editAction('shop/brands', 'link'),
  ],
  // Bulk delete is blocked with the warning toast.
  bulkActions: [blockedDeleteAction()],
  tableDeleteBlocked: true,
  editHeaderActions: [visitWebsiteAction()],

  relationManagers: [brandProductsRelationManager, brandAddressesRelationManager],

};
