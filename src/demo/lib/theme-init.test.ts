/**
 * Theme persistence wiring in the demo (2026-12-23): the root
 * layout must inline the package pre-paint init script (same
 * filament:theme:mode key as package/docs) so an explicit dark
 * choice survives reload/open instead of reverting to light.
 * The switchers themselves are covered by the package tests.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import {
  THEME_MODE_STORAGE_KEY,
  themeInitScript,
} from 'filament-ui-react/tokens';

describe('demo theme init', () => {
  test('installed package script reads the shared storage key', () => {
    assert.equal(THEME_MODE_STORAGE_KEY, 'filament:theme:mode');
    assert.match(themeInitScript('system'), /filament:theme:mode/);
    // Stored choice wins; system when nothing valid is stored.
    assert.match(themeInitScript('system'), /m!=='light'&&m!=='dark'&&m!=='system'/);
    assert.match(themeInitScript('system'), /m='system'/);
    // Read-only init: it must never write the default back.
    assert.doesNotMatch(themeInitScript('system'), /setItem/);
  });

  test('root layout inlines it in <head> before <body>', () => {
    const layout = readFileSync('app/layout.tsx', 'utf8');
    assert.match(layout, /THEME_INIT_SCRIPT/);
    assert.match(layout, /suppressHydrationWarning/);
    assert.ok(layout.indexOf('<head>') < layout.indexOf('THEME_INIT_SCRIPT', layout.indexOf('<head>')));
    assert.ok(layout.indexOf('</head>') < layout.indexOf('<body>'));
  });
});
