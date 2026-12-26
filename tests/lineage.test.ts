import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  buildFullPaths,
  cladeSlug,
  csvCell,
  findNearestBurials,
  isSafeSlug,
  matchClades,
  mtGroupOf,
  normalizeYdnaPrefix,
  orientRootFirst,
  parseUrlState,
  summarizeAncientSites,
  summarizeDualLineagePairs,
  ydnaOf,
  type AncientSiteRecord,
} from '../src/utils/lineage.ts';
import { resolveMtdnaAlias } from '../src/utils/editorialAtlas.ts';

test('cladeSlug creates safe, reversible-looking unique slugs for Mitotree special characters', () => {
  assert.equal(cladeSlug('U5b1d1a5'), 'U5b1d1a5');
  assert.equal(cladeSlug('L1"7'), 'L1_to_7');
  assert.equal(cladeSlug("L2'3'4'6"), 'L2_3_4_6');
  assert.equal(cladeSlug("U5a'b"), 'U5a_b');
  assert.equal(cladeSlug('N+8701'), 'N_p8701');
  for (const s of ['U5b1d1a5', 'L1"7', "L2'3'4'6", "U5a'b", 'N+8701', 'H', 'L0']) {
    assert.equal(isSafeSlug(cladeSlug(s)), true, `unsafe slug for ${s}`);
  }
});

test('cladeSlug produces zero collisions across all loaded Mitotree clades', () => {
  const data = JSON.parse(readFileSync('public/data/mtdna-world-atlas.json', 'utf8')) as {
    lookup: { clades: { clade: string }[] };
  };
  const seen = new Map<string, string>();
  for (const c of data.lookup.clades) {
    const slug = cladeSlug(c.clade);
    assert.equal(isSafeSlug(slug), true, `unsafe slug: ${slug}`);
    const prev = seen.get(slug);
    assert.equal(prev, undefined, `collision: ${prev} vs ${c.clade} -> ${slug}`);
    seen.set(slug, c.clade);
  }
  assert.ok(seen.size >= 100, `expected >= 100 clades, got ${seen.size}`);
});

test('matchClades and resolveMtdnaAlias work for mtDNA queries', () => {
  const sample = [{ clade: 'L' }, { clade: 'U5' }, { clade: 'U5b1' }, { clade: 'U5b1d1a5' }, { clade: 'H' }];
  assert.equal(matchClades(sample, 'u5b1d1a5')[0].clade, 'U5b1d1a5');
  assert.equal(resolveMtdnaAlias('mt-eve'), 'L');
  assert.equal(resolveMtdnaAlias('Cheddar Man'), 'U5b1');
  assert.equal(resolveMtdnaAlias('Ötzi'), 'K1f');
});

test('orientRootFirst, buildFullPaths, and findNearestBurials handle Mitotree root L', () => {
  assert.deepEqual(orientRootFirst(['U5b1d1a5', 'U5b1d1a', 'U5', 'L'], 'U5b1d1a5'), ['L', 'U5', 'U5b1d1a', 'U5b1d1a5']);
  const paths = buildFullPaths([
    { clade: 'L', parent: null },
    { clade: 'U5', parent: 'L' },
    { clade: 'U5b1', parent: 'U5' },
  ]);
  assert.deepEqual(paths.get('U5b1'), ['L', 'U5', 'U5b1']);
  const nearest = findNearestBurials(
    ['L', 'U5', 'U5b1'],
    [{ code: 'CHED', name: 'Cheddar Man', haplogroup: 'U5b1', year_mean: -8330, country: 'UK', ancestors: ['U5b1', 'U5', 'L'] }],
    (k) => paths.get(k),
  );
  assert.equal(nearest?.shared, 'U5b1');
  assert.equal(nearest?.total, 1);
});

test('csvCell neutralizes spreadsheet formulas and parseUrlState parses compare/sample params', () => {
  assert.equal(csvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(csvCell('U5b1d1a5'), 'U5b1d1a5');
  const st = parseUrlState('?tab=compare&a=H&b=U5&sample=I123');
  assert.equal(st.tab, 'compare');
  assert.equal(st.a, 'H');
  assert.equal(st.b, 'U5');
  assert.equal(st.sample, 'I123');
});

test('ydnaOf, mtGroupOf, and normalizeYdnaPrefix normalize dual-lineage markers and skip placeholders', () => {
  for (const blank of ['', 'unknown', 'N/A', 'na', 'n.s.', '?', '-', '—', undefined, null]) {
    assert.equal(ydnaOf({ code: 'X', name: 'X', haplogroup: 'H', year_mean: null, ydna: blank }), '');
  }
  assert.equal(ydnaOf({ code: 'A', name: 'A', haplogroup: 'H', year_mean: null, ydna: ' R-L21 ' }), 'R-L21');
  assert.equal(ydnaOf({ code: 'B', name: 'B', haplogroup: 'U5', year_mean: null, haplogroup_y: 'I2a2' }), 'I2a2');

  assert.equal(
    mtGroupOf({ code: 'A', name: 'A', haplogroup: 'U5b1d1a5', year_mean: null, major_clade: 'U5', group: 'U5b1' }),
    'U5b1',
  );
  assert.equal(
    mtGroupOf({ code: 'B', name: 'B', haplogroup: 'H1a', year_mean: null, major_clade: 'H' }),
    'H',
  );

  const prefixCases: [string, string | null][] = [
    ['R1b1a1b', 'R1b'],
    ['R-L21', 'R1b'],
    ['R-M269 (Bell Beaker)', 'R1b'],
    ['R-DF13', 'R1b'],
    ['R-U106', 'R1b'],
    ['R-P312', 'R1b'],
    ['R1a1a1', 'R1a'],
    ['R-V88', 'R'],
    ['I2a1b', 'I2'],
    ['I1a2', 'I1'],
    ['I-L758', 'I'],
    ['G2a2b', 'G2a'],
    ['J2a1', 'J2'],
    ['J1c3', 'J1'],
    ['E1b1b', 'E1b'],
    ['N1a1', 'N1'],
    ['Q1a2', 'Q1'],
    ['K-M9', 'K'],
    ['C-FT409300', 'C'],
    ['c1a2', 'C1a'],
    ['123', null],
    ['', null],
  ];
  for (const [raw, expected] of prefixCases) {
    assert.equal(normalizeYdnaPrefix(raw), expected, `normalizeYdnaPrefix(${raw})`);
  }
});

test('summarizeAncientSites excludes placeholders, disambiguates site|country, and sorts multi-clade sites first', () => {
  const fixture: AncientSiteRecord[] = [
    // Placeholder sites should be excluded
    { code: 'P1', name: 'P1', haplogroup: 'H1', major_clade: 'H', year_mean: -2000, country: 'Ireland', site: 'Unknown', sex: 'F' },
    { code: 'P2', name: 'P2', haplogroup: 'H1', major_clade: 'H', year_mean: -2000, country: 'Ireland', site: 'Unknown', sex: 'M' },
    { code: 'P3', name: 'P3', haplogroup: 'U5', major_clade: 'U5', year_mean: -2000, country: 'UK', site: 'Site n.s.', sex: 'F' },
    { code: 'P4', name: 'P4', haplogroup: 'U5', major_clade: 'U5', year_mean: -2000, country: 'UK', site: 'n.s.', sex: 'F' },
    // Same site name in two countries must remain disambiguated
    { code: 'K1', name: 'K1', haplogroup: 'U5a1', major_clade: 'U5', year_mean: -2800, country: 'Russia', site: 'Kurgan', sex: 'M', ydna: 'R1a1' },
    { code: 'K2', name: 'K2', haplogroup: 'H2', major_clade: 'H', year_mean: -2600, country: 'Russia', site: 'Kurgan', sex: 'F' },
    { code: 'K3', name: 'K3', haplogroup: 'T1', major_clade: 'T', year_mean: -2400, country: 'Kazakhstan', site: 'Kurgan', sex: 'M', ydna: 'R1b1' },
    { code: 'K4', name: 'K4', haplogroup: 'J1', major_clade: 'J', year_mean: -2300, country: 'Kazakhstan', site: 'Kurgan', sex: 'F' },
    // Single-clade large site (count 4) should sort AFTER multi-clade sites (count 2)
    { code: 'S1', name: 'S1', haplogroup: 'H', major_clade: 'H', year_mean: -1500, country: 'Germany', site: 'SingleClade', sex: 'F' },
    { code: 'S2', name: 'S2', haplogroup: 'H', major_clade: 'H', year_mean: -1400, country: 'Germany', site: 'SingleClade', sex: 'M', ydna: 'R-P312' },
    { code: 'S3', name: 'S3', haplogroup: 'H', major_clade: 'H', year_mean: -1300, country: 'Germany', site: 'SingleClade', sex: 'F' },
    { code: 'S4', name: 'S4', haplogroup: 'H', major_clade: 'H', year_mean: -1200, country: 'Germany', site: 'SingleClade', sex: 'M' },
  ];

  const allSites = summarizeAncientSites(fixture);
  assert.equal(allSites.length, 3);
  assert.ok(!allSites.some((s) => /unknown|n\.s\./i.test(s.site)), 'placeholder sites excluded');
  // Multi-clade sites first, then single-clade even with higher count
  assert.equal(allSites[0].clades.length >= 2, true);
  assert.equal(allSites[1].clades.length >= 2, true);
  assert.equal(allSites[2].site, 'SingleClade');
  assert.equal(allSites[2].count, 4);

  const ruKurgan = allSites.find((s) => s.country === 'Russia');
  const kzKurgan = allSites.find((s) => s.country === 'Kazakhstan');
  assert.ok(ruKurgan && kzKurgan && ruKurgan.key !== kzKurgan.key, 'site|country disambiguation');
  assert.equal(ruKurgan.femaleCount, 1);
  assert.equal(ruKurgan.maleCount, 1);
  assert.equal(ruKurgan.pairedYCount, 1);
  assert.equal(ruKurgan.minYear, -2800);
  assert.equal(ruKurgan.maxYear, -2600);

  const multiOnly = summarizeAncientSites(fixture, { multiCladeOnly: true });
  assert.equal(multiOnly.length, 2);
});

test('summarizeDualLineagePairs aggregates (mtGroup, yPrefix) with chronological eras', () => {
  const fixture: AncientSiteRecord[] = [
    { code: 'M1', name: 'M1', haplogroup: 'U5b1', major_clade: 'U5', year_mean: 900, sex: 'M', ydna: 'R-L21' },
    { code: 'M2', name: 'M2', haplogroup: 'U5a1', major_clade: 'U5', year_mean: -2200, sex: 'M', ydna: 'R-M269' },
    { code: 'M3', name: 'M3', haplogroup: 'U5b2', major_clade: 'U5', year_mean: -6000, sex: 'M', ydna: 'R1b1a' },
    { code: 'M4', name: 'M4', haplogroup: 'U5b1', major_clade: 'U5', year_mean: -3200, sex: 'M', ydna: 'R-DF13' },
    { code: 'M5', name: 'M5', haplogroup: 'H1', major_clade: 'H', year_mean: -2100, sex: 'M', ydna: 'R-P312' },
    { code: 'M6', name: 'M6', haplogroup: 'K1', major_clade: 'K', year_mean: -3500, sex: 'F', ydna: null },
  ];
  const pairs = summarizeDualLineagePairs(fixture, 5);
  assert.equal(pairs[0].mtdna, 'U5');
  assert.equal(pairs[0].ydna, 'R1b');
  assert.equal(pairs[0].count, 4);
  assert.equal(pairs[0].eras.length, 3);
  assert.deepEqual(pairs[0].eras, ['Mesolithic', 'Neolithic', 'Bronze Age']);
});

test('summarizeAncientSites ignores invalid numeric Y-DNA and defaults missing country to empty string', () => {
  const fixture: AncientSiteRecord[] = [
    { code: 'Y1', name: 'Y1', haplogroup: 'H1', major_clade: 'H', year_mean: -2100, country: null, site: 'TestCemetery', sex: 'M', ydna: '123' },
    { code: 'Y2', name: 'Y2', haplogroup: 'U5a1', major_clade: 'U5', year_mean: -2000, country: undefined, site: 'TestCemetery', sex: 'M', ydna: 'R-DF13' },
  ];
  const sites = summarizeAncientSites(fixture);
  assert.equal(sites.length, 1);
  assert.equal(sites[0].country, '');
  assert.equal(sites[0].pairedYCount, 1);
  assert.deepEqual(sites[0].ydnaTop, [{ clade: 'R1b', count: 1 }]);
});
