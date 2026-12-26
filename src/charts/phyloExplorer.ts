import * as d3 from 'd3';
import type { AtlasData, PhyloNode } from '../types';
import { cladeSlug, normalizeVariantToken } from '../utils/lineage';
import { downloadCsv } from '../utils/researchExport';
import { esc } from '../utils/suite';
import { fmtYear } from './ltt';

type ColorMode = 'branch' | 'era' | 'bottleneck';

function eraColor(tmrca: number | null): string {
  if (tmrca === null) return '#94a3b8';
  if (tmrca <= -50000) return '#7f1d1d';
  if (tmrca <= -20000) return '#9333ea';
  if (tmrca <= -8000) return '#0891b2';
  if (tmrca <= -3500) return '#16a34a';
  if (tmrca <= -1500) return '#d97706';
  return '#2563eb';
}

function bottleneckColor(yrs: number | null): string {
  if (yrs === null) return '#cbd5e1';
  if (yrs >= 20000) return '#7f1d1d';
  if (yrs >= 10000) return '#dc2626';
  if (yrs >= 5000) return '#ea580c';
  if (yrs >= 2000) return '#f59e0b';
  return '#3b82f6';
}

function rateColor(rate: string): string {
  const r = rate.toLowerCase();
  if (r === 'slow') return '#166534';
  if (r === 'medium') return '#92400e';
  if (r === 'fast') return '#991b1b';
  return '#475569';
}

interface HierarchyDatum extends PhyloNode {
  own_weight: number;
}

export interface PhyloExplorerOpts {
  onOpenGeo?: (clade: string) => void;
  onOpenAncient?: (clade: string) => void;
}

export function initPhyloExplorerModule(
  data: AtlasData,
  showTip: (ev: MouseEvent, html: string) => void,
  hideTip: () => void,
  onCompare?: (clade: string) => void,
  opts?: PhyloExplorerOpts,
) {
  const nodes = data.phylogeny.nodes;
  const nodeMap = new Map<string, PhyloNode>(nodes.map((n) => [n.clade, n]));
  const lookupSet = new Set(data.lookup.clades.map((c) => c.clade));
  const majorSet = new Set(data.major_clades.map((m) => m.clade));

  const directChildrenSum = new Map<string, number>();
  const loadedChildrenCount = new Map<string, number>();
  for (const n of nodes) {
    if (n.parent && nodeMap.has(n.parent)) {
      directChildrenSum.set(n.parent, (directChildrenSum.get(n.parent) || 0) + n.testers);
      loadedChildrenCount.set(n.parent, (loadedChildrenCount.get(n.parent) || 0) + 1);
    }
  }

  const hData: HierarchyDatum[] = nodes.map((n) => {
    const childSum = directChildrenSum.get(n.clade) || 0;
    const loadedCh = loadedChildrenCount.get(n.clade) || 0;
    const own = loadedCh === 0 ? Math.max(1, n.testers) : Math.max(0, n.testers - childSum);
    return { ...n, own_weight: own };
  });

  const root = d3
    .stratify<HierarchyDatum>()
    .id((d) => d.clade)
    .parentId((d) => d.parent)(hData)
    .sum((d) => d.own_weight)
    .sort((a, b) => (b.value || 0) - (a.value || 0));

  const partitionRoot = d3.partition<HierarchyDatum>().size([2 * Math.PI, root.height + 1])(root);
  const allPartNodes = partitionRoot.descendants();
  const partByClade = new Map(allPartNodes.map((p) => [p.data.clade, p]));

  let focusNode = partByClade.get('R') || partByClade.get('N') || partByClade.get('L') || partitionRoot;
  let colorMode: ColorMode = 'branch';

  const btnBranch = document.getElementById('phylo-color-branch') as HTMLButtonElement | null;
  const btnEra = document.getElementById('phylo-color-era') as HTMLButtonElement | null;
  const btnBot = document.getElementById('phylo-color-bottleneck') as HTMLButtonElement | null;
  const breadcrumbEl = document.getElementById('phylo-breadcrumb')!;
  const legendEl = document.getElementById('phylo-legend')!;
  const detailEl = document.getElementById('phylo-detail')!;
  const quickZoomEl = document.getElementById('phylo-quick-zoom');

  if (quickZoomEl) {
    const targets = ['L', 'L0', 'L3', 'M', 'N', 'R', 'H', 'U', 'U5', 'U5a', 'U5b', 'K', 'J', 'T', 'V', 'I', 'D', 'A', 'B'];
    quickZoomEl.innerHTML =
      `<span class="muted" style="font-size:0.75rem;">Quick zoom:</span> ` +
      targets
        .filter((t) => partByClade.has(t))
        .map((t) => `<button type="button" class="example-chip" data-zoom="${esc(t)}">${esc(t)}</button>`)
        .join('');
    quickZoomEl.querySelectorAll<HTMLButtonElement>('[data-zoom]').forEach((b) => {
      b.addEventListener('click', () => zoomToClade(b.dataset.zoom!));
    });
  }

  function getFill(n: PhyloNode): string {
    if (colorMode === 'era') return eraColor(n.tmrca_mean);
    if (colorMode === 'bottleneck') return bottleneckColor(n.bottleneck_yrs);
    return n.color;
  }

  function renderLegend() {
    if (colorMode === 'era') {
      legendEl.innerHTML = [
        ['#7f1d1d', '≤50k BCE'], ['#9333ea', '50k–20k BCE'], ['#0891b2', '20k–8k BCE'],
        ['#16a34a', '8k–3.5k BCE'], ['#d97706', '3.5k–1.5k BCE'], ['#2563eb', '1.5k BCE+'],
      ].map(([c, l]) => `<span class="legend-item"><span class="legend-dot" style="background:${c}"></span>${l}</span>`).join('');
    } else if (colorMode === 'bottleneck') {
      legendEl.innerHTML = [
        ['#7f1d1d', '≥20k yr'], ['#dc2626', '10k–20k yr'], ['#ea580c', '5k–10k yr'],
        ['#f59e0b', '2k–5k yr'], ['#3b82f6', '<2k yr'],
      ].map(([c, l]) => `<span class="legend-item"><span class="legend-dot" style="background:${c}"></span>${l}</span>`).join('');
    } else {
      const buckets = data.ancient?.buckets?.length
        ? data.ancient.buckets.slice(0, 12)
        : data.major_clades.slice(0, 12).map((mc) => ({ key: mc.clade, color: mc.color }));
      legendEl.innerHTML = buckets
        .map((b) => `<span class="legend-item"><span class="legend-dot" style="background:${b.color}"></span>${esc(b.key)}</span>`)
        .join('');
    }
  }

  function renderDetail(n: PhyloNode) {
    const varsHtml = n.own_variants.length
      ? `<div style="margin-top:0.55rem;">
          <span class="mini-kicker">Defining Mutations (${n.own_variants.length})</span>
          <div style="display:flex;flex-wrap:wrap;gap:0.35rem;margin-top:0.3rem;">
            ${n.own_variants
              .map(
                (v) =>
                  `<span class="badge-neutral" style="font-family:var(--font-mono);font-size:0.74rem;border-color:${rateColor(v.rate_class)};color:${rateColor(v.rate_class)};" title="${esc(v.region)} · ${esc(v.rate_class)} mutation rate (weight ${v.weight ?? '?'})">${esc(v.name)} <small>${esc(v.region)}/${esc(v.rate_class)}</small></span>`,
              )
              .join('')}
          </div>
        </div>`
      : '';

    const geoTarget = majorSet.has(n.clade) ? n.clade : majorSet.has(n.major_clade) ? n.major_clade : '';
    detailEl.innerHTML = `
      <div class="card-head-row" style="margin-bottom:0.35rem;">
        <h3 style="margin:0;"><code>${esc(n.clade)}</code></h3>
        <span class="badge-neutral">${n.testers.toLocaleString()} testers</span>
      </div>
      <dl class="detail-kv">
        <dt>Parent</dt><dd>${n.parent ? `<code>${esc(n.parent)}</code>` : 'Mitotree Root'}</dd>
        <dt>Formed</dt><dd>${fmtYear(n.formed_mean)}</dd>
        <dt>Shared Ancestor</dt><dd><strong>${fmtYear(n.tmrca_mean)}</strong></dd>
        <dt>Bottleneck</dt><dd>${n.bottleneck_yrs !== null ? `${n.bottleneck_yrs.toLocaleString()} yrs` : '—'}</dd>
        <dt>Path Mutations</dt><dd>${n.coding_count} coding &middot; ${n.hvr_count} HVR &middot; ${n.fast_count} fast / ${n.slow_count} slow</dd>
        <dt>Direct Subclades</dt><dd>${n.child_count}</dd>
      </dl>
      ${varsHtml}
      <div style="margin-top:0.65rem;display:flex;gap:0.45rem;flex-wrap:wrap;">
        ${n.parent ? `<button type="button" id="phylo-zoom-parent" class="btn-secondary">&uarr; Zoom Out</button>` : ''}
        ${n.clade !== 'L' ? '<button type="button" id="phylo-zoom-root" class="btn-ghost">Reset to L</button>' : ''}
        ${lookupSet.has(n.clade) ? `<a class="btn-secondary" href="./clade/${encodeURIComponent(cladeSlug(n.clade))}/">Clade page</a>` : ''}
        ${opts?.onOpenGeo && geoTarget ? `<button type="button" id="phylo-geo-btn" class="btn-secondary">Top Homelands</button>` : ''}
        ${opts?.onOpenAncient ? `<button type="button" id="phylo-ancient-btn" class="btn-secondary">Ancient Burials</button>` : ''}
        ${onCompare ? '<button type="button" id="phylo-compare-btn" class="btn-ghost">Compare MRCA</button>' : ''}
        <a class="btn-ghost" href="${esc(n.discover_url)}" target="_blank" rel="noopener">Discover &nearr;</a>
      </div>
    `;
    document.getElementById('phylo-zoom-parent')?.addEventListener('click', () => { if (n.parent) zoomToClade(n.parent); });
    document.getElementById('phylo-zoom-root')?.addEventListener('click', () => zoomToClade('L'));
    document.getElementById('phylo-geo-btn')?.addEventListener('click', () => { if (geoTarget) opts?.onOpenGeo?.(geoTarget); });
    document.getElementById('phylo-ancient-btn')?.addEventListener('click', () => opts?.onOpenAncient?.(n.clade));
    document.getElementById('phylo-compare-btn')?.addEventListener('click', () => onCompare?.(n.clade));
  }

  function renderBreadcrumb() {
    const chain = focusNode.ancestors().reverse();
    breadcrumbEl.innerHTML = chain
      .map((a, i) =>
        i === chain.length - 1
          ? `<strong><code>${esc(a.data.clade)}</code></strong>`
          : `<button type="button" class="crumb-btn" data-clade="${esc(a.data.clade)}"><code>${esc(a.data.clade)}</code></button>`,
      )
      .join(' &rsaquo; ');
    breadcrumbEl.querySelectorAll<HTMLButtonElement>('.crumb-btn').forEach((b) => {
      b.addEventListener('click', () => zoomToClade(b.dataset.clade!));
    });
  }

  function renderSunburst() {
    const container = document.getElementById('phylo-sunburst')!;
    container.innerHTML = '';
    const size = Math.min(540, Math.max(280, container.clientWidth || 500));
    const R = size / 2 - 8;
    const svg = d3.select(container).append('svg').attr('viewBox', `${-size / 2} ${-size / 2} ${size} ${size}`).style('width', '100%').style('max-width', `${size}px`).style('height', 'auto');

    const maxVisibleDepth = 4;
    const xScale = d3.scaleLinear().domain([focusNode.x0, focusNode.x1]).range([0, 2 * Math.PI]).clamp(true);
    const yScale = d3.scaleSqrt().domain([focusNode.depth, Math.min(root.height + 1, focusNode.depth + maxVisibleDepth + 1)]).range([R * 0.2, R]).clamp(true);

    const visible = allPartNodes.filter(
      (d) =>
        d.depth > focusNode.depth &&
        d.depth <= focusNode.depth + maxVisibleDepth &&
        d.x1 > focusNode.x0 &&
        d.x0 < focusNode.x1 &&
        xScale(d.x1) - xScale(d.x0) > 0.008,
    );

    const arc = d3.arc<typeof focusNode>()
      .startAngle((d) => xScale(d.x0))
      .endAngle((d) => xScale(d.x1))
      .padAngle((d) => Math.min((xScale(d.x1) - xScale(d.x0)) / 2, 0.005))
      .padRadius(R * 0.5)
      .innerRadius((d) => yScale(d.depth))
      .outerRadius((d) => Math.max(yScale(d.depth) + 1, yScale(d.depth + 1) - 1.5));

    svg.selectAll('path.sun-arc')
      .data(visible)
      .join('path')
      .attr('d', arc)
      .attr('fill', (d) => getFill(d.data))
      .attr('fill-opacity', (d) => Math.max(0.55, 0.94 - (d.depth - focusNode.depth) * 0.1))
      .attr('stroke', 'var(--surface)')
      .attr('stroke-width', 0.8)
      .style('cursor', 'pointer')
      .on('mousemove', (ev, d) => {
        showTip(ev, `<strong><code>${esc(d.data.clade)}</code></strong><br/>Testers: <b>${d.data.testers.toLocaleString()}</b><br/>TMRCA: <b>${fmtYear(d.data.tmrca_mean)}</b><br/>Mutations: ${d.data.own_variants.length} own (${d.data.coding_count} coding / ${d.data.hvr_count} HVR on path)`);
      })
      .on('mouseleave', hideTip)
      .on('click', (_, d) => zoomToClade(d.data.clade));

    const labels = visible.filter((d) => xScale(d.x1) - xScale(d.x0) > 0.18 && d.depth <= focusNode.depth + 2);
    svg.selectAll('text.sun-label')
      .data(labels)
      .join('text')
      .attr('transform', (d) => {
        const ang = ((xScale(d.x0) + xScale(d.x1)) / 2) * (180 / Math.PI);
        const rad = (yScale(d.depth) + yScale(d.depth + 1)) / 2;
        return `rotate(${ang - 90}) translate(${rad},0) rotate(${ang < 180 ? 0 : 180})`;
      })
      .attr('dy', '0.35em')
      .attr('text-anchor', 'middle')
      .attr('font-size', 9.5)
      .attr('font-weight', 700)
      .attr('fill', '#fff')
      .style('pointer-events', 'none')
      .text((d) => d.data.clade);

    svg.append('circle').attr('r', R * 0.19).attr('fill', 'var(--surface-alt)').attr('stroke', 'var(--border)').style('cursor', 'pointer').on('click', () => {
      if (focusNode.parent) zoomToClade(focusNode.parent.data.clade);
    });
    svg.append('text').attr('text-anchor', 'middle').attr('dy', '-0.1em').attr('font-size', 13).attr('font-weight', 700).attr('fill', 'var(--ink)').style('pointer-events', 'none').text(focusNode.data.clade);
    svg.append('text').attr('text-anchor', 'middle').attr('dy', '1.25em').attr('font-size', 9.5).attr('fill', 'var(--muted)').style('pointer-events', 'none').text(`${focusNode.data.testers.toLocaleString()}`);
  }

  function renderVariantStability() {
    const wrap = document.getElementById('variant-stability-wrap');
    if (!wrap) return;
    const vs = data.phylogeny.variant_stats;
    const total = Math.max(1, vs.total_own_variants);
    const regions = Object.entries(vs.by_region);
    const rates = Object.entries(vs.by_rate);
    const regColors: Record<string, string> = { Coding: '#1e3a8a', HVR1: '#dc2626', HVR2: '#d97706', HVR3: '#7c3aed', CR: '#0891b2' };
    const rateColors: Record<string, string> = { Slow: '#166534', Medium: '#b45309', Fast: '#b91c1c' };

    const barList = (items: [string, number][], cmap: Record<string, string>) =>
      items
        .map(([k, v]) => {
          const pct = (v / total) * 100;
          return `<div class="stat-bar-row"><span class="stat-bar-lbl"><strong>${esc(k)}</strong></span><span class="stat-bar-track"><i style="width:${Math.max(2, pct)}%;background:${cmap[k] || '#64748b'};"></i></span><span class="stat-bar-val">${v.toLocaleString()} (${pct.toFixed(1)}%)</span></div>`;
        })
        .join('');

    wrap.innerHTML = `
      <div class="grid-2">
        <div>
          <span class="mini-kicker">By Mitochondrial Region (${total.toLocaleString()} defining variants)</span>
          <div style="margin-top:0.45rem;">${barList(regions, regColors)}</div>
        </div>
        <div>
          <span class="mini-kicker">By Mutation Rate Class (Why HVR1 Alone Misleads)</span>
          <div style="margin-top:0.45rem;">${barList(rates, rateColors)}</div>
        </div>
      </div>
      <p class="footnote" style="margin-top:0.65rem;">
        <strong>HVR1 Trap Explained:</strong> Fast control-region mutations (like <code>C16519T</code> and <code>C16189T</code>) flip back and forth independently across unrelated maternal lines. Full Mitochondrial Sequence (FMS) testing reads the slow, stable coding region so matches represent true shared ancestry.
      </p>
    `;
  }

  function renderTables() {
    const sbBody = document.querySelector('#starburst-table tbody');
    if (sbBody) {
      sbBody.innerHTML = data.phylogeny.starbursts
        .map((n) => `<tr class="clickable" data-clade="${esc(n.clade)}"><td><code>${esc(n.clade)}</code></td><td>${fmtYear(n.tmrca_mean)}</td><td><strong>${n.child_count}</strong></td><td>${n.testers.toLocaleString()}</td></tr>`)
        .join('');
      sbBody.querySelectorAll<HTMLTableRowElement>('tr').forEach((tr) => tr.addEventListener('click', () => zoomToClade(tr.dataset.clade!)));
    }
    const btBody = document.querySelector('#bottleneck-table tbody');
    if (btBody) {
      btBody.innerHTML = data.phylogeny.bottlenecks
        .map((n) => `<tr class="clickable" data-clade="${esc(n.clade)}"><td><code>${esc(n.clade)}</code></td><td>${fmtYear(n.formed_mean)} &rarr; ${fmtYear(n.tmrca_mean)}</td><td><strong>${(n.bottleneck_yrs ?? 0).toLocaleString()} yrs</strong></td><td>${n.testers.toLocaleString()}</td></tr>`)
        .join('');
      btBody.querySelectorAll<HTMLTableRowElement>('tr').forEach((tr) => tr.addEventListener('click', () => zoomToClade(tr.dataset.clade!)));
    }
  }

  function renderScatter() {
    const el = document.getElementById('phylo-scatter');
    if (!el) return;
    el.innerHTML = '';
    const pts = nodes.filter((n) => n.bottleneck_yrs !== null && n.bottleneck_yrs >= 200 && n.testers >= 20 && n.parent !== null);
    if (!pts.length) return;
    const W = Math.max(300, el.clientWidth || 440);
    const H = 225;
    const m = { top: 14, right: 20, bottom: 34, left: 50 };
    const x = d3.scaleLinear().domain([0, (d3.max(pts, (d) => d.bottleneck_yrs ?? 0) || 10000) * 1.06]).nice().range([m.left, W - m.right]);
    const y = d3.scaleLog().domain([Math.max(10, (d3.min(pts, (d) => d.testers) || 10) * 0.6), (d3.max(pts, (d) => d.testers) || 100000) * 1.6]).range([H - m.bottom, m.top]);
    const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).style('width', '100%').style('height', 'auto');

    svg.append('g').attr('transform', `translate(0,${H - m.bottom})`).call(d3.axisBottom(x).ticks(5).tickFormat((d) => `${Math.round(Number(d) / 1000)}k`)).call((g) => g.selectAll('text').attr('fill', 'var(--muted, #64748b)').attr('font-size', 10));
    svg.append('g').attr('transform', `translate(${m.left},0)`).call(d3.axisLeft(y).ticks(4, '~s')).call((g) => g.selectAll('text').attr('fill', 'var(--muted, #64748b)').attr('font-size', 10));
    svg.append('text').attr('x', (m.left + W - m.right) / 2).attr('y', H - 4).attr('text-anchor', 'middle').attr('font-size', 10).attr('fill', 'var(--muted, #64748b)').text('Bottleneck span (years)');

    svg.selectAll('circle.sc')
      .data(pts)
      .join('circle')
      .attr('cx', (d) => x(d.bottleneck_yrs ?? 0))
      .attr('cy', (d) => y(d.testers))
      .attr('r', (d) => (d.clade === focusNode.data.clade ? 6.2 : 3.8))
      .attr('fill', (d) => d.color)
      .attr('fill-opacity', 0.8)
      .attr('stroke', (d) => (d.clade === focusNode.data.clade ? 'var(--ink)' : 'var(--surface)'))
      .attr('stroke-width', (d) => (d.clade === focusNode.data.clade ? 1.8 : 0.7))
      .style('cursor', 'pointer')
      .on('mousemove', (ev, d) => {
        showTip(ev, `<strong><code>${esc(d.clade)}</code></strong><br/>Bottleneck: <b>${(d.bottleneck_yrs ?? 0).toLocaleString()} yrs</b><br/>Testers: <b>${d.testers.toLocaleString()}</b><br/>${fmtYear(d.formed_mean)} &rarr; ${fmtYear(d.tmrca_mean)}`);
      })
      .on('mouseleave', hideTip)
      .on('click', (_, d) => zoomToClade(d.clade));

    const labelSet = new Set(['L1b', 'L2c', 'A', 'U7', 'U8a', 'L0d', 'U5', 'H']);
    svg.selectAll('text.slbl')
      .data(pts.filter((p) => labelSet.has(p.clade)))
      .join('text')
      .attr('x', (d) => Math.min(W - m.right - 2, x(d.bottleneck_yrs ?? 0) + 6))
      .attr('y', (d) => y(d.testers) + 3)
      .attr('font-size', 9.5)
      .attr('font-weight', 700)
      .attr('fill', 'var(--ink)')
      .style('pointer-events', 'none')
      .text((d) => d.clade);
  }

  function initVariantChecker() {
    const input = document.getElementById('variant-search-input') as HTMLInputElement | null;
    const out = document.getElementById('variant-search-results');
    if (!input || !out) return;

    const index: { variant: string; norm: string; region: string; rate: string; weight: number | null; clade: string; testers: number }[] = [];
    for (const n of nodes) {
      for (const v of n.own_variants) {
        index.push({
          variant: v.name,
          norm: normalizeVariantToken(v.name),
          region: v.region,
          rate: v.rate_class,
          weight: v.weight,
          clade: n.clade,
          testers: n.testers,
        });
      }
    }

    const INITIAL_PROMPT = `<p class="small-note">Enter a defining mtDNA mutation (e.g. <code>A12308G</code>, <code>G2706A</code>, <code>C16519T</code>, <code>A263G!</code>) or click an example chip above to check <strong>Coding vs. HVR</strong> stability and recurrent back-mutations (<code>!</code>/<code>!!</code>).</p>`;

    const renderMatches = (raw: string) => {
      const qRaw = raw.trim().toLowerCase();
      const qNorm = normalizeVariantToken(raw);
      if (!qRaw && !qNorm) { out.innerHTML = INITIAL_PROMPT; return; }
      const hits = index
        .filter((x) =>
          (qNorm && (x.norm.includes(qNorm) || x.norm === qNorm)) ||
          x.variant.toLowerCase().includes(qRaw) ||
          x.clade.toLowerCase() === qRaw,
        )
        .sort((a, b) => {
          const aExact = a.norm === qNorm ? 0 : 1;
          const bExact = b.norm === qNorm ? 0 : 1;
          return aExact - bExact || b.testers - a.testers;
        })
        .slice(0, 12);
      if (!hits.length) {
        out.innerHTML = `<p class="small-note">No defining mutation matching <code>${esc(raw)}</code> found in the ${nodes.length} loaded clades.</p>`;
        return;
      }
      out.innerHTML = hits
        .map((h) => {
          const isBack = h.variant.includes('!');
          const isDoubleBack = h.variant.includes('!!');
          const isFast = h.rate.toLowerCase() === 'fast';
          const badge = isBack || isFast
            ? `<span class="badge-warn">${isDoubleBack ? 'Double back-mutation !!' : isBack ? 'Back-mutation !' : 'Fast / recurrent trap!'} (${esc(h.rate)})</span>`
            : `<span class="badge-neutral" style="border-color:${rateColor(h.rate)};color:${rateColor(h.rate)};">${esc(h.rate)}</span>`;
          const cladeLink = lookupSet.has(h.clade)
            ? `<a class="btn-ghost" style="padding:0.12rem 0.45rem;font-size:0.74rem;" href="./clade/${encodeURIComponent(cladeSlug(h.clade))}/">Clade page</a>`
            : '';
          const cmpBtn = onCompare
            ? `<button type="button" class="btn-ghost" style="padding:0.12rem 0.45rem;font-size:0.74rem;" data-cmp-var="${esc(h.clade)}">Compare MRCA</button>`
            : '';
          return `<div class="var-hit-row"><button type="button" class="crumb-btn" data-zoom-var="${esc(h.clade)}"><code>${esc(h.clade)}</code></button> &middot; <code>${esc(h.variant)}</code> <span class="muted">(${esc(h.region)}${h.weight !== null ? `, wt ${h.weight}` : ''})</span> ${badge} <span class="muted">${h.testers.toLocaleString()} kits</span> ${cladeLink} ${cmpBtn}</div>`;
        })
        .join('');
      out.querySelectorAll<HTMLButtonElement>('[data-zoom-var]').forEach((b) => {
        b.addEventListener('click', () => zoomToClade(b.dataset.zoomVar!));
      });
      out.querySelectorAll<HTMLButtonElement>('[data-cmp-var]').forEach((b) => {
        b.addEventListener('click', () => onCompare?.(b.dataset.cmpVar!));
      });
    };

    out.innerHTML = INITIAL_PROMPT;
    input.addEventListener('input', () => renderMatches(input.value));
    document.querySelectorAll<HTMLButtonElement>('.var-try').forEach((b) => {
      b.addEventListener('click', () => {
        input.value = b.dataset.var || '';
        renderMatches(input.value);
      });
    });
  }

  function zoomToClade(clade: string): boolean {
    const hit = partByClade.get(clade);
    if (!hit) return false;
    focusNode = hit;
    renderBreadcrumb();
    renderSunburst();
    renderDetail(hit.data);
    renderScatter();
    return true;
  }

  function setColor(c: ColorMode) {
    colorMode = c;
    btnBranch?.classList.toggle('active', c === 'branch');
    btnEra?.classList.toggle('active', c === 'era');
    btnBot?.classList.toggle('active', c === 'bottleneck');
    renderLegend();
    renderSunburst();
  }

  btnBranch?.addEventListener('click', () => setColor('branch'));
  btnEra?.addEventListener('click', () => setColor('era'));
  btnBot?.addEventListener('click', () => setColor('bottleneck'));

  document.getElementById('export-phylo-csv')?.addEventListener('click', () => {
    downloadCsv(
      'mtdna-world-phylogeny.csv',
      [
        'Clade',
        'Parent',
        'Depth',
        'MajorClade',
        'Testers',
        'FormedMean',
        'TmrcaMean',
        'BottleneckYrs',
        'ChildCount',
        'CodingCount',
        'HvrCount',
        'FastCount',
        'SlowCount',
        'OwnVariants',
      ],
      nodes.map((n) => [
        n.clade,
        n.parent ?? '',
        n.depth,
        n.major_clade,
        n.testers,
        n.formed_mean ?? '',
        n.tmrca_mean ?? '',
        n.bottleneck_yrs ?? '',
        n.child_count,
        n.coding_count,
        n.hvr_count,
        n.fast_count,
        n.slow_count,
        n.own_variants.map((v) => `${v.name}(${v.region}/${v.rate_class})`).join('; '),
      ]),
    );
  });

  renderLegend();
  renderBreadcrumb();
  renderSunburst();
  renderDetail(focusNode.data);
  renderScatter();
  renderVariantStability();
  initVariantChecker();
  renderTables();

  return {
    zoomToClade,
    refreshLegend: renderLegend,
    render: () => { renderSunburst(); renderScatter(); },
  };
}
