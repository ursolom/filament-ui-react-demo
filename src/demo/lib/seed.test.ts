import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { buildSeedState, DEMO_COUNTS } from './seed';
import { mergeCreateDefaults } from '../engine/save-record';
import {
  exportColumnLabel,
  exportColumnName,
  parseCsv,
  toXlsxBlob,
} from '../engine/actions';

describe('seed consistency', () => {
  const anchor = new Date('2026-06-15T12:00:00.000Z');
  const state = buildSeedState('demo', 'test', anchor);
  const entities = state.entities as Record<
    string,
    Record<string, Record<string, any>>
  >;

  test('counts match DEMO_COUNTS and dates anchor to now', () => {
    assert.equal(Object.keys(entities.orders).length, DEMO_COUNTS.orders);
    assert.equal(Object.keys(entities.products).length, DEMO_COUNTS.products);
    assert.equal(state.seededAt, anchor.toISOString());
    const newest = Math.max(
      ...Object.values(entities.orders).map((o) => Date.parse(o.createdAt)),
    );
    assert.ok(newest <= anchor.getTime());
    assert.ok(anchor.getTime() - newest < 14 * 86_400_000);
  });

  test('orders belong to live customers, totals and payments reconcile', () => {
    const items = Object.values(entities.orderItems);
    const payments = Object.values(entities.payments);
    for (const order of Object.values(entities.orders)) {
      assert.match(order.number, /^OR-\d{6}$/);
      const customer = entities.customers[order.customerId];
      assert.ok(customer);
      assert.equal(customer.deletedAt ?? null, null);
      const itemTotal = items
        .filter((item) => item.orderId === order.id)
        .reduce((sum, item) => sum + item.qty * item.unitPrice, 0);
      assert.ok(
        Math.abs(itemTotal + order.shippingPrice - order.totalPrice) < 0.02,
      );
      const paid = payments
        .filter((payment) => payment.orderId === order.id)
        .reduce((sum, payment) => sum + payment.amount, 0);
      assert.ok(paid <= order.totalPrice + 0.02);
    }
  });

  test('employee managers exist and are never self', () => {
    for (const employee of Object.values(entities.employees)) {
      if (employee.managerId) {
        assert.notEqual(employee.managerId, employee.id);
        assert.ok(entities.employees[employee.managerId]);
      }
    }
  });

  test('slugs are unique per collection', () => {
    for (const collection of ['products', 'posts', 'projects', 'brands']) {
      const slugs = Object.values(entities[collection]).map((r) => r.slug);
      assert.equal(new Set(slugs).size, slugs.length);
    }
  });
});

describe('create defaults', () => {
  test('blank disabled fields do not overwrite generated defaults', () => {
    assert.deepEqual(
      mergeCreateDefaults(
        { number: null, status: '', note: 'keep' },
        { number: 'OR-123456', status: 'new', note: 'default' },
      ),
      { number: 'OR-123456', status: 'new', note: 'keep' },
    );
  });
});

describe('import/export wiring', () => {
  test('exporter names are snake_case with Filament labels', () => {
    assert.equal(exportColumnName('seoTitle'), 'seo_title');
    assert.equal(exportColumnName('isVisible'), 'is_visible');
    assert.equal(exportColumnLabel('isVisible'), 'Visibility');
    assert.equal(exportColumnLabel('updatedAt'), 'Last modified at');
  });

  test('toXlsxBlob produces a real OOXML package', async () => {
    const blob = toXlsxBlob(
      ['id', 'seoTitle', 'qty', 'isVisible'],
      [
        { id: 'p1', seoTitle: 'Acme & Co', qty: 3, isVisible: true },
        { id: 'p2', seoTitle: '=SUM(A1:A2)', qty: 0, isVisible: false },
      ] as never,
      'Products',
    );
    assert.equal(
      blob.type,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    const bytes = new Uint8Array(await blob.arrayBuffer());
    // ZIP local-header signature + stored sheet part present.
    assert.deepEqual([...bytes.subarray(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
    const text = new TextDecoder().decode(bytes);
    assert.ok(text.includes('xl/worksheets/sheet1.xml'));
    assert.ok(text.includes('name="Products"'));
    // Snake_case headers like the CSV export, typed cells, and
    // formula-looking text stays an inline string.
    assert.ok(text.includes('<t>seo_title</t>'));
    assert.ok(text.includes('<c r="C2"><v>3</v></c>'));
    assert.ok(text.includes('<c r="D2" t="b"><v>1</v></c>'));
    assert.ok(text.includes('t="inlineStr"><is><t>=SUM(A1:A2)</t>'));
    assert.ok(!text.includes('<f>'));
  });

  test('parseCsv handles quotes, CRLF and commas', () => {
    assert.deepEqual(
      parseCsv('name,slug\r\n"Acme, Inc",acme\r\n"Say ""hi""",hi\r\n'),
      [
        { name: 'Acme, Inc', slug: 'acme' },
        { name: 'Say "hi"', slug: 'hi' },
      ],
    );
  });
});
