// Run from the repository root with node mobile/scripts/audit-coordinates.cjs.
// Optional --api http://localhost:8000/api/v1/sites and --overrides <export.json>.
// Reads only. The output is JSON so a report can be compared across deployments.
const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const ts = require('typescript');
const { values } = parseArgs({ options: {
  api: { type: 'string' }, overrides: { type: 'string' },
} });

// Load the same offline data and precision rules as Expo, without building the UI.
require.extensions['.ts'] = (mod, file) => {
  const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  mod._compile(outputText, file);
};
const { HERITAGE_SITES } = require('../src/data/heritageSites.ts');
const { validSitePoint, reviewedSite, siteEntrance } = require('../src/utils/siteCoordinates.ts');
const { calculateDistanceMeters } = require('../src/utils/geoUtils.ts');
const reviews = require('../src/data/siteCoordinates.json');
const dir = path.join(__dirname, '../../backend/scripts');
const seed = fs.readFileSync(path.join(dir, 'seed_supabase.py'), 'utf8');
const core = seed.match(/SEED_SITES_DATA:[^\n]*json\.loads\(\s*r"""(\[[\s\S]*?\])"""/);
if (!core) throw new Error('Không đọc được SEED_SITES_DATA trong seed_supabase.py');
const seeds = [...JSON.parse(core[1]), ...require(path.join(dir, 'catalog_extended_sites.json'))];
const pair = s => s ? [s.lat, s.lng] : null;
const gap = (a, b) => a && b && validSitePoint(a) && validSitePoint(b)
  ? Math.round(calculateDistanceMeters(...pair(a), ...pair(b)) * 10) / 10 : null;

async function audit() {
  const warnings = [];
  const sources = { offline: HERITAGE_SITES, seed: seeds };
  const deleted = new Set();
  if (values.api) {
    const res = await fetch(values.api, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error('API ' + res.status);
    const catalog = await res.json();
    sources.api = catalog.items;
    for (const id of catalog.deleted_ids ?? []) deleted.add(id);
  }
  if (values.overrides) {
    const local = JSON.parse(fs.readFileSync(values.overrides, 'utf8'));
    sources.local = Object.values(local.upsertedSites);
    for (const id of local.deletedSiteIds ?? []) deleted.add(id);
  }
  const records = new Map();
  for (const [source, sites] of Object.entries(sources)) {
    const byPoint = new Map();
    for (const site of sites) {
      const { id } = site;
      if (deleted.has(id)) continue;
      const record = records.get(id) ?? {};
      if (record[source]) warnings.push([source, id, 'duplicate-id']);
      const key = pair(site).join(',');
      if (!validSitePoint(site)) warnings.push([source, id, 'invalid']);
      else if (byPoint.has(key)) warnings.push([source, id, 'duplicate-point', byPoint.get(key)]);
      else byPoint.set(key, id);
      record[source] = site;
      records.set(id, record);
    }
  }
  const sites = [];
  for (const [id, { offline, seed, api, local }] of records) {
    const cloud = api && reviewedSite(api);
    const active = [local, cloud, offline].find(s => s && validSitePoint(s));
    if ((offline || seed) && gap(offline, seed) !== 0) warnings.push(['seed', id, 'mismatch']);
    if (api && offline && gap(offline, cloud) !== 0) warnings.push(['api', id, 'override']);
    if (local && gap(local, cloud ?? offline) !== 0) warnings.push(['local', id, 'override']);
    const review = reviews[id];
    sites.push({ id, name: active?.translations?.vi?.name, address: active?.address,
      offline: pair(offline), seed: pair(seed), api: pair(api), local: pair(local),
      effective: pair(active), entrance: active && siteEntrance(active),
      apiOffsetMeters: gap(api, offline), activeOffsetMeters: gap(active, offline),
      evidence: review?.osm });
  }
  console.log(JSON.stringify({ count: sites.length, warnings, sites }, null, 2));
  if (warnings.length) process.exitCode = 1;
}
audit().catch(error => { console.error(error.message); process.exitCode = 1; });
