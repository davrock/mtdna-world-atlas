import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { build as esbuild } from 'esbuild';
import {
  buildFullPaths,
  buildQuery,
  cladeSlug,
  isSafeSlug,
  matchUniversalSearch,
  MAX_VIA,
  normalizeVariantToken,
  orientRootFirst,
  parseUrlState,
  summarizeAncientSites,
  summarizeDualLineagePairs,
  type AncientSiteRecord,
  type UniversalSearchVariant,
} from '../src/utils/lineage.ts';
import { resolveMtdnaAlias } from '../src/utils/editorialAtlas.ts';

interface AncientSampleJson extends AncientSiteRecord {
  code: string;
  haplogroup: string;
  mrca?: string | null;
  ancestors: string[];
}

interface WorldAtlasJson {
  meta: {
    global_world_testers: number;
    discover_clades_loaded: number;
  };
  ancient: {
    geocoded: AncientSampleJson[];
    pending_coords: AncientSampleJson[];
  };
  phylogeny: {
    nodes: {
      clade: string;
      testers: number;
      own_variants: { name: string; region: string; rate_class: string }[];
    }[];
  };
  major_clades: {
    clade: string;
    countries: {
      country: string;
      count: number;
      ftdna_denominator?: number;
      prevalence_pct: number | null;
      pop_millions?: number | null;
      est_living_carriers?: number | null;
    }[];
  }[];
  heatmap: {
    cells: {
      country: string;
      clade: string;
      count: number;
      denominator: number;
      prevalence_pct: number | null;
      est_living_carriers: number | null;
    }[];
  };
  lookup: {
    clades: {
      clade: string;
      parent: string | null;
      tmrca_mean: number | null;
      formed_mean: number | null;
      testers: number;
      ancestors: string[];
    }[];
  };
}

const rawJson = readFileSync('public/data/mtdna-world-atlas.json', 'utf8');
const atlasData = JSON.parse(rawJson) as WorldAtlasJson;

async function loadMrcaCompare() {
  const res = await esbuild({
    entryPoints: ['src/utils/mrcaCompare.ts'],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
  });
  const code = res.outputFiles[0].text;
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`) as Promise<{
    computeMrca: typeof import('../src/utils/mrcaCompare.ts').computeMrca;
  }>;
}

test('normalizeVariantToken strips !/!! markers and outer (notes) consistently', () => {
  const cases: [string, string][] = [
    ['T742C', 't742c'],
    ['T742C!', 't742c'],
    ['C16189T!!', 'c16189t'],
    ['(C195T)', 'c195t'],
    ['(A263G!)', 'a263g'],
    ['  (C16519T!!)  ', 'c16519t'],
  ];
  for (const [input, expected] of cases) {
    assert.equal(normalizeVariantToken(input), expected, `token ${input}`);
  }
});

test('matchUniversalSearch handles variants deduplication, ordering, max-5 cap, and omission compatibility', () => {
  const sampleVariants: UniversalSearchVariant[] = [
    { variant: 'T742C!', clade: 'U5b1d1a', region: 'Coding', rate_class: 'Slow', testers: 94 },
    { variant: 't742c!', clade: 'U5b1d1a', region: 'Coding', rate_class: 'Slow', testers: 94 }, // duplicate (variant, clade)
    { variant: 'T742C', clade: 'H99', region: 'Coding', rate_class: 'Slow', testers: 200 }, // exact match, higher testers
    { variant: '(T742C)', clade: 'K99', region: 'Coding', rate_class: 'Slow', testers: 150 }, // exact after stripping ()
    { variant: 'T742C1', clade: 'J1', region: 'HVR1', rate_class: 'Fast', testers: 5000 }, // prefix match (lower priority than exact)
    { variant: 'T742C2', clade: 'T1', region: 'HVR1', rate_class: 'Fast', testers: 4000 },
    { variant: 'T742C3', clade: 'V1', region: 'HVR1', rate_class: 'Fast', testers: 3000 },
    { variant: 'AT742C', clade: 'W1', region: 'HVR1', rate_class: 'Fast', testers: 9000 }, // substring match
  ];

  // Omit variants -> backward compatible empty array
  const omitted = matchUniversalSearch('U5b1d1a5', [{ clade: 'U5b1d1a5' }], [], [], resolveMtdnaAlias);
  assert.deepEqual(omitted.variants, []);
  assert.equal(omitted.clades[0]?.clade, 'U5b1d1a5');

  // Search with trailing !! strips markers, deduplicates, ranks exact > prefix > substring & descending testers, caps at 5
  const res = matchUniversalSearch('T742C!!', [{ clade: 'U5b1d1a' }], [], [], resolveMtdnaAlias, sampleVariants);
  assert.equal(res.variants.length, 5);
  assert.deepEqual(
    res.variants.map((v) => v.clade),
    ['H99', 'K99', 'U5b1d1a', 'J1', 'T1'],
  );

  // Real Tier 1 phylogeny variants lookup
  const realVariants: UniversalSearchVariant[] = [];
  for (const n of atlasData.phylogeny.nodes) {
    for (const v of n.own_variants) {
      realVariants.push({ variant: v.name, clade: n.clade, region: v.region, rate_class: v.rate_class, testers: n.testers });
    }
  }
  const realHit = matchUniversalSearch('T742C!', atlasData.lookup.clades, [], [], resolveMtdnaAlias, realVariants);
  assert.ok(realHit.variants.some((v) => v.clade === 'U5b1d1a'), 'T742C! should resolve to U5b1d1a');
  const noteHit = matchUniversalSearch('A263G', atlasData.lookup.clades, [], [], resolveMtdnaAlias, realVariants);
  assert.ok(noteHit.variants.length >= 1 && noteHit.variants.length <= 5);
});

test('nearest-ancestor-first via query round-trips through buildQuery/parseUrlState with MAX_VIA=25 cap and safe slugs', () => {
  const leaf = atlasData.lookup.clades.find((c) => c.clade === 'U5b1d1a5');
  assert.ok(leaf, 'U5b1d1a5 present in Tier 1 lookup');
  const rootFirst = orientRootFirst(leaf.ancestors, leaf.clade);
  const nearestFirstVia = [...rootFirst].filter((p) => p !== leaf.clade).reverse().slice(0, MAX_VIA);
  assert.equal(nearestFirstVia[0], 'U5b1d1a');
  assert.equal(nearestFirstVia.at(-1), 'L');

  const qs = buildQuery(null, leaf.clade, nearestFirstVia);
  const parsed = parseUrlState(qs);
  assert.equal(parsed.tab, null);
  assert.equal(parsed.clade, 'U5b1d1a5');
  assert.deepEqual(parsed.via, nearestFirstVia);

  // Exceeding MAX_VIA=25 caps both buildQuery and parseUrlState
  const longChain = Array.from({ length: 30 }, (_, i) => `C${i}`);
  const nearestLong = [...longChain].reverse();
  const cappedQs = buildQuery('phylo', 'C30', nearestLong);
  const parsedLong = parseUrlState(cappedQs);
  assert.equal(parsedLong.via.length, MAX_VIA);
  assert.equal(parsedLong.via[0], 'C29');
  assert.equal(parsedLong.via[24], 'C5');

  // Special Mitotree characters survive query round-trip and map to safe clade slugs
  for (const special of ['L1"7', "L2'3'4'6", 'N+8701', "U5b1d1a'f"]) {
    const slug = cladeSlug(special);
    assert.equal(isSafeSlug(slug), true, `safe slug expected for ${special}`);
    const round = parseUrlState(buildQuery(null, special, ['L']));
    assert.equal(round.clade, special);
  }
  assert.equal(isSafeSlug('../etc/passwd'), false);
  assert.equal(isSafeSlug(''), false);
});

test('computeMrca resolves real Tier 1 clades and handles unknown/disjoint edge cases', async () => {
  const { computeMrca } = await loadMrcaCompare();
  const fullPaths = buildFullPaths(atlasData.lookup.clades, 'L');
  const byClade = new Map(
    atlasData.lookup.clades.map((c) => [
      c.clade,
      {
        clade: c.clade,
        testers: c.testers,
        tmrcaMean: c.tmrca_mean,
        formedMean: c.formed_mean,
        ancestors: c.ancestors,
      },
    ]),
  );

  const hVsU5 = computeMrca(
    fullPaths.get('H')!,
    fullPaths.get('U5b1d1a5')!,
    byClade.get('H')!,
    byClade.get('U5b1d1a5')!,
    byClade,
    2026,
  );
  assert.equal(hVsU5.mrca, 'R');
  assert.equal(hVsU5.relation, 'parallel');
  assert.equal(hVsU5.sharedPath.at(-1), 'R');
  assert.equal(hVsU5.branchA[0], 'R0');
  assert.equal(hVsU5.branchB[0], 'U');
  assert.ok((hVsU5.yearsAgo ?? 0) > 50_000 && (hVsU5.generations ?? 0) > 2000);

  const h1VsH3 = computeMrca(
    fullPaths.get('H1')!,
    fullPaths.get('H3')!,
    byClade.get('H1')!,
    byClade.get('H3')!,
    byClade,
    2026,
  );
  assert.equal(h1VsH3.mrca, 'H');
  assert.equal(h1VsH3.relation, 'parallel');
  assert.deepEqual(h1VsH3.branchA, ['H1']);
  assert.deepEqual(h1VsH3.branchB, ['H3']);

  const selfU5 = computeMrca(
    fullPaths.get('U5')!,
    fullPaths.get('U5')!,
    byClade.get('U5')!,
    byClade.get('U5')!,
    byClade,
    2026,
  );
  assert.equal(selfU5.mrca, 'U5');
  assert.equal(selfU5.relation, 'identical');
  assert.deepEqual(selfU5.branchA, []);
  assert.deepEqual(selfU5.branchB, []);

  // Unknown / disjoint clade edge case: mrcaEntry, mrcaYear, yearsAgo, generations all return null
  const unknownEntry = { clade: 'UNKNOWN_CLADE', testers: 0, tmrcaMean: null, formedMean: null, ancestors: [] };
  const unknownRes = computeMrca(
    ['UNKNOWN_CLADE'],
    fullPaths.get('H')!,
    unknownEntry,
    byClade.get('H')!,
    byClade,
    2026,
  );
  assert.equal(unknownRes.mrcaEntry, null);
  assert.equal(unknownRes.mrcaYear, null);
  assert.equal(unknownRes.yearsAgo, null);
  assert.equal(unknownRes.generations, null);
});

test('Tier 1 dataset upholds EU GDPR zero-PII and 1.0x full-population living carrier invariants', () => {
  assert.equal(rawJson.includes('"surname"'), false, 'forbidden surname key');
  assert.equal(rawJson.includes('"kit"'), false, 'forbidden kit key');
  assert.equal(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(rawJson), false, 'forbidden email pattern');
  assert.equal(rawJson.toLowerCase().includes('genealogy.db'), false, 'forbidden genealogy.db ref');
  assert.equal(rawJson.toLowerCase().includes('gmail.com'), false, 'forbidden gmail.com ref');

  const rootL = atlasData.major_clades.find((c) => c.clade === 'L');
  assert.ok(rootL, 'L present in major_clades');
  const popByCountry = new Map<string, number>();
  for (const row of rootL.countries) {
    if (row.pop_millions && row.pop_millions > 0) {
      popByCountry.set(row.country, row.pop_millions);
    }
  }

  // Root L in Ireland (5.3M) at 100% must estimate 5,300,000 living carriers (1.0x, never 0.5x = 2,650,000)
  const irelandL = rootL.countries.find((r) => r.country === 'Ireland');
  assert.ok(irelandL);
  assert.equal(irelandL.est_living_carriers, 5_300_000);

  // Every major_clades country row must align with 1.0x full national population
  let checkedMajor = 0;
  for (const mc of atlasData.major_clades) {
    for (const r of mc.countries) {
      if (r.pop_millions && r.pop_millions > 0 && r.prevalence_pct !== null && r.prevalence_pct > 0 && r.est_living_carriers) {
        const expected = (r.prevalence_pct / 100) * r.pop_millions * 1_000_000;
        const relDiff = Math.abs(r.est_living_carriers - expected) / expected;
        assert.ok(relDiff < 0.02, `${mc.clade}/${r.country}: ${r.est_living_carriers} vs expected 1.0x ${expected}`);
        checkedMajor++;
      }
    }
  }
  assert.ok(checkedMajor >= 100, `expected >= 100 major_clades carrier rows, checked ${checkedMajor}`);

  // Every heatmap cell with country population must align with 1.0x full national population
  let checkedHeatmap = 0;
  for (const cell of atlasData.heatmap.cells) {
    const popM = popByCountry.get(cell.country);
    if (popM && cell.denominator > 0 && cell.count > 0 && cell.est_living_carriers !== null) {
      const expected = (cell.count / cell.denominator) * popM * 1_000_000;
      const relDiff = Math.abs(cell.est_living_carriers - expected) / expected;
      assert.ok(relDiff < 0.01, `heatmap ${cell.country}/${cell.clade}: ${cell.est_living_carriers} vs 1.0x ${expected}`);
      checkedHeatmap++;
    }
  }
  assert.ok(checkedHeatmap >= 200, `expected >= 200 heatmap carrier cells, checked ${checkedHeatmap}`);
});

test('orientRootFirst produces nearest-ancestor-first via on leaf-first ancient burial ancestors', () => {
  const allBurials = [...atlasData.ancient.geocoded, ...atlasData.ancient.pending_coords];
  const mappedClades = new Set(atlasData.lookup.clades.map((c) => c.clade));

  const toNearestVia = (sample: AncientSampleJson, targetClade: string) =>
    orientRootFirst(sample.ancestors, targetClade)
      .filter((p) => p !== targetClade)
      .reverse();

  // Regression: Paglicci133 (U8c) has leaf-first ancestors ['U8c', 'U', ..., 'L2"7']; via must start with 'U', not 'L2"7'
  const paglicci = allBurials.find((b) => b.code === 'Paglicci133');
  assert.ok(paglicci, 'Paglicci133 present in ancient burials');
  const pagTarget = paglicci.mrca || paglicci.haplogroup;
  const pagVia = toNearestVia(paglicci, pagTarget);
  assert.equal(pagVia[0], 'U', `Paglicci133 via[0] should be U, got ${pagVia[0]}`);
  assert.equal(pagVia.at(-1), 'L2"7');

  // Regression: I1434 (M122) has leaf-first ancestors ['M122', 'M', ..., 'L']; via must start with 'M', not 'L'
  const i1434 = allBurials.find((b) => b.code === 'I1434');
  assert.ok(i1434, 'I1434 present in ancient burials');
  const i1434Target = i1434.mrca || i1434.haplogroup;
  const i1434Via = toNearestVia(i1434, i1434Target);
  assert.equal(i1434Via[0], 'M', `I1434 via[0] should be M, got ${i1434Via[0]}`);
  assert.equal(i1434Via.at(-1), 'L');

  // Across all ancient burials, nearest-ancestor-first via never puts root L/L1"7/L2"7 first when a deeper mapped ancestor exists
  let checked = 0;
  for (const sample of allBurials) {
    const targetClade = sample.mrca || sample.haplogroup;
    const via = toNearestVia(sample, targetClade);
    const firstMapped = via.find((c) => mappedClades.has(c));
    const hasDeeperMapped = via.some((c) => mappedClades.has(c) && c !== 'L' && c !== 'L1"7' && c !== 'L2"7');
    if (hasDeeperMapped) {
      assert.ok(
        firstMapped && firstMapped !== 'L' && firstMapped !== 'L1"7' && firstMapped !== 'L2"7',
        `${sample.code} (${targetClade}): first mapped via was ${firstMapped} in [${via.slice(0, 4).join(', ')}]`,
      );
    }
    checked++;
  }
  assert.ok(checked >= 4000, `expected >= 4000 burials checked, got ${checked}`);
});

test('summarizeAncientSites and summarizeDualLineagePairs extract real Tier 1 multi-clade cemeteries and mtDNA x Y-DNA pairs', async () => {
  const allBurials = [...atlasData.ancient.geocoded, ...atlasData.ancient.pending_coords];
  const sites = summarizeAncientSites(allBurials, { minSamples: 2, limit: 60 });
  assert.ok(sites.length >= 20, `expected >= 20 Tier 1 multi-burial sites, got ${sites.length}`);
  assert.ok(sites[0].clades.length >= 2, 'top site should be multi-clade');
  assert.ok(
    sites.every((s) => s.site && !/^(unknown|n\/a|na|n\.s\.|site n\.s\.|none|—|-|\?|unspecified)$/i.test(s.site)),
    'placeholder sites must be excluded',
  );

  const pairs = summarizeDualLineagePairs(allBurials, 12);
  assert.ok(pairs.length >= 8, `expected >= 8 dual-lineage pairs, got ${pairs.length}`);
  assert.ok(pairs[0].count >= pairs[1].count, 'pairs sorted descending by count');
  assert.ok(pairs.every((p) => p.mtdna && p.ydna && p.eras.length <= 3));

  const res = await esbuild({
    entryPoints: ['src/utils/ancientInsights.ts'],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
  });
  const mod = (await import(
    `data:text/javascript;base64,${Buffer.from(res.outputFiles[0].text).toString('base64')}`
  )) as Record<string, unknown>;
  assert.equal(typeof mod.mountAncientInsights, 'function');
});

function extractBracedBody(src: string, anchorPattern: RegExp): string {
  const m = anchorPattern.exec(src);
  assert.ok(m, `Missing anchor ${anchorPattern}`);
  const braceStart = src.indexOf('{', m.index + m[0].length - 1);
  assert.ok(braceStart >= 0, `Missing opening brace for ${anchorPattern}`);
  let depth = 0;
  for (let i = braceStart; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return src.slice(braceStart, i + 1);
    }
  }
  assert.fail(`Unclosed block for ${anchorPattern}`);
}

test('ancientMap.ts clears stale cross-filters across onFilterSite, filterByClade, filterByEra, and filterByDualLineage', async () => {
  const mapRes = await esbuild({
    entryPoints: ['src/charts/ancientMap.ts'],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
  });
  assert.ok(mapRes.outputFiles[0].text.length > 0);

  const src = readFileSync('src/charts/ancientMap.ts', 'utf8');
  const resetMatch = /function\s+((?:reset|clear)\w*Filters?)\s*\(/.exec(src);
  const resetFnName = resetMatch?.[1] ?? null;
  if (resetFnName) {
    const resetBody = extractBracedBody(src, new RegExp(`function\\s+${resetFnName}\\s*\\(`));
    assert.match(resetBody, /activeCladeFilter\s*=\s*null/);
    assert.match(resetBody, /activeDualFilter\s*=\s*null/);
    assert.match(resetBody, /minYearFilter\s*=\s*null/);
    assert.match(resetBody, /selectedBucket\s*=\s*null/);
    assert.match(resetBody, /activeCultureId\s*=\s*null/);
    assert.match(resetBody, /cultureQuery\s*=\s*''/);
    assert.match(resetBody, /sexFilter\s*=\s*'ALL'/);
    assert.match(resetBody, /ydnaFilter\s*=\s*'ALL'/);
  }

  const checkClears = (body: string, label: string, requiredInline: RegExp[]) => {
    if (resetFnName && new RegExp(`\\b${resetFnName}\\s*\\(`).test(body)) return;
    for (const pat of requiredInline) {
      assert.match(body, pat, `${label} must clear ${pat}`);
    }
  };

  const onFilterSiteBody = extractBracedBody(src, /onFilterSite\s*:\s*\([^)]*\)\s*=>\s*\{/);
  checkClears(onFilterSiteBody, 'onFilterSite', [
    /minYearFilter\s*=\s*null/,
    /activeCladeFilter\s*=\s*null/,
    /activeDualFilter\s*=\s*null/,
    /selectedBucket\s*=\s*null/,
    /activeCultureId\s*=\s*null/,
    /sexFilter\s*=\s*'ALL'/,
    /ydnaFilter\s*=\s*'ALL'/,
  ]);

  const filterByCladeBody = extractBracedBody(src, /filterByClade\s*\([^)]*\)(?::\s*void)?\s*\{/);
  checkClears(filterByCladeBody, 'filterByClade', [
    /minYearFilter\s*=\s*null/,
    /activeDualFilter\s*=\s*null/,
    /selectedBucket\s*=\s*null/,
    /activeCultureId\s*=\s*null/,
    /cultureQuery\s*=\s*''/,
    /sexFilter\s*=\s*'ALL'/,
    /ydnaFilter\s*=\s*'ALL'/,
  ]);

  const filterByEraBody = extractBracedBody(src, /filterByEra\s*\([^)]*\)(?::\s*void)?\s*\{/);
  checkClears(filterByEraBody, 'filterByEra', [
    /activeCladeFilter\s*=\s*null/,
    /activeDualFilter\s*=\s*null/,
    /selectedBucket\s*=\s*null/,
    /activeCultureId\s*=\s*null/,
    /cultureQuery\s*=\s*''/,
    /sexFilter\s*=\s*'ALL'/,
    /ydnaFilter\s*=\s*'ALL'/,
  ]);

  const filterByDualBody = extractBracedBody(src, /filterByDualLineage\s*\([^)]*\)(?::\s*void)?\s*\{/);
  checkClears(filterByDualBody, 'filterByDualLineage', [
    /minYearFilter\s*=\s*null/,
    /activeCladeFilter\s*=\s*null/,
    /selectedBucket\s*=\s*null/,
    /activeCultureId\s*=\s*null/,
    /cultureQuery\s*=\s*''/,
    /sexFilter\s*=\s*'ALL'/,
    /ydnaFilter\s*=\s*'ALL'/,
  ]);
});
