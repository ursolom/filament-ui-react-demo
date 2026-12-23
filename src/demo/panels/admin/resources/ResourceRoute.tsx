/**
 * Renders one admin resource route, loading that resource's chunk
 * (descriptor + thin pages, and through them the page engine) on
 * first visit. The lazy component is cached per slug+page kind so
 * revisiting a resource — or switching list → edit → view — never
 * re-suspends once its chunk has arrived.
 *
 * Routes with no registered thin page fall back to the generic
 * engine page, exactly as the previous static registry did; the
 * engine is imported inside the loader so dashboard/login routes
 * never pay for it.
 */

import { lazy, type ComponentType } from 'react';
import type { DemoCtx, DemoRecord } from '../../../types';
import { loadResourceEntry, type ResourcePageProps } from './index';
import type { AdminResourcePageKind } from './meta';

const pageCache = new Map<string, ComponentType<ResourcePageProps>>();

function resourcePage(
  slug: string,
  page: AdminResourcePageKind,
): ComponentType<ResourcePageProps> {
  const key = `${slug}:${page}`;
  let component = pageCache.get(key);
  if (!component) {
    component = lazy(async () => {
      const entry = await loadResourceEntry(slug);
      const Page = entry.pages[page];
      if (Page) return { default: Page };
      const engine = await import('../../../engine');
      const { def } = entry;
      const Generic: ComponentType<ResourcePageProps> = ({ ctx, record }) =>
        page === 'list' ? (
          <engine.ResourceListPage def={def} ctx={ctx} />
        ) : page === 'create' ? (
          <engine.ResourceCreatePage def={def} ctx={ctx} />
        ) : page === 'edit' ? (
          <engine.ResourceEditPage def={def} ctx={ctx} record={record!} />
        ) : page === 'related' ? (
          <engine.ResourceManageRelatedPage def={def} ctx={ctx} record={record!} />
        ) : (
          <engine.ResourceViewPage def={def} ctx={ctx} record={record!} />
        );
      return { default: Generic };
    });
    pageCache.set(key, component);
  }
  return component;
}

export function ResourceRoute({
  slug,
  page,
  ctx,
  record,
}: {
  slug: string;
  page: AdminResourcePageKind;
  ctx: DemoCtx;
  record?: DemoRecord;
}) {
  const Page = resourcePage(slug, page);
  return <Page ctx={ctx} record={record} />;
}
