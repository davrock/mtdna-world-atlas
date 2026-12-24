import * as d3 from 'd3';
import { feature } from 'topojson-client';
import countriesUrl from 'world-atlas/countries-50m.json?url';
import type { AncientSample, AtlasData } from '../types';
import { copyText } from '../utils/atlasTools';
import { getAncientCitation } from '../utils/editorialAtlas';
import { esc } from '../utils/suite';
import { fmtYear } from './ltt';

let cachedAtlas: Promise<unknown> | null = null;
function loadCountriesAtlas(): Promise<unknown> {
  if (!cachedAtlas) {
    cachedAtlas = fetch(countriesUrl)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .catch((err) => {
        cachedAtlas = null;
        throw err;
      });
  }
  return cachedAtlas;
}

type MapView = 'world' | 'europe' | 'eurasia' | 'americas' | 'africa';
const VIEW_BOUNDS: Record<Exclude<MapView, 'world'>, [[number, number], [number, number]]> = {
  europe: [[-15, 33], [48, 70]],
  eurasia: [[-12, 8], [148, 72]],
  americas: [[-166, -54], [-34, 71]],
  africa: [[-20, -38], [58, 38]],
};

export async function initAncientMapModule(
  data: AtlasData,
  showTip: (ev: MouseEvent, html: string) => void,
  hideTip: () => void,
  onSelectSample?: (code: string | null) => void,
) {
  const countriesAtlas = await loadCountriesAtlas();
  const container = document.getElementById('anc-map')!;
  const detailEl = document.getElementById('anc-detail')!;
  const sliderEl = document.getElementById('anc-slider') as HTMLInputElement;
  const yearLabelEl = document.getElementById('anc-year-label')!;
  const countLabelEl = document.getElementById('anc-count-label')!;
  const playBtn = document.getElementById('anc-play-btn') as HTMLButtonElement;
  const sexSel = document.getElementById('anc-sex-filter') as HTMLSelectElement | null;
  const cultureInput = document.getElementById('anc-culture-filter') as HTMLInputElement | null;
  const legendEl = document.getElementById('anc-legend')!;
  const tableBody = document.querySelector('#anc-geo-table tbody')!;

  const geocoded = data.ancient.geocoded;
  const minYear = Math.min(-45000, d3.min(geocoded, (a) => a.year_mean ?? -45000) ?? -45000);
  const maxYearAll = Math.max(1700, d3.max(geocoded, (a) => a.year_mean ?? 1700) ?? 1700);
  sliderEl.min = String(minYear);
  sliderEl.max = String(maxYearAll);
  sliderEl.value = String(maxYearAll);

  let maxYear = maxYearAll;
  let sexFilter = 'ALL';
  let cultureQuery = '';
  let selectedBucket: string | null = null;
  let highlightedCode: string | null = null;
  let playTimer: number | null = null;

  const W = 900;
  const H = 440;
  const projection = d3.geoNaturalEarth1().fitExtent([[12, 12], [W - 12, H - 12]], { type: 'Sphere' });
  const pathGen = d3.geoPath(projection);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const world = feature(countriesAtlas as any, (countriesAtlas as any).objects.countries) as any;

  const svg = d3.select(container).append('svg').attr('viewBox', `0 0 ${W} ${H}`).style('width', '100%').style('height', 'auto').style('display', 'block');
  const gMap = svg.append('g');
  gMap.append('path').datum({ type: 'Sphere' }).attr('d', pathGen as never).attr('class', 'map-ocean').attr('fill', '#dbeafe');
  gMap.selectAll('path.land').data(world.features).join('path').attr('d', pathGen as never).attr('class', 'land').attr('fill', '#f1f5f9').attr('stroke', '#cbd5e1').attr('stroke-width', 0.45);
  const pinsLayer = gMap.append('g');

  // Golden-angle jitter so co-located burials remain clickable
  const seenPos = new Map<string, number>();
  const jittered = geocoded.map((a) => {
    const key = `${a.lat!.toFixed(2)},${a.lon!.toFixed(2)}`;
    const idx = seenPos.get(key) || 0;
    seenPos.set(key, idx + 1);
    const p = projection([a.lon!, a.lat!]) || [0, 0];
    const r = idx === 0 ? 0 : 2.6 + Math.sqrt(idx) * 2.2;
    const ang = idx * 2.3999632;
    return { ...a, px: p[0] + Math.cos(ang) * r, py: p[1] + Math.sin(ang) * r };
  });
  const byCodeLower = new Map<string, AncientSample>([
    ...jittered,
    ...data.ancient.pending_coords,
  ].map((a) => [a.code.toLowerCase(), a]));

  let currentK = 1;
  const zoom = d3.zoom<SVGSVGElement, unknown>().scaleExtent([1, 16]).on('zoom', (ev) => {
    currentK = ev.transform.k;
    gMap.attr('transform', ev.transform.toString());
    pinsLayer.selectAll<SVGCircleElement, (typeof jittered)[number]>('circle')
      .attr('r', (d) => (highlightedCode === d.code ? 6.5 : 3.6) / Math.pow(currentK, 0.58))
      .attr('stroke-width', (d) => (highlightedCode === d.code ? 1.8 : 0.65) / Math.pow(currentK, 0.65));
  });
  svg.call(zoom);

  function setView(v: MapView) {
    if (v === 'world') {
      svg.transition().duration(450).call(zoom.transform, d3.zoomIdentity);
      return;
    }
    const [[lon1, lat1], [lon2, lat2]] = VIEW_BOUNDS[v];
    const p1 = projection([lon1, lat2])!;
    const p2 = projection([lon2, lat1])!;
    const dx = Math.abs(p2[0] - p1[0]);
    const dy = Math.abs(p2[1] - p1[1]);
    const k = Math.max(1, Math.min(12, 0.9 / Math.max(dx / W, dy / H)));
    const tx = W / 2 - k * ((p1[0] + p2[0]) / 2);
    const ty = H / 2 - k * ((p1[1] + p2[1]) / 2);
    svg.transition().duration(450).call(zoom.transform, d3.zoomIdentity.translate(tx, ty).scale(k));
  }

  document.getElementById('anc-zoom-in')?.addEventListener('click', () => svg.transition().duration(250).call(zoom.scaleBy, 1.5));
  document.getElementById('anc-zoom-out')?.addEventListener('click', () => svg.transition().duration(250).call(zoom.scaleBy, 1 / 1.5));
  document.getElementById('anc-zoom-reset')?.addEventListener('click', () => setView('world'));
  document.querySelectorAll<HTMLButtonElement>('[data-map-view]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.mapView as MapView)));

  function renderLegend() {
    const present = new Set(geocoded.map((a) => a.major_clade));
    legendEl.innerHTML =
      `<button type="button" class="pill${selectedBucket === null ? ' active' : ''}" data-b="__ALL__">All (${geocoded.length.toLocaleString()})</button>` +
      data.ancient.buckets
        .filter((b) => present.has(b.key))
        .map((b) => `<button type="button" class="pill${selectedBucket === b.key ? ' active' : ''}" data-b="${esc(b.key)}"><span class="legend-dot" style="background:${b.color}"></span>${esc(b.key)}</button>`)
        .join('');
    legendEl.querySelectorAll<HTMLButtonElement>('.pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedBucket = btn.dataset.b === '__ALL__' ? null : btn.dataset.b!;
        renderLegend();
        update();
      });
    });
  }

  function showDetail(a: AncientSample) {
    highlightedCode = a.code;
    const cit = getAncientCitation(a);
    const sxBadge = a.sex === 'F' ? '<span class="badge-neutral" style="background:#fdf2f8;color:#9d174d;border-color:#fbcfe8;">Female ♀</span>' : a.sex === 'M' ? '<span class="badge-neutral" style="background:#eff6ff;color:#1e40af;border-color:#bfdbfe;">Male ♂</span>' : '<span class="badge-neutral">Unknown sex</span>';
    const yRow = a.ydna ? `<dt>Paired Y-DNA</dt><dd><code>${esc(a.ydna)}</code></dd>` : '';
    const coordsHtml = a.lat !== null && a.lon !== null ? `<code>${a.lat.toFixed(3)}, ${a.lon.toFixed(3)}</code>` : '<span class="badge-neutral">Pending coordinates</span>';
    detailEl.innerHTML = `
      <div class="card-head-row" style="margin-bottom:0.35rem;">
        <h3 style="margin:0;">${esc(a.name)} <code>(${esc(a.code)})</code></h3>
        <button type="button" class="btn-secondary" id="anc-copy-btn">Copy link</button>
      </div>
      <dl class="detail-kv">
        <dt>mtDNA</dt><dd><span class="clade-tag"><span class="legend-dot" style="background:${esc(a.color)}"></span><code>${esc(a.haplogroup)}</code></span> ${sxBadge}</dd>
        ${yRow}
        <dt>Date</dt><dd><strong>${fmtYear(a.year_mean)}</strong>${a.year_upper !== null && a.year_lower !== null ? ` (${fmtYear(a.year_upper)} – ${fmtYear(a.year_lower)})` : ''}</dd>
        <dt>Site / Country</dt><dd>${esc(a.site || '—')}${a.country ? `, ${esc(a.country)}` : ''}</dd>
        <dt>Culture / Period</dt><dd>${esc(a.culture || '—')}${a.time_period ? ` &middot; ${esc(a.time_period)}` : ''}</dd>
        <dt>Coordinates</dt><dd>${coordsHtml}</dd>
        <dt>Source</dt><dd><a href="${esc(cit.doiUrl)}" target="_blank" rel="noopener">${esc(cit.citation)}</a></dd>
        <dt>Discover</dt><dd><a href="${esc(a.discover_url)}" target="_blank" rel="noopener">FTDNA Discover &nearr;</a></dd>
      </dl>
    `;
    document.getElementById('anc-copy-btn')?.addEventListener('click', () => {
      const url = `${window.location.origin}${window.location.pathname}?tab=ancient&sample=${encodeURIComponent(a.code)}`;
      copyText(url, 'Copied burial link').catch(() => {});
    });
    update();
  }

  function update() {
    const q = cultureQuery.trim().toLowerCase();
    const visible = jittered.filter(
      (a) =>
        (a.year_mean === null || a.year_mean <= maxYear) &&
        (selectedBucket === null || a.major_clade === selectedBucket) &&
        (sexFilter === 'ALL' || a.sex === sexFilter) &&
        (!q || `${a.name} ${a.code} ${a.site || ''} ${a.country || ''} ${a.culture || ''} ${a.haplogroup}`.toLowerCase().includes(q)),
    );
    yearLabelEl.textContent = fmtYear(maxYear);
    countLabelEl.textContent = `${visible.length.toLocaleString()} / ${jittered.length.toLocaleString()} shown`;

    pinsLayer
      .selectAll<SVGCircleElement, (typeof jittered)[number]>('circle')
      .data(visible, (d) => d.code)
      .join('circle')
      .attr('cx', (d) => d.px)
      .attr('cy', (d) => d.py)
      .attr('r', (d) => (highlightedCode === d.code ? 6.5 : 3.6) / Math.pow(currentK, 0.58))
      .attr('fill', (d) => d.color)
      .attr('fill-opacity', (d) => (d.sex === 'F' ? 0.94 : 0.78))
      .attr('stroke', (d) => (highlightedCode === d.code ? '#0f172a' : d.sex === 'F' ? '#831843' : '#0f172a'))
      .attr('stroke-width', (d) => (highlightedCode === d.code ? 1.8 : 0.65) / Math.pow(currentK, 0.65))
      .style('cursor', 'pointer')
      .on('mousemove', (ev, d) => {
        const sx = d.sex === 'F' ? '♀ Female' : d.sex === 'M' ? '♂ Male' : 'Unknown sex';
        showTip(ev, `<strong>${esc(d.name)}</strong> (${esc(d.code)})<br/>${sx} &middot; <b>${fmtYear(d.year_mean)}</b><br/>mtDNA: <code>${esc(d.haplogroup)}</code>${d.ydna ? ` &middot; Y: <code>${esc(d.ydna)}</code>` : ''}<br/>${esc(d.site || '')}${d.country ? `, ${esc(d.country)}` : ''}`);
      })
      .on('mouseleave', hideTip)
      .on('click', (_, d) => { showDetail(d); onSelectSample?.(d.code); });

    const sampleRows = visible.slice(0, 80);
    tableBody.innerHTML = sampleRows
      .map(
        (a) => `<tr class="clickable${highlightedCode === a.code ? ' selected' : ''}" data-code="${esc(a.code)}">
          <td><strong>${esc(a.name)}</strong><br/><code class="muted">${esc(a.code)}</code></td>
          <td>${a.sex === 'F' ? '♀' : a.sex === 'M' ? '♂' : '—'}</td>
          <td>${fmtYear(a.year_mean)}</td>
          <td><span class="clade-tag"><span class="legend-dot" style="background:${a.color}"></span><code>${esc(a.haplogroup)}</code></span></td>
          <td>${esc(a.site || '—')}${a.country ? `, ${esc(a.country)}` : ''}</td>
          <td>${a.ydna ? `<code>${esc(a.ydna)}</code>` : '—'}</td>
        </tr>`,
      )
      .join('');
    tableBody.querySelectorAll<HTMLTableRowElement>('tr').forEach((tr) => {
      tr.addEventListener('click', () => {
        const hit = byCodeLower.get((tr.dataset.code || '').toLowerCase());
        if (hit) { showDetail(hit); onSelectSample?.(hit.code); }
      });
    });
  }

  sliderEl.addEventListener('input', () => { maxYear = Number(sliderEl.value); update(); });
  sexSel?.addEventListener('change', () => { sexFilter = sexSel.value; update(); });
  cultureInput?.addEventListener('input', () => { cultureQuery = cultureInput.value; update(); });

  playBtn.addEventListener('click', () => {
    if (playTimer !== null) {
      window.clearInterval(playTimer);
      playTimer = null;
      playBtn.innerHTML = '&#9654; Play Timeline';
      return;
    }
    if (maxYear >= maxYearAll - 500) maxYear = -20000;
    playBtn.innerHTML = '&#9724; Pause';
    playTimer = window.setInterval(() => {
      maxYear += 600;
      if (maxYear >= maxYearAll) {
        maxYear = maxYearAll;
        window.clearInterval(playTimer!);
        playTimer = null;
        playBtn.innerHTML = '&#9654; Play Timeline';
      }
      sliderEl.value = String(maxYear);
      update();
    }, 120);
  });

  renderLegend();
  const initial = geocoded.find((a) => a.haplogroup === 'U5b1') || geocoded[0];
  if (initial) showDetail(initial);
  else update();

  return {
    focusSample(code: string) {
      const hit = byCodeLower.get(code.toLowerCase());
      if (hit) showDetail(hit);
    },
    filterBucket(bucket: string | null) {
      selectedBucket = bucket;
      renderLegend();
      update();
    },
  };
}
