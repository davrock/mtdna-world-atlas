/**
 * Generates static HTML pages (dist/clade/<slug>/index.html), A–Z directory (dist/clade/index.html),
 * and dist/sitemap.xml for every mtDNA haplogroup in mtdna-world-atlas.
 * Enforces unique URL-safe slugs (cladeSlug) and strict HTML escaping (XSS-safe).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AtlasData, MajorClade, PhyloNode } from '../src/types.ts';
import { buildFullPaths, cladeSlug, findNearestBurials } from '../src/utils/lineage.ts';

const SITE = 'https://davrock.github.io/mtdna-world-atlas';
const OUT = join('dist', 'clade');

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] || ch);
}

function fmtYr(y: number | null | undefined): string {
  if (y === null || y === undefined) return 'undated';
  return y < 0 ? `${Math.abs(Math.round(y)).toLocaleString()} BCE` : `${Math.round(y).toLocaleString()} CE`;
}

const data = JSON.parse(readFileSync('public/data/mtdna-world-atlas.json', 'utf8')) as AtlasData;
const day = data.meta.generated_at_utc.slice(0, 10);
const phyloMap = new Map<string, PhyloNode>(data.phylogeny.nodes.map((n) => [n.clade, n]));
const majorMap = new Map<string, MajorClade>(data.major_clades.map((m) => [m.clade, m]));
const fullPaths = buildFullPaths(data.lookup.clades, 'L');
const allAnc = [...data.ancient.geocoded, ...data.ancient.pending_coords];

// Verify zero slug collisions
const slugToClade = new Map<string, string>();
for (const c of data.lookup.clades) {
  const s = cladeSlug(c.clade);
  const prev = slugToClade.get(s);
  if (prev && prev !== c.clade) {
    throw new Error(`Slug collision: "${prev}" and "${c.clade}" both map to "${s}"`);
  }
  slugToClade.set(s, c.clade);
}

const CSS = `
body{margin:0;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;background:#faf8f4;color:#0f172a;line-height:1.55}
header{background:#0f172a;color:#fff;padding:1.25rem 1.5rem}
header a{color:#93c5fd;text-decoration:none}
main{max-width:960px;margin:0 auto;padding:1.5rem}
h1{font-family:Georgia,serif;margin:0.25rem 0}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:0.75rem;margin:1rem 0}
.kpi{background:#fff;border:1px solid #cbd5e1;border-radius:8px;padding:0.75rem 1rem}
.kpi span{display:block;font-size:0.72rem;text-transform:uppercase;color:#64748b;letter-spacing:.05em}
.kpi strong{font-size:1.25rem}
.card{background:#fff;border:1px solid #cbd5e1;border-radius:10px;padding:1rem 1.25rem;margin:1rem 0}
code{background:#f1f5f9;padding:0.1rem 0.3rem;border-radius:4px;font-size:0.9em}
.pill{display:inline-block;padding:0.2rem 0.5rem;border:1px solid #cbd5e1;border-radius:99px;font-size:0.8rem;margin:0.2rem;text-decoration:none;color:#0f172a;background:#fff}
table{width:100%;border-collapse:collapse;font-size:0.9rem}
th,td{padding:0.4rem 0.6rem;border-bottom:1px solid #e2e8f0;text-align:left}
footer{max-width:960px;margin:2rem auto;padding:1rem 1.5rem;font-size:0.8rem;color:#475569;border-top:1px solid #e2e8f0}
`;

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'clade.css'), CSS);

const sitemapUrls: string[] = [`${SITE}/`, `${SITE}/poster.html`, `${SITE}/clade/`];
const indexItems: { clade: string; slug: string; testers: number; tmrca: number | null }[] = [];

for (const c of data.lookup.clades) {
  const slug = cladeSlug(c.clade);
  const path = fullPaths.get(c.clade) ?? [c.clade];
  const node = phyloMap.get(c.clade);
  let featured = majorMap.get(c.clade);
  if (!featured) {
    for (let i = path.length - 1; i >= 0; i--) {
      if (majorMap.has(path[i])) { featured = majorMap.get(path[i]); break; }
    }
  }
  const nearest = findNearestBurials(path, allAnc, (k) => fullPaths.get(k), 6);
  const ownVars = node?.own_variants ?? [];
  const children = data.lookup.clades.filter((x) => x.parent === c.clade).slice(0, 40);
  const canon = `${SITE}/clade/${encodeURIComponent(slug)}/`;
  sitemapUrls.push(canon);
  indexItems.push({ clade: c.clade, slug, testers: c.testers, tmrca: c.tmrca_mean });

  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'DefinedTerm',
    name: `mtDNA Haplogroup ${c.clade}`,
    description: `Maternal lineage ${c.clade} (${c.testers.toLocaleString()} mtFull Sequence testers, TMRCA ${fmtYr(c.tmrca_mean)})`,
    url: canon,
  }).replace(/</g, '\\u003c');

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>mtDNA ${esc(c.clade)} — Age, Homelands, Mutations &amp; Ancient DNA</title>
<meta name="description" content="Explore mtDNA haplogroup ${esc(c.clade)}: ${c.testers.toLocaleString()} mtFull Sequence testers, shared maternal ancestor ~${esc(fmtYr(c.tmrca_mean))}, defining mutations, and ancient genomes." />
<link rel="canonical" href="${esc(canon)}" />
<link rel="stylesheet" href="../clade.css" />
<script type="application/ld+json">${jsonLd}</script>
</head>
<body>
<header>
  <div><a href="../../">&larr; World mtDNA Atlas</a> &middot; <a href="../">A–Z Directory</a></div>
  <h1>mtDNA Haplogroup ${esc(c.clade)}</h1>
  <p style="margin:0;color:#cbd5e1;">${esc(featured?.region_tag || `Within ${featured?.label || 'Mitotree L'}`)}</p>
</header>
<main>
  <div class="kpis">
    <div class="kpi"><span>mtFull Testers</span><strong>${c.testers.toLocaleString()}</strong></div>
    <div class="kpi"><span>Split From Parent</span><strong>${esc(fmtYr(c.formed_mean))}</strong></div>
    <div class="kpi"><span>Shared Ancestor</span><strong>${esc(fmtYr(c.tmrca_mean))}</strong></div>
    <div class="kpi"><span>Direct Subclades</span><strong>${node?.child_count ?? children.length}</strong></div>
  </div>
  <section class="card">
    <h2>Maternal Lineage Path</h2>
    <p>${path.map((p) => `<a class="pill" href="../${encodeURIComponent(cladeSlug(p))}/">${esc(p)}</a>`).join(' &rsaquo; ')}</p>
  </section>
  ${ownVars.length ? `<section class="card"><h2>Defining Mutations (${ownVars.length})</h2><p>${ownVars.map((v) => `<span class="pill"><code>${esc(v.name)}</code> ${esc(v.region)}/${esc(v.rate_class)}</span>`).join(' ')}</p></section>` : ''}
  ${featured ? `<section class="card"><h2>Top Homelands (${esc(featured.clade)} tested share${featured.clade !== c.clade ? ', parent clade' : ''})</h2><table><thead><tr><th>Country</th><th>Share %</th><th>Kits</th><th>Est. Living Carriers</th></tr></thead><tbody>${featured.countries.filter((r) => !r.is_diaspora && r.count > 0).slice(0, 8).map((r) => `<tr><td>${esc(r.country)}</td><td>${(r.prevalence_pct ?? 0).toFixed(2)}%</td><td>${r.count.toLocaleString()}</td><td>${r.est_living_carriers ? `~${r.est_living_carriers.toLocaleString()}` : '—'}</td></tr>`).join('')}</tbody></table></section>` : ''}
  ${nearest ? `<section class="card"><h2>Closest Ancient Burials (sharing <code>${esc(nearest.shared)}</code>)</h2><table><thead><tr><th>Burial</th><th>Date</th><th>mtDNA</th><th>Country</th></tr></thead><tbody>${nearest.samples.map((b) => `<tr><td>${esc(b.name)}</td><td>${esc(fmtYr(b.year_mean))}</td><td><code>${esc(b.haplogroup)}</code></td><td>${esc(b.country || '—')}</td></tr>`).join('')}</tbody></table></section>` : ''}
  ${children.length ? `<section class="card"><h2>Child Subclades</h2><p>${children.map((ch) => `<a class="pill" href="../${encodeURIComponent(cladeSlug(ch.clade))}/">${esc(ch.clade)} (${ch.testers.toLocaleString()})</a>`).join(' ')}</p></section>` : ''}
  <section class="card">
    <a class="pill" href="../../?clade=${encodeURIComponent(c.clade)}">Open in Interactive Atlas</a>
    <a class="pill" href="https://discover.familytreedna.com/mtdna/${encodeURIComponent(c.clade)}/story" target="_blank" rel="noopener">FTDNA Discover &nearr;</a>
    <a class="pill" href="https://www.yfull.com/mtree/${encodeURIComponent(c.clade)}/" target="_blank" rel="noopener">YFull MTree &nearr;</a>
  </section>
</main>
<footer>World mtDNA Atlas &middot; ${esc(data.meta.tree_name)} (${esc(day)}) &middot; Aggregate public counts only — zero PII (EU GDPR-clean).</footer>
</body>
</html>`;

  const dir = join(OUT, slug);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'index.html'), html);
}

// A–Z Directory page
indexItems.sort((a, b) => a.clade.localeCompare(b.clade));
const dirHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" />
<title>mtDNA Haplogroup A–Z Directory — World mtDNA Atlas</title>
<link rel="canonical" href="${SITE}/clade/" />
<link rel="stylesheet" href="./clade.css" />
</head>
<body>
<header><div><a href="../">&larr; World mtDNA Atlas</a></div><h1>mtDNA Haplogroup A–Z Directory (${indexItems.length})</h1></header>
<main><section class="card">${indexItems.map((i) => `<a class="pill" href="./${encodeURIComponent(i.slug)}/">${esc(i.clade)} (${i.testers.toLocaleString()})</a>`).join(' ')}</section></main>
<footer>World mtDNA Atlas &middot; ${esc(data.meta.tree_name)} (${esc(day)}) · EU GDPR-clean.</footer>
</body>
</html>`;
writeFileSync(join(OUT, 'index.html'), dirHtml);

const smXml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapUrls.map((u) => `  <url><loc>${esc(u)}</loc></url>`).join('\n')}\n</urlset>\n`;
writeFileSync(join('dist', 'sitemap.xml'), smXml);
console.log(`Wrote ${indexItems.length} mtDNA clade pages, clade.css, A-Z index, and sitemap.xml (${sitemapUrls.length} URLs)`);
