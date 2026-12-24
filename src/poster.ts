import * as d3 from 'd3';
import { feature } from 'topojson-client';
import countriesAtlas from 'world-atlas/countries-110m.json';
import type { AtlasData } from './types';
import { fmtYear } from './charts/ltt';

async function renderPoster() {
  const base = (await fetch('./data/mtdna-world-atlas.core.json').then((r) => r.json())) as Omit<AtlasData, 'ancient'>;
  const rest = (await fetch('./data/mtdna-world-atlas.rest.json').then((r) => r.json())) as Pick<AtlasData, 'ancient'>;
  const data: AtlasData = { ...base, ...rest };
  const m = data.meta;

  document.getElementById('p-sub')!.textContent = `Aggregate synthesis of ${m.global_world_testers.toLocaleString()} mtFull Sequence kits (${m.tree_name}) & ${m.ancient_total.toLocaleString()} ancient burials.`;
  document.getElementById('pk-total')!.textContent = m.global_world_testers.toLocaleString();
  document.getElementById('pk-clades')!.textContent = String(m.discover_clades_loaded);
  document.getElementById('pk-anc')!.textContent = `${m.ancient_geocoded.toLocaleString()} map`;
  const ieH = data.major_clades.find((c) => c.clade === 'H')?.countries.find((r) => r.country === 'Ireland')?.prevalence_pct;
  const ieU5 = data.major_clades.find((c) => c.clade === 'U5')?.countries.find((r) => r.country === 'Ireland')?.prevalence_pct;
  document.getElementById('pk-ie')!.textContent = `${ieH ? ieH.toFixed(0) : '43'}% / ${ieU5 ? ieU5.toFixed(0) : '10'}%`;
  document.getElementById('p-anc-badge')!.textContent = `♀ ${m.ancient_female_count.toLocaleString()} · ♂ ${m.ancient_male_count.toLocaleString()}`;
  document.getElementById('p-map-note')!.textContent = `Plotted: ${m.ancient_geocoded.toLocaleString()} geocoded ancient genomes (plus ${m.ancient_pending_coords.toLocaleString()} awaiting published site coordinates).`;
  document.getElementById('p-foot-l')!.textContent = `World mtDNA Atlas · ${m.tree_name} (${m.generated_at_utc.slice(0, 10)}) · Aggregate public data only — zero PII (EU GDPR-clean).`;

  // Panel A: LTT
  const lttEl = document.getElementById('p-ltt')!;
  const W = 720, H = 310, mg = { top: 18, right: 16, bottom: 32, left: 44 };
  const svgA = d3.select(lttEl).append('svg').attr('viewBox', `0 0 ${W} ${H}`).style('width', '100%').style('height', '100%');
  const bins = data.ltt.bins;
  const seriesKeys = ['ALL', 'H', 'U5', 'K', 'J', 'T'].filter((k) => data.ltt.series[k]);
  document.getElementById('p-ltt-lg')!.innerHTML = seriesKeys.map((k) => `<span><i class="lg-dot" style="background:${data.ltt.series[k].color}"></i>${data.ltt.series[k].short_label}</span>`).join('');
  const maxY = d3.max(seriesKeys, (k) => d3.max(data.ltt.series[k].ci_smoothed_per_century) ?? 0) ?? 1;
  const x = d3.scaleLinear().domain([bins[0], bins[bins.length - 1]]).range([mg.left, W - mg.right]);
  const y = d3.scaleLinear().domain([0, maxY * 1.1]).nice().range([H - mg.bottom, mg.top]);
  for (const k of seriesKeys) {
    const s = data.ltt.series[k];
    const line = d3.line<number>().x((_, i) => x(bins[i])).y((d) => y(d)).curve(d3.curveMonotoneX);
    svgA.append('path').datum(s.ci_smoothed_per_century).attr('d', line).attr('fill', 'none').attr('stroke', s.color).attr('stroke-width', k === 'ALL' ? 2.6 : 1.7);
  }
  svgA.append('g').attr('transform', `translate(0,${H - mg.bottom})`).call(d3.axisBottom(x).ticks(7).tickFormat((d) => fmtYear(Number(d))));
  svgA.append('g').attr('transform', `translate(${mg.left},0)`).call(d3.axisLeft(y).ticks(5));

  // Panel B: Map
  const mapEl = document.getElementById('p-map')!;
  const mW = 720, mH = 310;
  const proj = d3.geoNaturalEarth1().fitExtent([[6, 6], [mW - 6, mH - 6]], { type: 'Sphere' });
  const pg = d3.geoPath(proj);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const world = feature(countriesAtlas as any, (countriesAtlas as any).objects.countries) as any;
  const svgB = d3.select(mapEl).append('svg').attr('viewBox', `0 0 ${mW} ${mH}`).style('width', '100%').style('height', '100%');
  svgB.append('path').datum({ type: 'Sphere' }).attr('d', pg as never).attr('fill', '#e0f2fe');
  svgB.selectAll('path.land').data(world.features).join('path').attr('d', pg as never).attr('fill', '#f1f5f9').attr('stroke', '#cbd5e1').attr('stroke-width', 0.45);
  const topBuckets = data.ancient.buckets.slice(0, 10);
  document.getElementById('p-map-lg')!.innerHTML = topBuckets.map((b) => `<span><i class="lg-dot" style="background:${b.color}"></i>${b.key}</span>`).join('');
  svgB.selectAll('circle.pin')
    .data(data.ancient.geocoded)
    .join('circle')
    .attr('cx', (d) => (proj([d.lon!, d.lat!]) || [0, 0])[0])
    .attr('cy', (d) => (proj([d.lon!, d.lat!]) || [0, 0])[1])
    .attr('r', 2.4)
    .attr('fill', (d) => d.color)
    .attr('fill-opacity', 0.72);

  // Panel C: Macro clades bars
  const mcKeys = ['H', 'U5', 'K', 'J', 'T', 'V', 'I', 'W', 'X', 'D', 'A', 'L0'];
  const mcs = mcKeys.map((k) => data.major_clades.find((c) => c.clade === k)).filter(Boolean) as AtlasData['major_clades'];
  const maxShare = d3.max(mcs, (c) => c.share_of_world_pct) || 1;
  document.getElementById('p-clades')!.innerHTML = mcs
    .map((c) => {
      const ie = c.countries.find((r) => r.country === 'Ireland')?.prevalence_pct;
      return `<div class="bar-row"><span class="bar-lbl">${c.clade} ${ie ? `<small style="color:#64748b">IE ${ie.toFixed(1)}%</small>` : ''}</span><span class="bar-track"><div class="bar-fill" style="width:${Math.max(2, (c.share_of_world_pct / maxShare) * 100)}%;background:${c.color};"></div></span><span class="bar-val">${c.share_of_world_pct.toFixed(1)}%</span></div>`;
    })
    .join('');

  // Panel D: Variant Stability
  const vs = data.phylogeny.variant_stats;
  const totV = Math.max(1, vs.total_own_variants);
  const regEntries = Object.entries(vs.by_region);
  const rateEntries = Object.entries(vs.by_rate);
  const colors: Record<string, string> = { Coding: '#1e3a8a', HVR1: '#dc2626', HVR2: '#d97706', HVR3: '#7c3aed', Slow: '#166534', Medium: '#b45309', Fast: '#b91c1c' };
  const renderBars = (title: string, rows: [string, number][]) =>
    `<div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#475569;margin:10px 0 6px;">${title}</div>` +
    rows.map(([k, v]) => `<div class="bar-row"><span class="bar-lbl">${k}</span><span class="bar-track"><div class="bar-fill" style="width:${Math.max(2, (v / totV) * 100)}%;background:${colors[k] || '#64748b'};"></div></span><span class="bar-val">${((v / totV) * 100).toFixed(1)}%</span></div>`).join('');
  document.getElementById('p-vars')!.innerHTML =
    renderBars(`By Region (${totV.toLocaleString()} defining variants)`, regEntries) +
    renderBars('By Mutation Rate Class', rateEntries);

  document.body.dataset.posterReady = 'true';
}

void renderPoster();
