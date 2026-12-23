/**
 * Deterministic seed data — MOCK_DATA_STRATEGY.md §§1–4, 8.
 *
 * - Seeded RNG (mulberry32, fixed constant): reseeding reproduces identical
 *   ids, names and amounts. Dates are relative to the seed moment
 *   (the `anchor` argument, default now) so dashboards, flagged
 *   orders and "days old" never go stale against a fixed calendar
 *   date; the Go seed.json keeps SEED_ANCHOR and is rebased to now
 *   on load/reset (internal/store).
 * - Demo profile volumes approach the official demo's scale while
 *   keeping the local fallback store usable.
 * - Every enum value appears; workflow states (new orders, pending leave,
 *   submitted expenses) are guaranteed non-zero so nav badges render.
 * - createdAt spreads over the 12 months before the anchor with monthly
 *   weighting; some orders are stuck in `new` >= 3 days and `processing`
 *   >= 7 days so FlaggedOrders is non-empty (thresholds VERIFIED).
 * - Fields are only those documented in DEMO_DATA_MODELS.md / MOCK §2.
 *
 * Demo-owned: this builder is injected into the generic store
 * (`createStore({ buildSeed: buildSeedState })`, see DemoRoot); the
 * state layer itself carries no demo data and defaults to an empty
 * envelope. See docs/ARCHITECTURE.md.
 */

import type {
  Address,
  AppState,
  Author,
  Brand,
  Comment,
  Customer,
  DatabaseNotification,
  Department,
  Employee,
  Entities,
  Expense,
  ExpenseLine,
  LeaveRequest,
  Order,
  OrderAddress,
  OrderItem,
  Payment,
  Post,
  PostCategory,
  Product,
  ProductCategory,
  Project,
  SeedProfile,
  Task,
  Team,
  Timesheet,
  User,
} from 'filament-ui-react/state';
import {
  COUNTRY_CODE,
  EMPLOYMENT_TYPE,
  EXPENSE_CATEGORY,
  EXPENSE_STATUS,
  LEAVE_STATUS,
  LEAVE_TYPE,
  ORDER_STATUS,
  PAYMENT_METHOD,
  PROJECT_STATUS,
  TASK_PRIORITY,
  TASK_STATUS,
} from 'filament-ui-react/state';
import { CURRENT_SCHEMA_VERSION } from 'filament-ui-react/state';

/** Fixed seed constant — changing it changes every seeded value. */
export const SEED_RNG_SEED = 0x5eed_f11a;
/** Anchor baked into seed.json; rebased to now when served. */
export const SEED_ANCHOR = '2026-01-15T12:00:00.000Z';
export const ADMIN_EMAIL = 'admin@filamentphp.com';

const DAY_MS = 86_400_000;

/* ------------------------------------------------------------------ */
/* Seeded RNG                                                          */
/* ------------------------------------------------------------------ */

export interface Rng {
  next(): number;
  int(min: number, max: number): number;
  pick<T>(items: readonly T[]): T;
  chance(p: number): boolean;
  shuffle<T>(items: T[]): T[];
}

export function createRng(seed: number = SEED_RNG_SEED): Rng {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    pick: (items) => items[Math.floor(next() * items.length)],
    chance: (p) => next() < p,
    shuffle: (items) => {
      const out = [...items];
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
  };
}

/* ------------------------------------------------------------------ */
/* Fixture vocabularies (generated fixtures, no real personal data)    */
/* ------------------------------------------------------------------ */

const FIRST_NAMES = [
  'Amelia', 'Liam', 'Sofia', 'Noah', 'Mia', 'Lucas', 'Ella', 'Ethan', 'Ava', 'Mason',
  'Isabella', 'Logan', 'Harper', 'James', 'Evelyn', 'Benjamin', 'Abigail', 'Henry',
  'Ella', 'Jack', 'Grace', 'Leo', 'Chloe', 'Owen', 'Lily', 'Caleb', 'Zoe', 'Adam',
  'Nora', 'Ryan', 'Hazel', 'Luke', 'Violet', 'Aaron', 'Aurora', 'Isaac', 'Luna',
  'Gabriel', 'Stella', 'Nathan',
];
const LAST_NAMES = [
  'Smith', 'Johnson', 'Brown', 'Taylor', 'Miller', 'Davies', 'Garcia', 'Wilson',
  'Moore', 'Anderson', 'Thomas', 'Jackson', 'White', 'Harris', 'Martin', 'Clark',
  'Lewis', 'Walker', 'Hall', 'Allen', 'Young', 'King', 'Wright', 'Scott', 'Torres',
  'Nguyen', 'Hill', 'Adams', 'Baker', 'Nelson', 'Carter', 'Mitchell', 'Perez',
  'Roberts', 'Turner', 'Phillips', 'Campbell', 'Parker', 'Evans', 'Edwards',
];
const CITIES: Array<[string, string, string]> = [
  // city, state, zip prefix
  ['Springfield', 'IL', '627'], ['Riverside', 'CA', '925'], ['Austin', 'TX', '733'],
  ['Denver', 'CO', '802'], ['Portland', 'OR', '972'], ['Chicago', 'IL', '606'],
  ['Seattle', 'WA', '981'], ['Boston', 'MA', '021'], ['Miami', 'FL', '331'],
  ['Phoenix', 'AZ', '850'],
];
const STREETS = [
  'Maple Street', 'Oak Avenue', 'Cedar Lane', 'Pine Road', 'Elm Drive',
  'Washington Street', 'Lincoln Avenue', 'Park Boulevard', 'Hillcrest Road',
  'Sunset Drive',
];
const BRAND_WORDS = [
  'Northwind', 'Acme', 'Vertex', 'Lumen', 'Atlas', 'Nova', 'Quantum', 'Harbor',
  'Summit', 'Pioneer', 'Echo', 'Orbit',
];
const PRODUCT_WORDS = [
  'Wireless Headphones', 'Ergonomic Chair', 'Mechanical Keyboard', 'Standing Desk',
  'USB-C Hub', 'Noise-Cancelling Earbuds', 'Smart Watch', 'Laptop Stand',
  'Webcam Pro', 'Desk Lamp', 'Bluetooth Speaker', 'Monitor Arm', 'Cable Organizer',
  'Portable Charger', 'Tablet Sleeve', 'Mouse Pad XL', 'Docking Station',
  'Air Purifier', 'Coffee Mug Warmer', 'Notebook Set', 'Backpack', 'Water Bottle',
  'Desk Plant', 'Wall Clock', 'Floor Lamp', 'Bookshelf', 'Side Table',
  'Throw Blanket', 'Cushion Set', 'Picture Frame', 'Storage Box', 'Plant Pot',
  'Candle Set', 'Kitchen Scale', 'Knife Set', 'Cutting Board',
];
const CATEGORY_PARENTS = ['Electronics', 'Furniture', 'Home', 'Office'];
const CATEGORY_CHILDREN: Record<string, string[]> = {
  Electronics: ['Audio', 'Accessories'],
  Furniture: ['Chairs', 'Desks'],
  Home: ['Decor', 'Kitchen'],
  Office: ['Supplies', 'Storage'],
};
const POST_TITLES = [
  'Getting Started with Filament', 'Building Admin Panels Faster',
  'Tables That Scale', 'Forms Without the Pain', 'Widgets and Dashboards',
  'Relation Managers Explained', 'Actions Deep Dive', 'Theming Your Panel',
  'Global Search Tips', 'Notifications Done Right', 'Import and Export Workflows',
  'Custom Pages in Practice', 'Multi-Tenancy Patterns', 'Testing Filament Apps',
  'Performance Tuning Guide', 'Accessibility Checklist', 'Dark Mode Done Well',
  'File Uploads Safely', 'Query Builder Filters', 'Bulk Actions Patterns',
  'Wizard Forms Step by Step', 'Infolists for Read-Only Views',
  'Clusters and Navigation', 'Deploying to Production',
];
const TAGS = ['laravel', 'filament', 'php', 'livewire', 'tailwind', 'admin', 'tutorial', 'release'];
const DEPARTMENTS: Array<[string, string[]]> = [
  ['Engineering', ['Frontend', 'Backend']],
  ['Operations', ['Support']],
  ['People', []],
];
const JOB_TITLES = [
  'Software Engineer', 'Product Designer', 'Project Manager', 'QA Engineer',
  'DevOps Engineer', 'Support Specialist', 'HR Coordinator', 'Data Analyst',
  'Engineering Manager', 'Content Writer',
];
const SKILLS = ['PHP', 'Laravel', 'React', 'TypeScript', 'SQL', 'Figma', 'Testing', 'CI/CD', 'Docker', 'Writing'];
const PROJECT_NAMES = [
  'Website Redesign', 'Mobile App Launch', 'Data Migration', 'Customer Portal',
  'Billing Revamp', 'Design System', 'API Platform', 'Onboarding Flow',
  'Reporting Suite', 'Search Upgrade', 'Security Audit', 'Docs Overhaul',
];
const TASK_TITLES = [
  'Draft specification', 'Review pull requests', 'Write unit tests',
  'Update documentation', 'Fix reported bug', 'Design mockups',
  'Prepare release notes', 'Audit dependencies', 'Refactor module',
  'User interview synthesis', 'Performance profiling', 'Accessibility review',
];
const COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4', '#ec4899', '#84cc16'];

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function slugify(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** ISO timestamp `daysAgo` before the anchor, at a deterministic time. */
let anchorMs = Date.parse(SEED_ANCHOR);

function daysBeforeAnchor(rng: Rng, daysAgo: number): string {
  const base = anchorMs - daysAgo * DAY_MS;
  const jitter = rng.int(0, 8 * 3600) * 1000;
  return new Date(base - jitter).toISOString();
}

function dateOnly(iso: string): string {
  return iso.slice(0, 10);
}

/**
 * Weighted spread over the last 12 months (MOCK §4): recent months heavier,
 * mirroring the demo's monthly weighting (VERIFIED pattern).
 */
function spreadDaysAgo(rng: Rng): number {
  const monthWeights = [2, 2, 3, 3, 4, 4, 5, 5, 6, 7, 8, 10]; // oldest -> newest
  const total = monthWeights.reduce((a, b) => a + b, 0);
  let roll = rng.next() * total;
  let monthIndex = 0;
  while (roll > monthWeights[monthIndex]) {
    roll -= monthWeights[monthIndex];
    monthIndex++;
  }
  const monthsAgo = 11 - monthIndex;
  return monthsAgo * 30 + rng.int(0, 29);
}

function toMap<T extends { id: string }>(rows: T[]): Record<string, T> {
  const map: Record<string, T> = {};
  for (const row of rows) map[row.id] = row;
  return map;
}

/** Cycle through enum values first (diversity guarantee), then random. */
function statusPicker<V extends string>(rng: Rng, values: readonly V[], weights?: number[]) {
  let index = 0;
  return (): V => {
    if (index < values.length) return values[index++];
    index++;
    if (!weights) return rng.pick(values);
    const total = weights.reduce((a, b) => a + b, 0);
    let roll = rng.next() * total;
    for (let i = 0; i < values.length; i++) {
      roll -= weights[i];
      if (roll <= 0) return values[i];
    }
    return values[values.length - 1];
  };
}

export interface SeedCounts {
  users: number;
  teams: number;
  brands: number;
  productCategories: number;
  products: number;
  customers: number;
  orders: number;
  postCategories: number;
  authors: number;
  posts: number;
  departments: number;
  employees: number;
  leaveRequests: number;
  projects: number;
  tasks: number;
  timesheets: number;
  expenses: number;
  databaseNotifications: number;
}

/** MOCK_DATA_STRATEGY.md §4 React seed recommendations. */
export const DEMO_COUNTS: SeedCounts = {
  users: 1,
  teams: 2, // MOCK §3: seed 1-2 teams
  brands: 12,
  productCategories: 12, // 4 parents x 2 children + parents = 12
  products: 72,
  customers: 240,
  orders: 320,
  postCategories: 8,
  authors: 12,
  posts: 48,
  departments: 6, // incl. children
  employees: 80,
  leaveRequests: 120,
  projects: 24,
  tasks: 180,
  timesheets: 720,
  expenses: 96,
  databaseNotifications: 12,
};

/** MOCK §8: 2-3 rows per entity for fast tests / empty-state checks. */
export const MINIMAL_COUNTS: SeedCounts = {
  users: 1,
  teams: 1,
  brands: 3,
  productCategories: 3,
  products: 3,
  customers: 3,
  orders: 3,
  postCategories: 2,
  authors: 2,
  posts: 3,
  departments: 2,
  employees: 3,
  leaveRequests: 3,
  projects: 2,
  tasks: 3,
  timesheets: 3,
  expenses: 3,
  databaseNotifications: 3,
};

/* ------------------------------------------------------------------ */
/* Seed builder                                                        */
/* ------------------------------------------------------------------ */

export function buildSeedState(
  profile: SeedProfile = 'demo',
  appVersion = '0.0.0',
  anchor: Date = new Date(),
): AppState {
  anchorMs = anchor.getTime();
  const rng = createRng();
  const counts = profile === 'demo' ? DEMO_COUNTS : MINIMAL_COUNTS;
  const counters = new Map<string, number>();
  const nextId = (prefix: string) => {
    const n = (counters.get(prefix) ?? 0) + 1;
    counters.set(prefix, n);
    return `${prefix}_${n}`;
  };
  const stamps = (daysAgo: number) => {
    const createdAt = daysBeforeAnchor(rng, daysAgo);
    return { createdAt, updatedAt: createdAt };
  };
  const personName = () => `${rng.pick(FIRST_NAMES)} ${rng.pick(LAST_NAMES)}`;
  const emailFor = (name: string, i: number) =>
    `${slugify(name).replace(/-/g, '.')}${i}@example.com`;
  const phone = () => `+1-555-${String(rng.int(100, 999))}-${String(rng.int(1000, 9999))}`;

  /* --- Identity ---------------------------------------------------- */
  const teams: Team[] = Array.from({ length: counts.teams }, (_, i) => ({
    id: nextId('team'),
    name: i === 0 ? 'Acme Inc' : `Team ${i + 1}`,
    ...stamps(360),
  }));

  const users: User[] = [
    {
      id: nextId('user'),
      name: 'Demo User',
      email: ADMIN_EMAIL,
      emailVerifiedAt: daysBeforeAnchor(rng, 360),
      password: null, // simulation only — never a real credential (MOCK §3)
      rememberToken: null,
      // Only the first team is the demo user's (server seed
      // parity: user_1 -> team_1); the second seeded team is
      // another tenant, not a switcher option.
      teamIds: teams.slice(0, 1).map((t) => t.id),
      ...stamps(360),
    },
  ];

  /* --- Addresses (1-2 per brand/customer, MOCK §4) ------------------ */
  const addresses: Address[] = [];
  const makeAddress = (): Address => {
    const [city, state, zipPrefix] = rng.pick(CITIES);
    const address: Address = {
      id: nextId('address'),
      country: rng.pick(COUNTRY_CODE).value,
      street: `${rng.int(10, 999)} ${rng.pick(STREETS)}`,
      city,
      state,
      zip: `${zipPrefix}${String(rng.int(10, 99))}`,
      ...stamps(spreadDaysAgo(rng)),
    };
    addresses.push(address);
    return address;
  };
  const addressIdsFor = () =>
    Array.from({ length: rng.int(1, 2) }, () => makeAddress().id);

  /* --- Shop --------------------------------------------------------- */
  const brands: Brand[] = Array.from({ length: counts.brands }, (_, i) => {
    const name = BRAND_WORDS[i % BRAND_WORDS.length];
    return {
      id: nextId('brand'),
      name,
      slug: slugify(name),
      website: `https://${slugify(name)}.example.com`,
      description: `${name} products and accessories.`,
      position: i + 1,
      isVisible: rng.chance(0.9),
      seoTitle: null,
      seoDescription: null,
      sort: i + 1,
      addressIds: addressIdsFor(),
      ...stamps(spreadDaysAgo(rng)),
    };
  });

  const productCategories: ProductCategory[] = [];
  if (profile === 'demo') {
    for (const parentName of CATEGORY_PARENTS) {
      const parent: ProductCategory = {
        id: nextId('product_category'),
        parentId: null,
        name: parentName,
        slug: slugify(parentName),
        description: `${parentName} category.`,
        position: productCategories.length + 1,
        isVisible: true,
        seoTitle: null,
        seoDescription: null,
        ...stamps(spreadDaysAgo(rng)),
      };
      productCategories.push(parent);
      for (const childName of CATEGORY_CHILDREN[parentName]) {
        productCategories.push({
          id: nextId('product_category'),
          parentId: parent.id,
          name: childName,
          slug: slugify(childName),
          description: `${childName} in ${parentName}.`,
          position: productCategories.length + 1,
          isVisible: true,
          seoTitle: null,
          seoDescription: null,
          ...stamps(spreadDaysAgo(rng)),
        });
      }
    }
  } else {
    const parent: ProductCategory = {
      id: nextId('product_category'),
      parentId: null,
      name: 'Electronics',
      slug: 'electronics',
      description: null,
      position: 1,
      isVisible: true,
      seoTitle: null,
      seoDescription: null,
      ...stamps(300),
    };
    productCategories.push(parent);
    for (const name of ['Audio', 'Accessories']) {
      productCategories.push({
        id: nextId('product_category'),
        parentId: parent.id,
        name,
        slug: slugify(name),
        description: null,
        position: productCategories.length + 1,
        isVisible: true,
        seoTitle: null,
        seoDescription: null,
        ...stamps(300),
      });
    }
  }

  const products: Product[] = Array.from({ length: counts.products }, (_, i) => {
    const id = nextId('product');
    const cycle = Math.floor(i / PRODUCT_WORDS.length);
    const name =
      PRODUCT_WORDS[i % PRODUCT_WORDS.length] +
      (cycle ? ` ${['Pro', 'Plus', 'Max', 'Lite'][cycle - 1] ?? cycle}` : '');
    // Margin 20-70%, stock inversely correlated (DEMO_DATA_MODELS.md §4).
    const margin = rng.int(20, 70) / 100;
    const price = round2(rng.int(15, 900) + rng.int(0, 99) / 100);
    const cost = round2(price * (1 - margin));
    const qty = Math.max(0, Math.round((1 - margin) * rng.int(20, 160)));
    const securityStock = rng.int(5, 25);
    return {
      id,
      brandId: rng.pick(brands).id,
      name,
      slug: slugify(name),
      sku: `SKU-${String(1000 + i)}`,
      barcode: String(1000000000000 + i * 37),
      description: `${name} — seeded demo product.`,
      qty,
      securityStock,
      featured: rng.chance(0.2),
      isVisible: rng.chance(0.92),
      // Compare-at price is required in the form: seeding null made
      // most product edit forms impossible to save.
      oldPrice: round2(price * 1.25),
      price,
      cost,
      type: rng.chance(0.85) ? 'deliverable' : 'downloadable',
      backorder: rng.chance(0.15),
      requiresShipping: rng.chance(0.85),
      publishedAt: dateOnly(daysBeforeAnchor(rng, spreadDaysAgo(rng))),
      seoTitle: null,
      seoDescription: null,
      weightValue: round2(rng.int(1, 50) / 10),
      weightUnit: 'kg', // TODO-VERIFY: unit vocabulary UNVERIFIED.
      heightValue: null,
      heightUnit: null,
      widthValue: null,
      widthUnit: null,
      depthValue: null,
      depthUnit: null,
      volumeValue: null,
      volumeUnit: null,
      categoryIds: rng.shuffle(productCategories.map((c) => c.id)).slice(0, rng.int(1, 2)),
      // Deterministic real thumbnail (seeded by record id).
      images: [`https://picsum.photos/seed/${id}/80/80`],
      ...stamps(spreadDaysAgo(rng)),
    };
  });
  // Guarantee a visible low-stock badge (qty < securityStock).
  const lowStockTarget = profile === 'demo' ? 4 : 1;
  let lowStock = products.filter((p) => p.qty < p.securityStock).length;
  for (const product of products) {
    if (lowStock >= lowStockTarget) break;
    if (product.qty >= product.securityStock) {
      product.qty = Math.max(0, product.securityStock - rng.int(1, 3));
      lowStock++;
    }
  }

  const customers: Customer[] = Array.from({ length: counts.customers }, (_, i) => {
    const name = personName();
    return {
      id: nextId('customer'),
      name,
      email: emailFor(name, i + 1),
      photo: null,
      phone: phone(),
      birthday: dateOnly(daysBeforeAnchor(rng, rng.int(365 * 20, 365 * 60))),
      addressIds: addressIdsFor(),
      deletedAt: null,
      ...stamps(spreadDaysAgo(rng)),
    };
  });
  // A few trashed rows so the TrashedFilter has data (MOCK §4).
  if (profile === 'demo') {
    for (const customer of customers.slice(-3)) {
      customer.deletedAt = daysBeforeAnchor(rng, rng.int(1, 30));
    }
  }

  const orders: Order[] = [];
  const orderItems: OrderItem[] = [];
  const orderAddresses: OrderAddress[] = [];
  const payments: Payment[] = [];
  const pickOrderStatus = statusPicker(
    rng,
    ORDER_STATUS.map((o) => o.value),
    [3, 3, 2, 6, 1],
  );
  const activeCustomers = customers.filter((c) => !c.deletedAt);
  for (let i = 0; i < counts.orders; i++) {
    const status = pickOrderStatus();
    // FlaggedOrders: new >= 3 days old, processing >= 7 days old (VERIFIED).
    // Spread over 24 months (recent-heavy) so the YoY widget's prior
    // series has data instead of a flat zero line.
    let daysAgo =
      rng.chance(0.72) ? spreadDaysAgo(rng) : 365 + spreadDaysAgo(rng);
    if (status === 'new' && i % 3 === 0) daysAgo = rng.int(4, 20);
    if (status === 'processing' && i % 3 === 1) daysAgo = rng.int(8, 30);
    const created = stamps(daysAgo);
    // Orders belong to live customers only: a trashed customer on
    // a live order made the customer column/search disagree with
    // the customers list.
    const customer = rng.pick(activeCustomers);
    const order: Order = {
      id: nextId('order'),
      customerId: customer.id,
      // Same format the create form generates: OR- + 6 digits.
      number: `OR-${String(100000 + i)}`,
      totalPrice: 0, // filled from items + shipping below
      status,
      shippingPrice: round2(rng.int(0, 2500) / 100),
      shippingMethod: rng.pick(['standard', 'express', 'overnight']),
      // TODO-VERIFY: shipping_method vocabulary UNVERIFIED in state specs.
      notes: rng.chance(0.25) ? 'Leave at the front desk.' : null,
      deletedAt: null,
      ...created,
    };
    const itemCount = rng.int(1, 4);
    let itemsTotal = 0;
    const usedProducts = new Set<string>();
    for (let j = 0; j < itemCount; j++) {
      // distinct() in the form: one row per product per order.
      let product = rng.pick(products);
      while (usedProducts.has(product.id)) product = rng.pick(products);
      usedProducts.add(product.id);
      const qty = rng.int(1, 3);
      orderItems.push({
        id: nextId('order_item'),
        orderId: order.id,
        productId: product.id,
        qty,
        unitPrice: product.price,
        sort: j + 1,
        ...created,
      });
      itemsTotal += qty * product.price;
    }
    order.totalPrice = round2(itemsTotal + order.shippingPrice);
    orders.push(order);

    // Ship to the customer's own address, not a random city that
    // contradicts the customer record.
    const customerAddress = addresses.find(
      (a) => a.id === customer.addressIds[0],
    );
    orderAddresses.push({
      id: nextId('order_address'),
      addressableType: 'Order',
      addressableId: order.id,
      country: customerAddress?.country ?? 'us',
      street: customerAddress?.street ?? '',
      city: customerAddress?.city ?? '',
      state: customerAddress?.state ?? '',
      zip: customerAddress?.zip ?? '',
      ...created,
    });

    // Payments split the order total (never 150% of it) in the
    // order's currency.
    const paymentCount =
      status === 'cancelled' || status === 'new' ? 0 : rng.int(1, 2);
    let paidSoFar = 0;
    for (let j = 0; j < paymentCount; j++) {
      const amount =
        j === paymentCount - 1
          ? round2(order.totalPrice - paidSoFar)
          : round2(order.totalPrice / paymentCount);
      paidSoFar = round2(paidSoFar + amount);
      payments.push({
        id: nextId('payment'),
        orderId: order.id,
        reference: `PAY-${String(50000 + payments.length)}`,
        provider: rng.chance(0.6) ? 'stripe' : 'paypal',
        method: rng.pick(PAYMENT_METHOD).value,
        amount,
        currency: 'usd',
        ...created,
      });
    }
  }
  if (profile === 'demo' && orders.length > 2) {
    orders[orders.length - 1].deletedAt = daysBeforeAnchor(rng, 5);
    orders[orders.length - 2].deletedAt = daysBeforeAnchor(rng, 12);
  }

  /* --- Blog --------------------------------------------------------- */
  const authors: Author[] = Array.from({ length: counts.authors }, (_, i) => {
    const name = personName();
    return {
      id: nextId('author'),
      name,
      email: emailFor(name, 100 + i),
      photo: null,
      bio: `${name} writes about building admin panels.`,
      githubHandle: slugify(name),
      twitterHandle: slugify(name).replace(/-/g, '_'),
      ...stamps(spreadDaysAgo(rng)),
    };
  });

  const blogCategoryNames = [
    'Announcements', 'Tutorials', 'Releases', 'Community',
    'Engineering', 'Design', 'Guides', 'News',
  ];
  const postCategories: PostCategory[] = Array.from(
    { length: counts.postCategories },
    (_, i) => ({
      id: nextId('post_category'),
      name: blogCategoryNames[i % blogCategoryNames.length],
      slug: slugify(blogCategoryNames[i % blogCategoryNames.length]),
      description: null,
      isVisible: true,
      seoTitle: null,
      seoDescription: null,
      ...stamps(spreadDaysAgo(rng)),
    }),
  );

  const posts: Post[] = Array.from({ length: counts.posts }, (_, i) => {
    const id = nextId('post');
    const postCycle = Math.floor(i / POST_TITLES.length);
    const title =
      POST_TITLES[i % POST_TITLES.length] +
      (postCycle ? `, Part ${postCycle + 1}` : '');
    // Mix of published (past) and draft (future/null) — derived status.
    const publishedAt =
      i % 6 === 5
        ? dateOnly(daysBeforeAnchor(rng, -rng.int(3, 30))) // future = draft
        : dateOnly(daysBeforeAnchor(rng, spreadDaysAgo(rng)));
    return {
      id,
      authorId: authors[i % authors.length].id,
      postCategoryId: rng.pick(postCategories).id,
      title,
      slug: slugify(title),
      content: `${title}. Seeded demo post content.`,
      publishedAt,
      seoTitle: null,
      seoDescription: null,
      tags: rng.shuffle([...TAGS]).slice(0, rng.int(1, 3)),
      image: `https://picsum.photos/seed/${id}/80/80`,
      ...stamps(spreadDaysAgo(rng)),
    };
  });

  /* --- Comments (3-6 per product and per post, MOCK §4) ------------- */
  const comments: Comment[] = [];
  const commentRange: [number, number] = profile === 'demo' ? [3, 6] : [1, 2];
  const addComments = (type: 'Product' | 'Post', id: string) => {
    const n = rng.int(commentRange[0], commentRange[1]);
    for (let j = 0; j < n; j++) {
      comments.push({
        id: nextId('comment'),
        customerId: rng.pick(activeCustomers).id,
        commentableType: type,
        commentableId: id,
        title: rng.pick(['Great quality', 'As expected', 'Would buy again', 'Helpful', 'Recommended']),
        content: 'Seeded demo comment.',
        isVisible: rng.chance(0.85),
        ...stamps(spreadDaysAgo(rng)),
      });
    }
  };
  for (const product of products) addComments('Product', product.id);
  for (const post of posts) addComments('Post', post.id);

  /* --- HR ------------------------------------------------------------ */
  const departments: Department[] = [];
  if (profile === 'demo') {
    for (const [name, children] of DEPARTMENTS) {
      const parent: Department = {
        id: nextId('department'),
        parentId: null,
        name,
        slug: slugify(name),
        description: `${name} department.`,
        budget: rng.int(100, 900) * 1000,
        headcountLimit: rng.int(10, 60),
        color: rng.pick(COLORS),
        isActive: true,
        ...stamps(spreadDaysAgo(rng)),
      };
      departments.push(parent);
      for (const childName of children) {
        departments.push({
          id: nextId('department'),
          parentId: parent.id,
          name: childName,
          slug: slugify(childName),
          description: `${childName} team in ${name}.`,
          budget: rng.int(50, 400) * 1000,
          headcountLimit: rng.int(5, 30),
          color: rng.pick(COLORS),
          isActive: true,
          ...stamps(spreadDaysAgo(rng)),
        });
      }
    }
  } else {
    departments.push(
      {
        id: nextId('department'), parentId: null, name: 'Engineering',
        slug: 'engineering', description: null, budget: 500000,
        headcountLimit: 40, color: COLORS[0], isActive: true, ...stamps(300),
      },
      {
        id: nextId('department'), parentId: 'department_1', name: 'Frontend',
        slug: 'frontend', description: null, budget: 200000,
        headcountLimit: 15, color: COLORS[1], isActive: true, ...stamps(300),
      },
    );
  }

  // Employment-type weights 60/15/20/5 (DEMO_DATA_MODELS.md §4).
  const pickEmployment = statusPicker(
    rng,
    EMPLOYMENT_TYPE.map((o) => o.value),
    [60, 15, 20, 5],
  );
  const employees: Employee[] = Array.from({ length: counts.employees }, (_, i) => {
    const name = personName();
    const salary = rng.int(35, 160) * 1000;
    return {
      id: nextId('employee'),
      departmentId: rng.pick(departments).id,
      name,
      email: emailFor(name, 200 + i),
      phone: phone(),
      dateOfBirth: dateOnly(daysBeforeAnchor(rng, rng.int(365 * 22, 365 * 55))),
      hireDate: dateOnly(daysBeforeAnchor(rng, rng.int(30, 365 * 8))),
      jobTitle: rng.pick(JOB_TITLES),
      employmentType: pickEmployment(),
      salary,
      hourlyRate: round2(salary / 2080),
      teamColor: rng.pick(COLORS),
      skills: rng.shuffle([...SKILLS]).slice(0, rng.int(2, 5)),
      metadata: {},
      isActive: rng.chance(0.92),
      deletedAt: null,
      ...stamps(spreadDaysAgo(rng)),
    };
  });
  if (profile === 'demo' && employees.length > 1) {
    employees[employees.length - 1].deletedAt = daysBeforeAnchor(rng, 9);
  }
  const activeEmployees = employees.filter((e) => !e.deletedAt);
  // Manager: the longest-serving active employee in the same
  // department (never self). Carried as a demo-owned extra field
  // until the package Employee type grows managerId.
  for (const employee of employees) {
    const peers = activeEmployees
      .filter(
        (e) => e.departmentId === employee.departmentId && e.id !== employee.id,
      )
      .sort((a, b) => String(a.hireDate).localeCompare(String(b.hireDate)));
    (employee as unknown as Record<string, unknown>).managerId =
      peers[0]?.id ?? null;
  }
  // Department limits/budgets agree with the people actually in
  // them (parent limits roll up their children), so Open Capacity
  // and the over-limit row highlight mean something.
  for (const department of departments) {
    const childIds = departments
      .filter((d) => d.parentId === department.id)
      .map((d) => d.id);
    const memberIds = new Set([department.id, ...childIds]);
    const members = activeEmployees.filter((e) =>
      memberIds.has(String(e.departmentId)),
    );
    department.headcountLimit = members.length + rng.int(1, 6);
    department.budget = Math.max(
      50000,
      Math.round(
        (members.reduce((sum, e) => sum + e.salary, 0) * 1.25) / 1000,
      ) * 1000,
    );
  }

  const pickLeaveType = statusPicker(rng, LEAVE_TYPE.map((o) => o.value));
  const pickLeaveStatus = statusPicker(
    rng,
    LEAVE_STATUS.map((o) => o.value),
    [4, 4, 1, 3, 1],
  );
  const leaveRequests: LeaveRequest[] = Array.from(
    { length: counts.leaveRequests },
    () => {
      const employee = rng.pick(activeEmployees);
      const approver = rng.pick(activeEmployees);
      const status = pickLeaveStatus();
      const startDaysAgo = rng.int(-30, 180);
      const days = rng.int(1, 10);
      const start = daysBeforeAnchor(rng, startDaysAgo);
      const end = new Date(Date.parse(start) + (days - 1) * DAY_MS).toISOString();
      const reviewed = status !== 'pending';
      return {
        id: nextId('leave_request'),
        employeeId: employee.id,
        approverId:
          ((employee as unknown as Record<string, unknown>)
            .managerId as string | null) ??
          (approver.id === employee.id ? null : approver.id),
        type: pickLeaveType(),
        status,
        startDate: dateOnly(start),
        endDate: dateOnly(end),
        startTime: null,
        endTime: null,
        daysRequested: days,
        reason: rng.chance(0.7) ? 'Seeded leave request.' : null,
        reviewerNotes: reviewed && rng.chance(0.5) ? 'Reviewed.' : null,
        reviewedAt: reviewed ? daysBeforeAnchor(rng, Math.max(0, startDaysAgo + 2)) : null,
        ...stamps(Math.max(0, startDaysAgo + rng.int(3, 21))),
      };
    },
  );

  /* --- Projects / tasks / timesheets -------------------------------- */
  const pickProjectStatus = statusPicker(
    rng,
    PROJECT_STATUS.map((o) => o.value),
    [2, 5, 1, 3, 1],
  );
  const pickPriority = statusPicker(
    rng,
    TASK_PRIORITY.map((o) => o.value),
    [3, 5, 3, 1],
  );
  const projects: Project[] = Array.from({ length: counts.projects }, (_, i) => {
    const projectCycle = Math.floor(i / PROJECT_NAMES.length);
    const name =
      PROJECT_NAMES[i % PROJECT_NAMES.length] +
      (projectCycle ? ` ${projectCycle + 1}.0` : '');
    const estimated = rng.int(80, 800);
    const budget = rng.int(20, 400) * 1000;
    const startDaysAgo = rng.int(30, 300);
    return {
      id: nextId('project'),
      departmentId: rng.pick(departments).id,
      name,
      slug: slugify(name),
      description: `${name} — seeded demo project.`,
      color: rng.pick(COLORS),
      status: pickProjectStatus(),
      priority: pickPriority(),
      budget,
      spent: round2(budget * rng.next() * 0.9),
      estimatedHours: estimated,
      actualHours: round2(estimated * rng.next()),
      startDate: dateOnly(daysBeforeAnchor(rng, startDaysAgo)),
      endDate: dateOnly(daysBeforeAnchor(rng, startDaysAgo - rng.int(60, 240))),
      plan: [],
      deletedAt: null,
      ...stamps(startDaysAgo),
    };
  });
  if (profile === 'demo' && projects.length > 1) {
    projects[projects.length - 1].deletedAt = daysBeforeAnchor(rng, 14);
  }
  const activeProjects = projects.filter((p) => !p.deletedAt);

  const pickTaskStatus = statusPicker(
    rng,
    TASK_STATUS.map((o) => o.value),
    [2, 3, 3, 2, 4, 1],
  );
  const tasks: Task[] = Array.from({ length: counts.tasks }, (_, i) => {
    const status = pickTaskStatus();
    const estimated = rng.int(2, 40);
    return {
      id: nextId('task'),
      projectId: rng.pick(activeProjects).id,
      assignedTo: rng.chance(0.85) ? rng.pick(activeEmployees).id : null,
      title: `${rng.pick(TASK_TITLES)} #${i + 1}`,
      description: rng.chance(0.6) ? 'Seeded demo task.' : null,
      status,
      priority: pickPriority(),
      estimatedHours: estimated,
      actualHours: status === 'completed' ? round2(estimated * (0.7 + rng.next() * 0.6)) : 0,
      dueDate: dateOnly(daysBeforeAnchor(rng, rng.int(-45, 60))),
      completedAt: status === 'completed' ? daysBeforeAnchor(rng, rng.int(0, 60)) : null,
      labels: rng.shuffle(['bug', 'feature', 'docs', 'urgent', 'backend', 'frontend']).slice(0, rng.int(0, 2)),
      sort: i + 1,
      ...stamps(spreadDaysAgo(rng)),
    };
  });

  const timesheets: Timesheet[] = Array.from({ length: counts.timesheets }, () => {
    const employee = rng.pick(activeEmployees);
    const task = rng.chance(0.7) ? rng.pick(tasks) : null;
    const hours = rng.int(1, 8);
    const minutes = rng.pick([0, 15, 30, 45]);
    const rate = employee.hourlyRate;
    return {
      id: nextId('timesheet'),
      employeeId: employee.id,
      taskId: task?.id ?? null,
      projectId: task?.projectId ?? rng.pick(activeProjects).id,
      date: dateOnly(
        daysBeforeAnchor(
          rng,
          Math.min(
            rng.int(0, 364),
            Math.max(
              0,
              Math.floor(
                (anchorMs - Date.parse(String(employee.hireDate))) / DAY_MS,
              ),
            ),
          ),
        ),
      ),
      hours,
      minutes,
      description: rng.chance(0.6) ? 'Seeded timesheet entry.' : null,
      isBillable: rng.chance(0.75),
      hourlyRate: rate,
      totalCost: round2((hours + minutes / 60) * rate),
      ...stamps(spreadDaysAgo(rng)),
    };
  });

  /* --- Expenses ------------------------------------------------------ */
  const pickExpenseStatus = statusPicker(
    rng,
    EXPENSE_STATUS.map((o) => o.value),
    [2, 4, 3, 1, 2],
  );
  const pickExpenseCategory = statusPicker(rng, EXPENSE_CATEGORY.map((o) => o.value));
  const expenses: Expense[] = [];
  const expenseLines: ExpenseLine[] = [];
  for (let i = 0; i < counts.expenses; i++) {
    const status = pickExpenseStatus();
    const created = stamps(spreadDaysAgo(rng));
    const expenseEmployee = rng.pick(activeEmployees);
    const expense: Expense = {
      id: nextId('expense'),
      employeeId: expenseEmployee.id,
      projectId: rng.chance(0.7) ? rng.pick(activeProjects).id : null,
      expenseNumber: `EXP-${String(20000 + i)}`,
      status,
      category: pickExpenseCategory(),
      description: 'Seeded demo expense.',
      totalAmount: 0, // filled from lines below
      currency: 'usd',
      submittedAt: status === 'draft' ? null : created.createdAt,
      approvedAt:
        status === 'approved' || status === 'reimbursed' ? created.createdAt : null,
      approvedBy:
        status === 'approved' || status === 'reimbursed'
          ? (((expenseEmployee as unknown as Record<string, unknown>)
              .managerId as string | null) ??
            activeEmployees.find((e) => e.id !== expenseEmployee.id)?.id ??
            null)
          : null,
      receiptPath: null,
      notes: null,
      ...created,
    };
    const lineCount = rng.int(1, 4);
    let total = 0;
    for (let j = 0; j < lineCount; j++) {
      const quantity = rng.int(1, 5);
      const unitPrice = round2(rng.int(5, 400) + rng.int(0, 99) / 100);
      const amount = round2(quantity * unitPrice);
      expenseLines.push({
        id: nextId('expense_line'),
        expenseId: expense.id,
        description: rng.pick(['Travel', 'Meals', 'Supplies', 'Equipment', 'Software', 'Other']),
        amount,
        quantity,
        unitPrice,
        date: dateOnly(daysBeforeAnchor(rng, rng.int(0, 180))),
        ...created,
      });
      total += amount;
    }
    expense.totalAmount = round2(total);
    expenses.push(expense);
  }

  // Project/task actuals are derived from the timesheets and
  // expenses above, not independent random numbers that contradict
  // the relation managers.
  for (const task of tasks) {
    const logged = timesheets
      .filter((sheet) => sheet.taskId === task.id)
      .reduce((sum, sheet) => sum + sheet.hours + sheet.minutes / 60, 0);
    if (logged > 0) task.actualHours = round2(logged);
  }
  for (const project of projects) {
    const sheets = timesheets.filter((sheet) => sheet.projectId === project.id);
    const logged = sheets.reduce(
      (sum, sheet) => sum + sheet.hours + sheet.minutes / 60,
      0,
    );
    if (logged > 0) project.actualHours = round2(logged);
    const spent =
      sheets.reduce((sum, sheet) => sum + sheet.totalCost, 0) +
      expenses
        .filter(
          (expense) =>
            expense.projectId === project.id && expense.status !== 'draft',
        )
        .reduce((sum, expense) => sum + expense.totalAmount, 0);
    if (spent > 0) project.spent = round2(spent);
    if (project.spent > project.budget) {
      project.budget = Math.ceil((project.spent * 1.2) / 1000) * 1000;
    }
  }

  /* --- Database notifications (order pattern, MOCK §3) -------------- */
  const databaseNotifications: DatabaseNotification[] = Array.from(
    { length: counts.databaseNotifications },
    (_, i) => {
      // Most recent orders first, matching the bell's ordering.
      const recent = [...orders]
        .filter((o) => !o.deletedAt)
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      const order = recent[i % recent.length];
      const customer = customers.find((c) => c.id === order.customerId);
      const itemCount = orderItems.filter((item) => item.orderId === order.id).length;
      const created = { createdAt: order.createdAt, updatedAt: order.createdAt };
      return {
        id: nextId('notification'),
        userId: users[0].id,
        title: `${customer?.name ?? 'A customer'} ordered ${itemCount} product${itemCount === 1 ? '' : 's'}.`,
        body: `Order ${order.number}`,
        status: 'info',
        actions: [
          {
            id: 'view',
            label: 'View',
            href: `/admin/shop/orders/${order.id}/edit`,
          },
        ],
        readAt: i % 3 === 0 ? null : created.createdAt, // mix read/unread
        ...created,
      };
    },
  );

  const entities: Entities = {
    users: toMap(users),
    teams: toMap(teams),
    brands: toMap(brands),
    productCategories: toMap(productCategories),
    products: toMap(products),
    customers: toMap(customers),
    orders: toMap(orders),
    orderItems: toMap(orderItems),
    orderAddresses: toMap(orderAddresses),
    payments: toMap(payments),
    addresses: toMap(addresses),
    authors: toMap(authors),
    postCategories: toMap(postCategories),
    posts: toMap(posts),
    comments: toMap(comments),
    departments: toMap(departments),
    employees: toMap(employees),
    leaveRequests: toMap(leaveRequests),
    projects: toMap(projects),
    tasks: toMap(tasks),
    timesheets: toMap(timesheets),
    expenses: toMap(expenses),
    expenseLines: toMap(expenseLines),
  };

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    seededAt: new Date(anchorMs).toISOString(),
    seedProfile: profile,
    appVersion,
    session: { userId: users[0].id, panel: 'admin', tenantId: teams[0]?.id ?? null },
    preferences: { theme: 'system', sidebarCollapsed: false, tables: {} },
    entities,
    databaseNotifications: toMap(databaseNotifications),
  };
}
