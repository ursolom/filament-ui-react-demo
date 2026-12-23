/**
 * DEMO-DASHBOARD-002 — Shop dashboard page: filters form plus
 * DEMO-WIDGET-001..008 (widgets/shop/*), reacting to the filters
 * except FlaggedOrders (spec-verified).
 */

import {
  useMemo,
  useState,
} from 'react';
import {
  DatePicker,
  Select,
} from 'filament-ui-react/components/forms';
import { DashboardPage } from 'filament-ui-react/components/panels';
import { Section } from 'filament-ui-react/components/schemas';
import { WidgetGrid } from 'filament-ui-react/components/widgets';
import { ORDER_STATUS } from 'filament-ui-react/state';
import { flaggedOrders } from 'filament-ui-react/state';
import { useSimulatedLoading } from '../../../lib/latency';
import { num } from '../../../lib/metrics';
import { recordInTenant, tenantRecords } from '../../../lib/tenant-scope';
import {
  type DemoCtx,
  type DemoRecord,
} from '../../../types';
import { DashboardLoading } from '../widgets/DashboardLoading';
import {
  CustomerGrowthWidget,
  customersInDateRange,
} from '../widgets/shop/CustomerGrowthWidget';
import { CustomerSegmentsWidget } from '../widgets/shop/CustomerSegmentsWidget';
import { FlaggedOrdersWidget } from '../widgets/shop/FlaggedOrdersWidget';
import { OrderValueDistributionWidget } from '../widgets/shop/OrderValueDistributionWidget';
import { OrdersYearOverYearWidget } from '../widgets/shop/OrdersYearOverYearWidget';
import { ProductMarginAnalysisWidget } from '../widgets/shop/ProductMarginAnalysisWidget';
import { ShopStatsOverviewWidget } from '../widgets/shop/ShopStatsOverviewWidget';
import { TopProductsByRevenueWidget } from '../widgets/shop/TopProductsByRevenueWidget';

interface ShopFilters {
  startDate: string | null;
  endDate: string | null;
  orderStatuses: string[];
  productCategory: string | null;
}

export function ShopDashboard({ ctx }: { ctx: DemoCtx }) {
  const loading = useSimulatedLoading('dashboard:shop');
  const [filters, setFilters] = useState<ShopFilters>({
    startDate: null,
    endDate: null,
    orderStatuses: [],
    productCategory: null,
  });

  const data = useMemo(() => {
    // Tenant-scoped: the local store mixes seeded tenants, and
    // dashboard numbers must be the session organization's only.
    const ordersAll = tenantRecords(ctx, 'orders');
    const customers = tenantRecords(ctx, 'customers');
    const products = tenantRecords(ctx, 'products');
    const items = tenantRecords(ctx, 'orderItems');
    const inRange = (record: DemoRecord) => {
      const date = String(record.createdAt ?? '').slice(0, 10);
      if (filters.startDate && date < filters.startDate) return false;
      if (filters.endDate && date > filters.endDate) return false;
      return true;
    };
    let orders = ordersAll.filter(inRange);
    // Prior-year comparison series: same status filter, but not
    // the date range (it is bucketed 12 months back by the
    // widget). Comparing filtered current vs unfiltered prior
    // made the YoY chart lie whenever a status filter was set.
    let priorOrders = ordersAll;
    if (filters.orderStatuses.length) {
      const byStatus = (o: DemoRecord) =>
        filters.orderStatuses.includes(String(o.status));
      orders = orders.filter(byStatus);
      priorOrders = priorOrders.filter(byStatus);
    }
    let scopedProducts = products;
    if (filters.productCategory) {
      scopedProducts = products.filter((p) =>
        Array.isArray(p.categoryIds)
          ? (p.categoryIds as string[]).includes(filters.productCategory!)
          : false,
      );
    }
    const scopedProductIds = new Set(scopedProducts.map((p) => p.id));
    const scopedOrderIds = new Set(orders.map((o) => o.id));
    const scopedItems = items.filter(
      (item) =>
        scopedProductIds.has(String(item.productId)) &&
        scopedOrderIds.has(String(item.orderId)),
    );
    return { orders, priorOrders, customers, products: scopedProducts, items: scopedItems };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx.state, filters]);

  const { orders, customers, products, items } = data;
  // Cancelled orders are not revenue.
  const revenue = orders
    .filter((o) => o.status !== 'cancelled')
    .reduce((sum, o) => sum + num(o.totalPrice), 0);
  const ordersByCustomer = new Map<string, number>();
  for (const order of orders) {
    if (order.customerId) {
      ordersByCustomer.set(
        String(order.customerId),
        (ordersByCustomer.get(String(order.customerId)) ?? 0) + 1,
      );
    }
  }
  const repeatCustomers = [...ordersByCustomer.values()].filter((c) => c > 1).length;
  const cancelled = orders.filter((o) => o.status === 'cancelled').length;
  const flagged = (
    flaggedOrders(ctx.state) as unknown as DemoRecord[]
  ).filter((order) => recordInTenant(ctx, order, 'orders'));

  const revenueByProduct = new Map<string, number>();
  for (const item of items) {
    revenueByProduct.set(
      String(item.productId),
      (revenueByProduct.get(String(item.productId)) ?? 0) +
        num(item.qty) * num(item.unitPrice),
    );
  }
  const topProducts = [...revenueByProduct.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10);

  const segments = [0, 0, 0, 0];
  for (const customer of customers) {
    const count = ordersByCustomer.get(customer.id) ?? 0;
    if (count === 0) continue;
    else if (count === 1) segments[0] += 1;
    else if (count <= 3) segments[1] += 1;
    else if (count <= 9) segments[2] += 1;
    else segments[3] += 1;
  }

  const buckets = [0, 0, 0, 0, 0, 0];
  for (const order of orders) {
    const total = num(order.totalPrice);
    if (total < 50) buckets[0] += 1;
    else if (total < 100) buckets[1] += 1;
    else if (total < 250) buckets[2] += 1;
    else if (total < 500) buckets[3] += 1;
    else if (total < 1000) buckets[4] += 1;
    else buckets[5] += 1;
  }

  // Static chrome (heading + filters) renders immediately; the
  // skeleton occupies only the widget/data region while data loads.
  return (
    <DashboardPage heading="Shop Dashboard">
      <Section>
        <div className="fi-demo-dashboard-filters">
          <DatePicker
            name="startDate"
            label="Start date"
            suffixIcon="o-calendar-days"
            value={filters.startDate}
            onChange={(v) => setFilters((f) => ({ ...f, startDate: v }))}
          />
          <DatePicker
            name="endDate"
            label="End date"
            suffixIcon="o-calendar-days"
            value={filters.endDate}
            onChange={(v) => setFilters((f) => ({ ...f, endDate: v }))}
          />
          <Select
            name="orderStatuses"
            label="Order status"
            value={filters.orderStatuses}
            onChange={(v) =>
              setFilters((f) => ({ ...f, orderStatuses: (v as string[]) ?? [] }))
            }
            options={ORDER_STATUS.map((o) => ({ value: o.value, label: o.label }))}
            multiple
            searchable
          />
          <Select
            name="productCategory"
            label="Product category"
            value={filters.productCategory}
            onChange={(v) =>
              setFilters((f) => ({ ...f, productCategory: (v as string) ?? null }))
            }
            options={tenantRecords(ctx, 'productCategories')
              .map((c) => ({ value: c.id, label: String(c.name) }))}
            searchable
          />
        </div>
      </Section>

      {loading ? (
        <DashboardLoading />
      ) : (
      <WidgetGrid columns={{ default: 1, lg: 2 }}>
        <ShopStatsOverviewWidget
          customers={customers}
          orders={orders}
          items={items}
          ordersByCustomer={ordersByCustomer}
          repeatCustomers={repeatCustomers}
          cancelled={cancelled}
          revenue={revenue}
        />
        <OrdersYearOverYearWidget orders={orders} ordersAll={data.priorOrders} />
        <CustomerGrowthWidget
          customers={customersInDateRange(
            customers,
            filters.startDate,
            filters.endDate,
          )}
        />
        <FlaggedOrdersWidget ctx={ctx} flagged={flagged} />
        <TopProductsByRevenueWidget ctx={ctx} topProducts={topProducts} />
        <CustomerSegmentsWidget segments={segments} />
        <OrderValueDistributionWidget buckets={buckets} />
        <ProductMarginAnalysisWidget products={products} />
      </WidgetGrid>
      )}
    </DashboardPage>
  );
}
