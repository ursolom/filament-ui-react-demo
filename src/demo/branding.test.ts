/**
 * 0.1.10 release branding + first-paint wiring.
 *
 * Branding: the demo points at filament-ui-react (npm / Docs /
 * GitHub, version 0.1.10), never the PHP package's 5.12.3 /
 * filamentphp.com links. First paint: the shell server-renders
 * (no ssr:false, no full-page skeleton) and only page content
 * streams behind content-region skeletons.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { BRAND_LINKS, BRAND_NAME, BRAND_VERSION } from './branding';

const read = (path: string) => readFileSync(path, 'utf8');

describe('filament-ui-react branding', () => {
  test('name, version and outbound links are the release ones', () => {
    assert.equal(BRAND_NAME, 'filament-ui-react');
    assert.equal(BRAND_VERSION, '0.1.10');
    assert.deepEqual(
      BRAND_LINKS.map((link) => [link.label, link.href]),
      [
        ['npm', 'https://www.npmjs.com/package/filament-ui-react'],
        ['Docs', 'https://filament-ui-react.vercel.app/docs'],
        ['GitHub', 'https://github.com/ursolom/filament-ui-react'],
      ],
    );
  });

  test('welcome widget uses them, sidebar has none, old links gone', () => {
    const welcome = read('src/demo/panels/admin/pages/Welcome.tsx');
    assert.match(welcome, /version=\{BRAND_VERSION\}/);
    assert.doesNotMatch(welcome, /5\.12\.3|filamentphp/);
    for (const panel of [
      'src/demo/panels/admin/AdminPanel.tsx',
      'src/demo/panels/app/AppPanel.tsx',
    ]) {
      assert.doesNotMatch(read(panel), /BrandFooterLinks|sidebarEnd/);
    }
    assert.match(read('app/layout.tsx'), /title: 'filament-ui-react Demo'/);
  });
});

describe('first paint', () => {
  test('no ssr:false and no full-page shell skeleton anywhere', () => {
    for (const path of [
      'src/next/Shell.tsx',
      'src/App.tsx',
      'src/demo/DemoApp.tsx',
      'src/demo/components/lazy-route.tsx',
    ]) {
      const source = read(path);
      assert.doesNotMatch(source, /ssr:\s*false|RouteFallback shell|shell-skeleton/);
    }
  });

  test('route pathname reaches the shell for server rendering', () => {
    for (const panel of ['admin', 'app']) {
      const page = read(`app/(demo)/${panel}/[[...slug]]/page.tsx`);
      assert.match(page, /initialPathname=\{pathname\}/);
    }
    assert.match(read('app/page.tsx'), /redirect\('\/admin'\)/);
    // Panels mount directly; splitting is per-route inside them.
    assert.match(read('src/demo/DemoApp.tsx'), /import \{ AdminPanel \}/);
    assert.match(read('src/App.tsx'), /import \{ DemoRoot \}/);
  });

  test('store renders seed until mount, then reloads storage', () => {
    const root = read('src/demo/DemoRoot.tsx');
    assert.match(root, /createDeferredStorage/);
    assert.match(root, /storage\.enable\(\);\s+store\.reloadFromStorage\(\)/);
  });
});
