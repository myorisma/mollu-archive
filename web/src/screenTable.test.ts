import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RouteObject } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from './App';

// A path, not a URL: under jsdom, URL is jsdom's, which node:fs does not take.
const TABLE = readFileSync(
  join(import.meta.dirname, '../../server/src/main/kotlin/mollu/archive/web/ScreenPages.kt'),
  'utf8',
);

/** Every address the router has a screen for, with `:id` written `{id}` as the server's table does. */
function routerPaths(list: RouteObject[], parent = ''): string[] {
  return list.flatMap((route) => {
    if (route.path === '*') return [];
    const path = route.index ? parent || '/' : `${parent}/${route.path ?? ''}`.replace(/\/$/, '');
    const own = route.index || route.path ? [path.replace(/:(\w+)/g, '{$1}')] : [];
    return [...own, ...routerPaths(route.children ?? [], route.path ? path : parent)];
  });
}

describe("the server's table of screen addresses", () => {
  it('has exactly the routes of the router, so that no screen turns into a 404', () => {
    const table = [...TABLE.matchAll(/Row\("([^"]+)"/g)].map((match) => match[1]);
    expect(new Set(table).size).toBe(table.length);
    expect([...table].sort()).toEqual([...new Set(routerPaths(routes))].sort());
  });

  it('finds the tags the server fills in index.html, written as ScreenHeadTransformer reads them', () => {
    const html = readFileSync(join(import.meta.dirname, '../index.html'), 'utf8');
    expect(html.match(/<title>[^<]*<\/title>/g)).toHaveLength(1);
    expect(html.match(/<meta name="description" content="[^"]*"/g)).toHaveLength(1);
    expect(html.match(/<\/head>/g)).toHaveLength(1);
  });
});
