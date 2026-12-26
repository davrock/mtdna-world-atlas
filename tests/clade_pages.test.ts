import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  buildBurialIndex,
  buildContext,
  renderCladePageHtml,
  renderDirectoryHtml,
} from '../scripts/build_clade_pages.ts';
import type { AtlasData } from '../src/types.ts';
import { buildFullPaths, cladeSlug } from '../src/utils/lineage.ts';

const data = JSON.parse(readFileSync('public/data/mtdna-world-atlas.json', 'utf8')) as AtlasData;
const ctx = buildContext(data);

test('buildBurialIndex finds Cheddar Man under U5b1 and thousands of burials under root L', () => {
  const paths = buildFullPaths(data.lookup.clades, 'L');
  const idx = buildBurialIndex([...data.ancient.geocoded, ...data.ancient.pending_coords], (k) => paths.get(k));
  const u5b1 = idx.nearest(paths.get('U5b1') ?? ['L', 'U', 'U5', 'U5b', 'U5b1'], 12);
  assert.ok(u5b1 && u5b1.total >= 10, 'expected >= 10 U5b1 burials');
  assert.ok(u5b1.geocodedSamples.length >= 1, 'expected geocoded U5b1 samples');
  const rootL = idx.nearest(['L'], 8);
  assert.ok(rootL && rootL.total >= 3000, `expected >= 3000 root L burials, got ${rootL?.total}`);
});

test('renderCladePageHtml emits 3-SVG flagship dossiers with DefinedTerm JSON-LD, .chip-warn, 1.0x living carriers, and zero NaN/undefined', () => {
  for (const name of ['L', 'H', 'U5', 'U5b1d1a5', 'L1"7', 'N+8701']) {
    const c = ctx.byClade.get(name);
    assert.ok(c, `missing clade ${name}`);
    const html = renderCladePageHtml(c, ctx);
    assert.ok(!/\bNaN\b/.test(html), `${name} contains NaN`);
    assert.ok(!/\bundefined\b/.test(html), `${name} contains undefined`);
    const svgCount = (html.match(/<svg\b/g) || []).length;
    assert.ok(svgCount >= 3, `${name} expected >= 3 inline <svg> charts, got ${svgCount}`);
    assert.ok(/"@type"\s*:\s*"DefinedTerm"/.test(html), `${name} missing DefinedTerm JSON-LD`);
    assert.ok(html.includes('id="dusk-btn"'), `${name} missing #dusk-btn`);
    assert.ok(html.includes('mtdna-atlas-theme'), `${name} missing mtdna-atlas-theme key`);
    assert.ok(html.includes('btn-cite') && html.includes('btn-md') && html.includes('btn-bb') && html.includes('btn-json') && html.includes('btn-print'), `${name} missing researcher tools`);
    assert.ok(html.includes('tab=compare'), `${name} missing compare link`);
    assert.ok(
      html.includes(`canonical" href="https://davrock.github.io/mtdna-world-atlas/clade/${encodeURIComponent(cladeSlug(name))}/"`),
      `${name} missing canonical URL`,
    );
  }

  // H has Fast/HVR/! defining mutations -> .chip-warn, 1.0x living carriers, and non-personal dynamic compare link
  const hHtml = renderCladePageHtml(ctx.byClade.get('H')!, ctx);
  assert.ok(hHtml.includes('chip-warn'), 'H page missing .chip-warn for Fast/HVR/! markers');
  assert.ok(/1\.0(?:&times;|×|x)/i.test(hHtml), 'H page missing 1.0x living carrier note');
  assert.ok(!hHtml.includes('b=U5b1d1a5'), 'H compare partner must not hardcode U5b1d1a5');

  const u5Html = renderCladePageHtml(ctx.byClade.get('U5')!, ctx);
  assert.ok(/1\.0(?:&times;|×|x)/i.test(u5Html), 'U5 page missing 1.0x living carrier note');
  assert.ok(!u5Html.includes('b=U5b1d1a5'), 'U5 compare partner must not hardcode U5b1d1a5');
});

test('renderDirectoryHtml emits #grid ranked cards, #dusk-btn, trait filters, CSV export, and zero personal U5b1d1a5 default', () => {
  const html = renderDirectoryHtml(data, ctx);
  assert.ok(html.includes(`(${data.lookup.clades.length} Clades)`), 'directory missing clade count');
  assert.ok(html.includes('id="grid"'), 'directory missing #grid');
  assert.ok(html.includes('ranked-card'), 'directory missing .ranked-card template');
  assert.ok(html.includes('id="dusk-btn"'), 'directory missing #dusk-btn');
  assert.ok(html.includes('id="csv"') || html.includes('Export CSV'), 'directory missing CSV export');
  assert.ok(html.includes('trait-btn'), 'directory missing trait filter pills');
  assert.ok(!/\bNaN\b/.test(html) && !/\bundefined\b/.test(html), 'directory contains NaN/undefined');
  const headAndHero = html.split('<ul')[0] ?? html;
  assert.ok(!headAndHero.includes('U5b1d1a5'), 'directory header/hero must not promote U5b1d1a5 personal default');
});

test('renderCladePageHtml escapes </script> breakout and HTML injection in clade/label/variants', () => {
  const xssPayload = '</script><script>alert(1)</script><img src=x onerror=alert(1)>';
  const base = ctx.byClade.get('H');
  assert.ok(base);
  const poisoned = structuredClone(base);
  poisoned.clade = xssPayload;
  poisoned.label = xssPayload;
  poisoned.own_variants = [{ name: xssPayload, region: 'Coding', rate_class: 'Slow', position: 1234, weight: 50 }];
  const html = renderCladePageHtml(poisoned, ctx);
  const openCount = (html.match(/<script\b/gi) || []).length;
  const closeCount = (html.match(/<\/script>/gi) || []).length;
  assert.ok(openCount >= 2, `expected >= 2 script blocks, got ${openCount}`);
  assert.equal(openCount, closeCount, 'script open/close tag counts must match');
  assert.equal(html.includes('</script><script>alert(1)'), false, 'unescaped </script> breakout detected');
  assert.equal(html.includes('<img src=x onerror=alert(1)>'), false, 'unescaped <img> injection detected');
});
