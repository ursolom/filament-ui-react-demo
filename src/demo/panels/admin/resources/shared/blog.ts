/**
 * Blog resources — DEMO-RESOURCE-006 (Posts), DEMO-RESOURCE-007
 * (Blog Categories), DEMO-RESOURCE-008 (Authors), in navigation order.
 *
 * Specs: 04-demo-analysis/resources/blog-{posts,categories,authors}.md.
 * Descriptors only (src/demo/types/): the engine renders pages/tables/
 * modals and performs default CRUD; custom behaviour lives in the
 * documented actions below. Publication state is derived from
 * `publishedAt` via selectors.postStatus — there is no status column
 * (DEMO-RESOURCE-006 §1).
 */

import { type DemoRecord } from '../../../../types';
import { type Post } from 'filament-ui-react/state';
import { postStatus } from 'filament-ui-react/state';

/** Laravel Str::slug equivalent for the create-only slug auto-fill. */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Slug auto-fill runs on create only; edit never regenerates it. */
export function deriveSlug(value: unknown, _data: Record<string, unknown>, operation: 'create' | 'edit') {
  return operation === 'create' ? { slug: slugify(String(value ?? '')) } : null;
}

export function isPublished(record: DemoRecord | undefined): boolean {
  return record !== undefined && postStatus(record as unknown as Post) === 'published';
}

export function blankToNull(value: unknown): unknown {
  return value === '' || value === undefined ? null : value;
}
