/** DEMO-RESOURCE-005 — Shop / Categories resource descriptor. */

import { categoryProductsRelationManager } from './relation-managers/ProductsRelationManager';
import {
  str,
  updateRecord,
  medium,
  editAction,
  blockedDeleteAction,
  metaSidebarSection,
  nameWithSlugField,
  slugField,
} from '../shared/shop';
import { type ResourceDef } from '../../../../types';

/* ------------------------------------------------------------------ */
/* DEMO-RESOURCE-005 — Shop / Categories (Product Categories)          */
/* ------------------------------------------------------------------ */

export const ShopCategoryResource: ResourceDef = {
  id: 'DEMO-RESOURCE-005',
  slug: 'shop/categories',
  collection: 'productCategories',
  // Official H1/breadcrumb/buttons: "Product Categories" /
  // "New product category" / "Import product categories"
  // (recapture); slug/folder still say Categories.
  label: 'Product Categories',
  modelLabel: 'Product Category',
  recordTitleField: 'name',
  // Index/create/edit; no view page, no tabs, no widgets, no filters,
  // not globally searchable. Flat list (no tree UI) with parent column.
  archetype: 'full',
  form: {
    columns: 3,
    sections: [
      {
        span: 2,
        columns: 2,
        fields: [
          nameWithSlugField(),
          slugField(),
          {
            // Parent options are top-level categories only, so the tree
            // is at most two levels deep through this form.
            name: 'parentId',
            kind: 'select',
            label: 'Parent',
            searchable: true,
            placeholder: 'Select parent category',
            span: 'full',
            options: (ctx) =>
              ctx
                .all('productCategories')
                .filter((category) => !category.parentId)
                .map((category) => ({
                  value: category.id,
                  label: str(category.name),
                })),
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
  columns: (ctx) => [
    {
      name: 'name',
      label: 'Name',
      sortable: true,
      searchable: true,
      formatState: medium,
      // Official widths at 1056px (recapture: Name 344 / Parent
      // 341 / Visibility 169); percentages sit below the raw
      // share because auto layout distributes the remainder.
      width: '31.4%',
    },
    {
      name: 'parentId',
      label: 'Parent',
      sortable: true,
      searchable: true,
      toggleable: true,
      width: '31.1%',
      getState: (record) =>
        ctx.rel('productCategories', record.parentId, 'name'),
    },
    {
      name: 'isVisible',
      kind: 'icon',
      label: 'Visibility',
      boolean: true,
      sortable: true,
      width: '14.8%',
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
  defaultSort: { column: 'name', direction: 'asc' },
  createDefaults: () => ({
    parentId: null,
    description: null,
    position: 0,
    isVisible: true,
    seoTitle: null,
    seoDescription: null,
  }),
  // Import header action columns (CategoryImporter,
  // DEMO_RESOURCE_INDEX §4): name, slug, parent (resolved by name or
  // slug), description, position, is_visible ("Visibility"), seo_title
  // ("SEO title"), seo_description ("SEO description"). Records resolve
  // by slug (upsert); position/seo_* have no form fields.
  importColumns: [
    'name',
    'slug',
    'parent',
    'description',
    'position',
    'isVisible',
    'seoTitle',
    'seoDescription',
  ],
  // Inline row actions: link-style Hide/Show, then Edit. No row Delete.
  recordActions: [
    {
      name: 'toggle_visibility',
      label: (record) => (record?.isVisible ? 'Hide' : 'Show'),
      // Same eye icon in both states (link-style action).
      icon: 'o-eye',
      color: 'gray',
      variant: 'link',
      run: (ctx, record) => {
        if (!record) return;
        updateRecord(ctx, 'productCategories', record.id, {
          isVisible: !record.isVisible,
        });
      },
    },
    editAction('shop/categories'),
  ],
  // Bulk delete is blocked with the warning toast.
  bulkActions: [blockedDeleteAction()],
  tableDeleteBlocked: true,

  relationManagers: [categoryProductsRelationManager],

};
