/** ManageRelatedRecords page template (Posts -> Comments). */

import { ViewRecordPage } from 'filament-ui-react/components/panels';
import {
  type DemoCtx,
  type DemoRecord,
  type ResourceDef,
  recordTitle,
  resourceBasePath,
} from '../types';
import { subNavigation } from './record-sub-navigation';
import { RelationManagerNode } from './relation-managers';

export function ResourceManageRelatedPage(props: {
  def: ResourceDef;
  ctx: DemoCtx;
  record: DemoRecord;
}) {
  return (
    <ResourceManageRelatedPageInner
      key={`${props.def.slug}:${props.record.id}`}
      {...props}
    />
  );
}

function ResourceManageRelatedPageInner({
  def,
  ctx,
  record,
}: {
  def: ResourceDef;
  ctx: DemoCtx;
  record: DemoRecord;
}) {
  const base = resourceBasePath(def);
  if (!def.manageRelated) return null;
  return (
    <ViewRecordPage<DemoRecord>
      heading={recordTitle(def, record)}
      breadcrumbs={[
        { label: def.label, href: base },
        { label: recordTitle(def, record), href: `${base}/${record.id}` },
        { label: def.manageRelated.label },
      ]}
      record={record}
      subNavigation={subNavigation(def, record, ctx, 'related')}
      infolist={
        <RelationManagerNode
          manager={def.manageRelated.manager}
          parent={record}
          parentCollection={def.collection}
          ctx={ctx}
        />
      }
    />
  );
}
