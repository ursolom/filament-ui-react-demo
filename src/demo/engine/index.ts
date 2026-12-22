/**
 * Phase 6 — resource page engine.
 *
 * Turns a ResourceDef descriptor into the documented Filament pages:
 * ListRecords (tabs + header stats + table), CreateRecord (flat or
 * wizard), EditRecord (+ relation managers), ViewRecord (infolist),
 * ManageRecords (modal CRUD), ManageRelatedRecords, using only the
 * Phase 3 panels/tables/actions/widgets/infolists components and the
 * Phase 5 store. CRUD mutates the store and persists via its
 * localStorage envelope.
 *
 * Default action order mirrors the demo specs: documented custom
 * actions first (as listed in each resource spec), then the Filament
 * defaults View/Edit/Delete (row), Delete bulk, and edit-page Delete.
 * Where a spec documents blocked table deletes, those deletes show
 * the warning toast and delete nothing (edit-page delete is real).
 */

export * from './actions';
export * from './infolist';
export * from './relation-managers';
export * from './record-sub-navigation';
export * from './list-page';
export * from './form-page';
export * from './view-page';
export * from './manage-related-page';
export * from './save-record';
export * from './form';
