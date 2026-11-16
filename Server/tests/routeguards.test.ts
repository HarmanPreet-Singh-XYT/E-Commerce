import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

/**
 * Customer routes are protected by a list of path prefixes in routes.ts (plus per-route guards). A new route that reads
 * `req.userId` but is in neither place would run without a login check, so this fails the build when that happens.
 */
const root = path.join(__dirname, '..');
const routesTs = fs.readFileSync(path.join(root, 'routes.ts'), 'utf8');
const listSrc = routesTs.slice(routesTs.indexOf("router.use(["), routesTs.indexOf("], requireUser)"));
const prefixes = [...listSrc.matchAll(/'([^']+)'/g)].map(m => m[1].replace(/\/:.*$/, ''));
const imports = new Map([...routesTs.matchAll(/import (\w+) from '\.\/routes\/(\w+)'/g)].map(m => [m[1], m[2]]));
const mounts = new Map<string, string>();
for (const m of routesTs.matchAll(/router\.use\('([^']*)',\s*(\w+)\)/g)) if (imports.has(m[2])) mounts.set(imports.get(m[2]) as string, m[1] === '/' ? '' : m[1]);

/** Reviewed public routes in files that also have customer routes: they carry their own token or serve public data. */
const PUBLIC = new Set(['POST /user/verify-email', 'POST /user/resend-confirmation', 'POST /user/unsubscribe', 'GET /articles/:id', 'GET /checkout/product-details/:productid/:sizeid/:colorid']);

const GUARD = /requireUser|requireAdmin|requireSeller|requireRider|verifyToken|requireStaff/;

describe('every route that acts as a customer is behind a login check', () => {
  // Admin routers are mounted behind requireAdmin in routes/admin.ts.
  const files = fs.readdirSync(path.join(root, 'routes')).filter(f => f.endsWith('.ts') && f !== 'webhooks.ts' && !f.startsWith('admin'));
  for (const file of files) {
    const src = fs.readFileSync(path.join(root, 'routes', file), 'utf8');
    if (!/req\.userId/.test(src)) continue;
    const name = file.replace(/\.ts$/, '');
    it(`${file}`, () => {
      const unguarded: string[] = [];
      for (const m of src.matchAll(/router\.(get|post|put|patch|delete)\(\s*(['"`])([^'"`]*)\2([\s\S]{0,600}?)(async\s*\(|\(\s*req)/g)) {
        const full = `${mounts.get(name) ?? ''}${m[3] === '/' ? '' : m[3]}`;
        const covered = prefixes.some(p => full === p || full.startsWith(`${p}/`));
        // Admin routers are mounted behind requireAdmin where they are registered.
        if (!covered && !PUBLIC.has(`${m[1].toUpperCase()} ${full}`) && !GUARD.test(m[4]) && !GUARD.test(src.slice(0, src.indexOf(m[0]))) ) unguarded.push(`${m[1].toUpperCase()} ${full}`);
      }
      expect(unguarded).toEqual([]);
    });
  }
});
