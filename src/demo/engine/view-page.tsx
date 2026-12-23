/** ViewRecord page template for a resource descriptor. */

import { type ActionDef } from 'filament-ui-react/components/actions';
import { ViewRecordPage } from 'filament-ui-react/components/panels';
import {
  type DemoCtx,
  type DemoRecord,
  type ResourceDef,
  recordTitle,
  resourceBasePath,
} from '../types';
import {
  dedupeActions,
  toActionDef,
} from './actions';
import { InfolistRenderer } from './infolist';
import { subNavigation } from './record-sub-navigation';
import { RelationManagersNode } from './relation-managers';

export function ResourceViewPage(props: {
  def: ResourceDef;
  ctx: DemoCtx;
  record: DemoRecord;
}) {
  return (
    <ResourceViewPageInner
      key={`${props.def.slug}:${props.record.id}`}
      {...props}
    />
  );
}

function ResourceViewPageInner({
  def,
  ctx,
  record,
}: {
  def: ResourceDef;
  ctx: DemoCtx;
  record: DemoRecord;
}) {
  const base = resourceBasePath(def);
  // Dedupe: Projects/Posts declare Edit in viewHeaderActions and the
  // engine appends its own — first (custom) wins, one Edit total.
  const headerActions: ActionDef<DemoRecord>[] = dedupeActions([
    ...(def.viewHeaderActions ?? []).map((a) => toActionDef(a, ctx)),
    {
      name: 'edit',
      label: 'Edit',
      icon: 'pencil-square',
      href: `${base}/${record.id}/edit`,
    },
  ]);
  return (
    <ViewRecordPage<DemoRecord>
      modelLabel={def.modelLabel}
      modelLabelPlural={def.label}
      recordTitle={recordTitle(def, record)}
      listUrl={base}
      heading={recordTitle(def, record)}
      breadcrumbs={[
        { label: def.label, href: base },
        { label: recordTitle(def, record) },
        { label: 'View' },
      ]}
      record={record}
      headerActions={headerActions}
      subNavigation={subNavigation(def, record, ctx, 'view')}
      infolist={
        def.infolist ? (
          <InfolistRenderer schema={def.infolist} record={record} ctx={ctx} />
        ) : undefined
      }
      relationManagers={
        def.relationManagers?.length ? (
          <RelationManagersNode
            managers={def.relationManagers}
            parent={record}
            parentCollection={def.collection}
            ctx={ctx}
          />
        ) : undefined
      }
    />
  );
}
