/**
 * Generates upgraded static HTML pages (dist/clade/<slug>/index.html), interactive
 * searchable/sortable/filterable A–Z Directory (dist/clade/index.html), and dist/sitemap.xml
 * for every mtDNA haplogroup in mtdna-world-atlas. Includes Soft Dusk toggle & hits.sh badge.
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

// Zero slug collisions check
const slugToClade = new Map<string, string>();
for (const c of data.lookup.clades) {
  const s = cladeSlug(c.clade);
  const prev = slugToClade.get(s);
  if (prev && prev !== c.clade) throw new Error(`Slug collision: "${prev}" and "${c.clade}" -> "${s}"`);
  slugToClade.set(s, c.clade);
}

const CSS = `
:root{--bg:#faf8f4;--surface:#fff;--ink:#0f172a;--muted:#475569;--border:#cbd5e1;--accent:#1d4ed8;--chip:#f1f5f9}
html[data-theme="dusk"]{--bg:#0f172a;--surface:#1e293b;--ink:#e2e8f0;--muted:#94a3b8;--border:#334155;--accent:#93c5fd;--chip:#0f172a}
body{margin:0;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;background:var(--bg);color:var(--ink);line-height:1.55}
header{background:#0f172a;color:#fff;padding:1.25rem 1.5rem}
header a{color:#93c5fd;text-decoration:none}
.hdr-row{max-width:980px;margin:0 auto;display:flex;justify-content:space-between;align-items:flex-start;gap:1rem;flex-wrap:wrap}
.theme-btn{background:rgba(255,255,255,.12);color:#fff;border:1px solid rgba(255,255,255,.25);border-radius:6px;padding:.35rem .7rem;cursor:pointer;font-size:.82rem}
main{max-width:980px;margin:0 auto;padding:1.5rem}
h1{font-family:Georgia,serif;margin:0.25rem 0}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:0.75rem;margin:1rem 0}
.kpi{background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:0.75rem 1rem}
.kpi span{display:block;font-size:0.72rem;text-transform:uppercase;color:var(--muted);letter-spacing:.05em}
.kpi strong{font-size:1.25rem}
.card{background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:1rem 1.25rem;margin:1rem 0}
code{background:var(--chip);padding:0.1rem 0.3rem;border-radius:4px;font-size:0.9em}
.pill{display:inline-block;padding:0.22rem 0.55rem;border:1px solid var(--border);border-radius:99px;font-size:0.8rem;margin:0.18rem;text-decoration:none;color:var(--ink);background:var(--surface);cursor:pointer}
.pill:hover,.pill.active{border-color:var(--accent);color:var(--accent)}
.chip-warn{background:#fffbeb;border-color:#f59e0b;color:#92400e}
html[data-theme="dusk"] .chip-warn{background:#2c2416;border-color:#78561e;color:#f3c979}
.controls{display:flex;flex-wrap:wrap;gap:0.5rem;align-items:center;margin-bottom:0.75rem}
.controls input,.controls select{padding:0.42rem 0.65rem;border:1px solid var(--border);border-radius:6px;background:var(--surface);color:var(--ink);font-size:0.9rem}
table{width:100%;border-collapse:collapse;font-size:0.88rem}
th,td{padding:0.45rem 0.6rem;border-bottom:1px solid var(--border);text-align:left}
a{color:var(--accent)}
footer{max-width:980px;margin:2rem auto;padding:1rem 1.5rem;font-size:0.8rem;color:var(--muted);border-top:1px solid var(--border);display:flex;justify-content:space-between;flex-wrap:wrap;gap:0.75rem;align-items:center}
.table-scroll{overflow-x:auto}
`;

const THEME_JS = `
(function(){
  const k='mtdna-atlas-theme',b=document.getElementById('dusk-btn');
  function apply(t){ if(t==='dusk'){document.documentElement.setAttribute('data-theme','dusk');if(b)b.textContent='☀ Paper';}else{document.documentElement.removeAttribute('data-theme');if(b)b.textContent='◐ Dusk';} try{localStorage.setItem(k,t);}catch{} }
  try{apply(localStorage.getItem(k)==='dusk'?'dusk':'paper');}catch{}
  if(b)b.addEventListener('click',()=>apply(document.documentElement.getAttribute('data-theme')==='dusk'?'paper':'dusk'));
})();
`;

const HITS_BADGE = `<a href="https://hits.sh/davrock.github.io/mtdna-world-atlas/" target="_blank" rel="noopener"><img src="https://hits.sh/davrock.github.io/mtdna-world-atlas.svg?style=flat-square&amp;label=Visits&amp;color=7c3aed&amp;labelColor=0f172a" alt="Page visits" height="20" /></a>`;

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'clade.css'), CSS);

const sitemapUrls: string[] = [`${SITE}/`, `${SITE}/poster.html`, `${SITE}/clade/`];
const indexItems: { clade: string; slug: string; group: string; testers: number; tmrca: number | null; formed: number | null }[] = [];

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
  indexItems.push({ clade: c.clade, slug, group: c.major_clade, testers: c.testers, tmrca: c.tmrca_mean, formed: c.formed_mean });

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
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='6' fill='%230f172a'/%3E%3Ccircle cx='16' cy='16' r='9' fill='none' stroke='%23f472b6' stroke-width='2.6'/%3E%3Ccircle cx='16' cy='16' r='5.2' fill='none' stroke='%2393c5fd' stroke-width='1.6' stroke-dasharray='4 2'/%3E%3C/svg%3E" />
<meta name="description" content="Explore mtDNA haplogroup ${esc(c.clade)}: ${c.testers.toLocaleString()} mtFull Sequence testers, shared maternal ancestor ~${esc(fmtYr(c.tmrca_mean))}, defining mutations, and ancient genomes." />
<link rel="canonical" href="${esc(canon)}" />
<link rel="stylesheet" href="../clade.css" />
<script type="application/ld+json">${jsonLd}</script>
</head>
<body>
<header>
  <div class="hdr-row">
    <div>
      <div><a href="../../">&larr; World mtDNA Atlas</a> &middot; <a href="https://davrock.github.io/ireland-mtdna-atlas/">Ireland mtDNA</a> &middot; <a href="https://davrock.github.io/u5-mtdna-atlas/">U5 &amp; U5b1d1a5</a> &middot; <a href="../">A–Z Directory</a> &middot; <a href="https://davrock.github.io/ydna-world-atlas/">Y-DNA Suite &nearr;</a></div>
      <h1>mtDNA Haplogroup ${esc(c.clade)}</h1>
      <p style="margin:0;color:#cbd5e1;">${esc(featured?.region_tag || `Within ${featured?.label || 'Mitotree L'}`)}</p>
    </div>
    <button type="button" class="theme-btn" id="dusk-btn">&#9680; Dusk</button>
  </div>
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
  ${ownVars.length ? `<section class="card"><h2>Defining Mutations (${ownVars.length})</h2><p>${ownVars.map((v) => {
    const isWarn = v.rate_class === 'Fast' || v.region.startsWith('HVR') || v.name.includes('!');
    return `<span class="pill${isWarn ? ' chip-warn' : ''}"><code>${esc(v.name)}</code> ${esc(v.region)}/${esc(v.rate_class)}${v.name.includes('!') ? ' (back-mutation)' : ''}</span>`;
  }).join(' ')}</p></section>` : ''}
  ${featured ? `<section class="card"><h2>Top Homelands (${esc(featured.clade)} tested share${featured.clade !== c.clade ? ', parent clade' : ''})</h2><div class="table-scroll"><table><thead><tr><th>Country</th><th>Share %</th><th>Kits</th><th>Est. Living Carriers (1.0&times; pop.)</th></tr></thead><tbody>${featured.countries.filter((r) => !r.is_diaspora && r.count > 0).slice(0, 8).map((r) => `<tr><td>${esc(r.country)}</td><td>${(r.prevalence_pct ?? 0).toFixed(2)}%</td><td>${r.count.toLocaleString()}</td><td>${r.est_living_carriers ? `~${r.est_living_carriers.toLocaleString()}` : '—'}</td></tr>`).join('')}</tbody></table></div></section>` : ''}
  ${nearest ? `<section class="card"><h2>Closest Ancient Burials (sharing <code>${esc(nearest.shared)}</code>)</h2><div class="table-scroll"><table><thead><tr><th>Burial</th><th>Date</th><th>mtDNA</th><th>Country</th></tr></thead><tbody>${nearest.samples.map((b) => `<tr><td>${esc(b.name)}</td><td>${esc(fmtYr(b.year_mean))}</td><td><code>${esc(b.haplogroup)}</code></td><td>${esc(b.country || '—')}</td></tr>`).join('')}</tbody></table></div></section>` : ''}
  ${children.length ? `<section class="card"><h2>Child Subclades</h2><p>${children.map((ch) => `<a class="pill" href="../${encodeURIComponent(cladeSlug(ch.clade))}/">${esc(ch.clade)} (${ch.testers.toLocaleString()})</a>`).join(' ')}</p></section>` : ''}
  <section class="card">
    <a class="pill" href="../../?clade=${encodeURIComponent(c.clade)}">Open in Interactive Atlas</a>
    <a class="pill" href="../../?tab=compare&amp;a=${encodeURIComponent(c.clade)}">Compare MRCA</a>
    <a class="pill" href="https://discover.familytreedna.com/mtdna/${encodeURIComponent(c.clade)}/story" target="_blank" rel="noopener">FTDNA Discover &nearr;</a>
    <a class="pill" href="https://www.yfull.com/mtree/${encodeURIComponent(c.clade)}/" target="_blank" rel="noopener">YFull MTree &nearr;</a>
  </section>
</main>
<footer>
  <span>World mtDNA Atlas &middot; ${esc(data.meta.tree_name)} (${esc(day)}) &middot; Zero PII (EU GDPR-clean).</span>
  ${HITS_BADGE}
</footer>
<script>${THEME_JS}</script>
</body>
</html>`;

  const dir = join(OUT, slug);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'index.html'), html);
}

// Upgraded interactive searchable/sortable/filterable A–Z Directory
indexItems.sort((a, b) => b.testers - a.testers);
const groups = Array.from(new Set(indexItems.map((i) => i.group))).sort();
const dirJson = JSON.stringify(indexItems).replace(/</g, '\\u003c');
const dirHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" />
<title>mtDNA Haplogroup Directory (${indexItems.length}) — World mtDNA Atlas</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='6' fill='%230f172a'/%3E%3Ccircle cx='16' cy='16' r='9' fill='none' stroke='%23f472b6' stroke-width='2.6'/%3E%3Ccircle cx='16' cy='16' r='5.2' fill='none' stroke='%2393c5fd' stroke-width='1.6' stroke-dasharray='4 2'/%3E%3C/svg%3E" />
<link rel="canonical" href="${SITE}/clade/" />
<link rel="stylesheet" href="./clade.css" />
</head>
<body>
<header>
  <div class="hdr-row">
    <div>
      <div><a href="../">&larr; World mtDNA Atlas</a> &middot; <a href="https://davrock.github.io/ireland-mtdna-atlas/">Ireland mtDNA</a> &middot; <a href="https://davrock.github.io/u5-mtdna-atlas/">U5 &amp; U5b1d1a5</a> &middot; <a href="../poster.html">1-Page Poster</a> &middot; <a href="https://davrock.github.io/ydna-world-atlas/">Y-DNA Suite &nearr;</a></div>
      <h1>mtDNA Haplogroup Directory (${indexItems.length})</h1>
    </div>
    <button type="button" class="theme-btn" id="dusk-btn">&#9680; Dusk</button>
  </div>
</header>
<main>
  <section class="card">
    <div class="controls">
      <input type="search" id="dir-q" placeholder="Filter clade (e.g. U5, H1, L0)..." style="flex:1 1 200px;" />
      <select id="dir-grp"><option value="">All macro groups</option>${groups.map((g) => `<option value="${esc(g)}">${esc(g)}</option>`).join('')}</select>
      <select id="dir-sort">
        <option value="testers">Sort: Most tested</option>
        <option value="oldest">Sort: Oldest TMRCA</option>
        <option value="youngest">Sort: Youngest TMRCA</option>
        <option value="alpha">Sort: A–Z</option>
      </select>
      <button type="button" class="pill" id="dir-csv">Export CSV</button>
      <span id="dir-count" style="font-size:.82rem;color:var(--muted);"></span>
    </div>
    <div class="table-scroll">
      <table>
        <thead><tr><th>Haplogroup</th><th>Group</th><th>Testers</th><th>TMRCA</th><th>Links</th></tr></thead>
        <tbody id="dir-body"></tbody>
      </table>
    </div>
  </section>
</main>
<footer>
  <span>World mtDNA Atlas &middot; ${esc(data.meta.tree_name)} (${esc(day)}) &middot; EU GDPR-clean.</span>
  ${HITS_BADGE}
</footer>
<script>${THEME_JS}</script>
<script>
const ITEMS = ${dirJson};
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmtY = y => y==null?'—':y<0?Math.abs(Math.round(y)).toLocaleString()+' BCE':Math.round(y)+' CE';
const qEl = document.getElementById('dir-q'), gEl = document.getElementById('dir-grp'), sEl = document.getElementById('dir-sort'), body = document.getElementById('dir-body'), cnt = document.getElementById('dir-count');
let cur = [];
function draw(){
  const q = qEl.value.trim().toLowerCase(), g = gEl.value, s = sEl.value;
  cur = ITEMS.filter(x => (!q || x.clade.toLowerCase().includes(q)) && (!g || x.group === g));
  cur.sort((a,b) => s==='alpha'?a.clade.localeCompare(b.clade):s==='oldest'?(a.tmrca??99999)-(b.tmrca??99999):s==='youngest'?(b.tmrca??-999999)-(a.tmrca??-999999):b.testers-a.testers);
  cnt.textContent = cur.length + ' shown';
  body.innerHTML = cur.map(x => '<tr><td><a href="./'+encodeURIComponent(x.slug)+'/"><strong>'+esc(x.clade)+'</strong></a></td><td>'+esc(x.group)+'</td><td>'+x.testers.toLocaleString()+'</td><td>'+fmtY(x.tmrca)+'</td><td><a href="../?tab=compare&amp;a='+encodeURIComponent(x.clade)+'">Compare MRCA</a></td></tr>').join('');
}
qEl.addEventListener('input', draw); gEl.addEventListener('change', draw); sEl.addEventListener('change', draw);
document.getElementById('dir-csv').addEventListener('click', () => {
  const safe = v => { const s = String(v??''); const f = /^[=+\\-@\\t\\r]/.test(s)?"'"+s:s; return /[",\\r\\n]/.test(f)?'"'+f.replace(/"/g,'""')+'"':f; };
  const csv = ['Clade,Group,Testers,Formed,TMRCA', ...cur.map(x => [x.clade,x.group,x.testers,x.formed??'',x.tmrca??''].map(safe).join(','))].join('\\r\\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv],{type:'text/csv'})); a.download = 'mtdna-world-directory.csv'; a.click();
});
draw();
</script>
</body>
</html>`;
writeFileSync(join(OUT, 'index.html'), dirHtml);

const smXml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapUrls.map((u) => `  <url><loc>${esc(u)}</loc></url>`).join('\n')}\n</urlset>\n`;
writeFileSync(join('dist', 'sitemap.xml'), smXml);
console.log(`Wrote ${indexItems.length} mtDNA clade pages, interactive A-Z directory, clade.css, and sitemap.xml (${sitemapUrls.length} URLs)`);
