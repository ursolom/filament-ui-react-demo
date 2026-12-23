/** Product form schema, reused by Brands/Categories products managers. */

import {
  nameWithSlugField,
  slugField,
} from '../../shared/shop';
import {
  type FieldDef,
  type FormSchemaDef,
} from '../../../../../types';

/* ------------------------------------------------------------------ */
/* Shared: product form / table (DEMO-RESOURCE-001 §3–§4), reused by  */
/* the Brands and Categories products relation managers               */
/* (DEMO-RESOURCE-004 §5.1, DEMO-RESOURCE-005 §5)                     */
/* ------------------------------------------------------------------ */

/** Non-form product state fields, filled on create. */
export function productCreateDefaults(): Record<string, unknown> {
  return {
    brandId: null,
    description: null,
    featured: false,
    type: null,
    seoTitle: null,
    seoDescription: null,
    weightValue: null,
    weightUnit: null,
    heightValue: null,
    heightUnit: null,
    widthValue: null,
    widthUnit: null,
    depthValue: null,
    depthUnit: null,
    volumeValue: null,
    volumeUnit: null,
    categoryIds: [],
    images: [],
    backorder: false,
    requiresShipping: false,
    isVisible: true,
  };
}

/** Pricing fields share numeric bounds + the documented regex. */
export function priceField(name: string, label: string, helperText?: string): FieldDef {
  return {
    name,
    kind: 'number',
    label,
    required: true,
    minValue: 0,
    maxValue: 99999999.99,
    pattern: /^\d{1,6}(\.\d{0,2})?$/,
    prefix: '$',
    step: 0.01,
    helperText,
  };
}

export function stockField(name: string, label: string, helperText?: string): FieldDef {
  return {
    name,
    kind: 'number',
    label,
    required: true,
    integer: true,
    minValue: 0,
    // maxValue(18446744073709551615) in source (unsigned bigint).
    maxValue: 18446744073709551615,
    helperText,
  };
}

/**
 * Product form, schema columns(3): left group span 2, right group span 1.
 * `hideBrand` mirrors hiddenOn(ProductsRelationManager::class) when the
 * form is embedded under Brands/Categories.
 */
export function productForm(hideBrand: boolean): FormSchemaDef {
  const associationFields: FieldDef[] = [];
  if (!hideBrand) {
    associationFields.push({
      name: 'brandId',
      kind: 'select',
      label: 'Brand',
      searchable: true,
      relation: { collection: 'brands', labelField: 'name' },
    });
  }
  associationFields.push({
    name: 'categoryIds',
    kind: 'multiselect',
    label: 'Product categories',
    required: true,
    multiple: true,
    relation: { collection: 'productCategories', labelField: 'name' },
  });

  return {
    columns: 3,
    sections: [
      {
        span: 2,
        columns: 2,
        fields: [
          nameWithSlugField(),
          slugField(),
          {
            name: 'description',
            kind: 'rich',
            label: 'Description',
            span: 'full',
          },
        ],
      },
      {
        heading: 'Images',
        span: 2,
        collapsible: true,
        fields: [
          {
            // Spatie media collection `product-images`; state field `images`.
            // TODO-VERIFY: reorderable() has no descriptor equivalent.
            name: 'images',
            kind: 'file',
            hiddenLabel: true,
            multiple: true,
            maxFiles: 5,
            // PNG/WebP/etc. must work: jpeg-only rejected
            // ordinary PNG product photos before upload.
            accept: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'],
          },
        ],
      },
      {
        heading: 'Pricing',
        span: 2,
        columns: 2,
        fields: [
          priceField('price', 'Price'),
          priceField('oldPrice', 'Compare at price'),
          priceField('cost', 'Cost per item', "Customers won't see this price."),
        ],
      },
      {
        heading: 'Inventory',
        span: 2,
        columns: 2,
        fields: [
          {
            name: 'sku',
            kind: 'text',
            label: 'SKU (Stock Keeping Unit)',
            required: true,
            maxLength: 255,
            unique: true,
          },
          {
            name: 'barcode',
            kind: 'text',
            label: 'Barcode (ISBN, UPC, GTIN, etc.)',
            required: true,
            maxLength: 255,
            unique: true,
          },
          stockField('qty', 'Quantity'),
          stockField(
            'securityStock',
            'Security stock',
            'The minimum quantity to keep before a low-stock warning is shown.',
          ),
        ],
      },
      {
        heading: 'Shipping',
        span: 2,
        columns: 2,
        fields: [
          {
            name: 'backorder',
            kind: 'checkbox',
            label: 'Allow purchases when out of stock',
          },
          {
            name: 'requiresShipping',
            kind: 'checkbox',
            label: 'This product will be shipped',
          },
        ],
      },
      {
        heading: 'Status',
        span: 1,
        fields: [
          {
            name: 'isVisible',
            kind: 'toggle',
            label: 'Visibility',
            defaultValue: true,
            helperText:
              'Controls whether this product appears in sales channels.',
          },
          {
            name: 'publishedAt',
            kind: 'date',
            label: 'Publishing date',
            required: true,
            defaultValue: new Date().toISOString().slice(0, 10),
          },
        ],
      },
      {
        heading: 'Associations',
        span: 1,
        fields: associationFields,
      },
    ],
  };
}
