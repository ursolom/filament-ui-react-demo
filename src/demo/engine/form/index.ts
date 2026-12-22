/**
 * Phase 6 — form schema renderer + validation for Demo descriptors.
 *
 * Composes the Phase 3 forms/schemas components only. Field kinds map
 * 1:1 to documented Filament field components (FIELD_OVERVIEW);
 * validation mirrors each resource spec's documented rules
 * (required/unique/maxLength/min/max/regex/email/url).
 */

export * from './form-data';
export * from './validation';
export * from './FieldRenderer';
export * from './FormRenderer';
export { slugify } from '../../lib/formatting';
