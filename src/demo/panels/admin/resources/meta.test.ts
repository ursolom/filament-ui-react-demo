/**
 * Resource metadata must mirror the descriptors: routing, route
 * data and global search read meta.ts so the descriptors can stay
 * in per-resource lazy chunks. If a descriptor's slug/collection/
 * labels/search change without meta.ts, this fails.
 * Run: bun test src/demo/panels/admin/resources/meta.test.ts
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { loadResourceEntry } from './index';
import { RESOURCE_META, matchAdminResource } from './meta';

describe('resource metadata', () => {
  test('every meta entry matches its loaded descriptor', async () => {
    assert.equal(RESOURCE_META.length, 15);
    for (const meta of RESOURCE_META) {
      const { def, pages } = await loadResourceEntry(meta.slug);
      assert.equal(def.slug, meta.slug, meta.slug);
      assert.equal(def.collection, meta.collection, meta.slug);
      assert.equal(def.label, meta.label, meta.slug);
      assert.equal(def.modelLabel, meta.modelLabel, meta.slug);
      assert.equal(def.recordTitleField, meta.recordTitleField, meta.slug);
      assert.equal(
        def.manageRelated?.slug,
        meta.manageRelatedSlug,
        meta.slug,
      );
      // Same object: search is defined once in meta.ts.
      assert.equal(def.globalSearch, meta.globalSearch, meta.slug);
      assert.equal(typeof pages.list, 'function', meta.slug);
    }
  });

  test('route matching resolves list/create/record/related', () => {
    assert.equal(matchAdminResource('/admin/shop/products')?.page, 'list');
    assert.equal(
      matchAdminResource('/admin/shop/products/create')?.page,
      'create',
    );
    const edit = matchAdminResource('/admin/tasks/task_1/edit');
    assert.equal(edit?.page, 'edit');
    assert.equal(edit?.recordId, 'task_1');
    assert.equal(edit?.meta.collection, 'tasks');
    assert.equal(
      matchAdminResource('/admin/blog/posts/post_1/comments')?.page,
      'related',
    );
    assert.equal(matchAdminResource('/admin/shop'), null);
    assert.equal(matchAdminResource('/admin/nope'), null);
  });
});
