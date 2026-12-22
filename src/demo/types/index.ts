/**
 * Phase 6 — Demo resource descriptor contracts.
 *
 * Specs: 04-demo-analysis/DEMO_RESOURCE_INDEX.md, DEMO_PAGE_INDEX.md,
 * DEMO_NAVIGATION_MAP.md (DEMO-NAV-001), per-resource specs in
 * 04-demo-analysis/resources/*.md (DEMO-RESOURCE-001..015).
 *
 * One descriptor per resource drives routing, list/create/edit/view/
 * manage pages, relation managers, global search and nav badges
 * (DEMO_RESOURCE_INDEX React Guidance). Descriptors compose ONLY the
 * existing component library (tables/forms/infolists/actions/widgets/
 * panels) and the Phase 5 store — no new UI primitives are invented.
 *
 * Records are handled as `DemoRecord` (id + camelCase fields from
 * src/state/types.ts); relation display values are resolved through
 * DemoCtx helpers so column `getState` can read e.g. brand name.
 */

export * from './context';
export * from './form';
export * from './infolist';
export * from './actions';
export * from './resource';
