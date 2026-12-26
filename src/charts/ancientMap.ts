import * as d3 from 'd3';
import { feature } from 'topojson-client';
import countriesUrl from 'world-atlas/countries-50m.json?url';
import type { AncientSample, AtlasData } from '../types';
import { mountAncientInsights, type AncientInsightsController } from '../utils/ancientInsights';
import { copyText } from '../utils/atlasTools';
import { getAncientCitation, ISO_NUM_TO_COUNTRY } from '../utils/editorialAtlas';
import { mtGroupOf, normalizeYdnaPrefix, ydnaOf } from '../utils/lineage';
import { downloadCsv, downloadJson, exportSvgWithCitation } from '../utils/researchExport';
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

const ERAS = [
  { id: 'paleo', label: 'Paleolithic', range: '≤10k BCE', max: -10000, min: -60000 },
  { id: 'meso', label: 'Mesolithic', range: '10k–6k BCE', max: -6000, min: -10000 },
  { id: 'neo', label: 'Neolithic', range: '6k–3.5k BCE', max: -3500, min: -6000 },
  { id: 'ba', label: 'Bronze Age', range: '3.5k–1.2k BCE', max: -1200, min: -3500 },
  { id: 'ia', label: 'Iron Age', range: '1.2k–1 BCE', max: 0, min: -1200 },
  { id: 'cl', label: 'Classical', range: '1–500 CE', max: 500, min: 0 },
  { id: 'med', label: 'Medieval', range: '500–1600 CE', max: 1600, min: 500 },
];

const CULTURE_HORIZONS = [
  { id: 'hg', label: 'Paleolithic / Mesolithic Hunters', era: '45k–6k BCE', test: (c: string) => /hunter|mesolithic|gravett|magdalen|epigravett|natuf|azil|kunda|narva|iron gates/i.test(c) },
  { id: 'neo', label: 'Anatolian & European Neolithic', era: '8500–3500 BCE', test: (c: string) => /neolithic|lbk|linearband|cardial|funnelbeaker|trb|starcevo|vinca|cucuteni|chalcolithic/i.test(c) },
  { id: 'steppe', label: 'Yamnaya / Steppe / Afanasievo', era: '4500–2000 BCE', test: (c: string) => /yamnaya|khvalynsk|afanasievo|catacomb|poltavka|srubnaya|sintashta|andronovo/i.test(c) },
  { id: 'cw', label: 'Corded Ware / Battle Axe', era: '2900–2000 BCE', test: (c: string) => /corded ware|battle axe|single grave|fatyanovo/i.test(c) },
  { id: 'beaker', label: 'Bell Beaker', era: '2800–1900 BCE', test: (c: string) => /bell beaker/i.test(c) },
  { id: 'bronze_eu', label: 'Bronze Age Europe & Levant', era: '2400–1000 BCE', test: (c: string) => /bronze age|únětice|unetice|canaanite|minoan|mycenaean/i.test(c) },
  { id: 'iron', label: 'Iron Age & Celtic / Scythian', era: '1000 BCE–100 CE', test: (c: string) => /iron age|hallstatt|la t[eè]ne|arras|scythian|sarmatian|etruscan|thracian/i.test(c) },
  { id: 'roman', label: 'Roman / Classical / Imperial', era: '200 BCE–500 CE', test: (c: string) => /roman|hellenistic|punic|imperial|late antiquity/i.test(c) },
  { id: 'mig', label: 'Migration / Langobard / Avar', era: '400–850 CE', test: (c: string) => /langobard|longobard|avar|hun|goth|anglo-saxon|merovingian|alamanni|slav/i.test(c) },
  { id: 'viking', label: 'Viking Age', era: '750–1066 CE', test: (c: string) => /viking/i.test(c) },
  { id: 'east_amer', label: 'East Asia, Siberia & Americas', era: '20k BCE–1500 CE', test: (c: string) => /jomon|yayoi|han|xiongnu|mongol|inca|maya|clovis|paleo-eskimo|thule|shang|zhou/i.test(c) },
];

export interface AncientMapCallbacks {
  onSelectSample?: (code: string | null) => void;
  onOpenClade?: (clade: string, ancestors?: string[]) => void;
  onZoomTree?: (clade: string, ancestors?: string[]) => void;
  onCompare?: (clade: string, ancestors?: string[]) => void;
  onComparePair?: (cladeA: string, cladeB: string) => void;
}

export async function initAncientMapModule(
  data: AtlasData,
  showTip: (ev: MouseEvent, html: string) => void,
  hideTip: () => void,
  cbOrFn?: ((code: string | null) => void) | AncientMapCallbacks,
) {
  const callbacks: AncientMapCallbacks =
    typeof cbOrFn === 'function' ? { onSelectSample: cbOrFn } : (cbOrFn ?? {});
  const onSelectSample = callbacks.onSelectSample;

  const countriesAtlas = await loadCountriesAtlas();
  const container = document.getElementById('anc-map')!;
  const detailEl = document.getElementById('anc-detail')!;
  const sliderEl = document.getElementById('anc-slider') as HTMLInputElement;
  const yearLabelEl = document.getElementById('anc-year-label')!;
  const countLabelEl = document.getElementById('anc-count-label')!;
  const playBtn = document.getElementById('anc-play-btn') as HTMLButtonElement;
  const sexSel = document.getElementById('anc-sex-filter') as HTMLSelectElement | null;
  const ydnaSel = document.getElementById('anc-filter-ydna') as HTMLSelectElement | null;
  const modernChk = document.getElementById('anc-show-modern') as HTMLInputElement | null;
  const cultureInput = document.getElementById('anc-culture-filter') as HTMLInputElement | null;
  const activeFilterBadge = document.getElementById('anc-active-filter');
  const resetBtn = document.getElementById('anc-filter-reset') as HTMLButtonElement | null;
  const legendEl = document.getElementById('anc-legend')!;
  const tableBody = document.querySelector('#anc-geo-table tbody')!;
  const pendBody = document.querySelector('#anc-pend-table tbody');
  const pendCountEl = document.getElementById('anc-pend-count');
  const eraStrip = document.getElementById('anc-era-strip');
  const cultureGrid = document.getElementById('anc-culture-grid');

  const geocoded = data.ancient.geocoded;
  const minYear = Math.min(-45000, d3.min(geocoded, (a) => a.year_mean ?? -45000) ?? -45000);
  const maxYearAll = Math.max(1700, d3.max(geocoded, (a) => a.year_mean ?? 1700) ?? 1700);
  sliderEl.min = String(minYear);
  sliderEl.max = String(maxYearAll);
  sliderEl.value = String(maxYearAll);

  let minYearFilter: number | null = null;
  let maxYear = maxYearAll;
  let sexFilter = 'ALL';
  let ydnaFilter = 'ALL';
  let showModern = false;
  let cultureQuery = '';
  let activeCultureId: string | null = null;
  let selectedBucket: string | null = null;
  let activeCladeFilter: string | null = null;
  let activeDualFilter: { mtGroup: string; yPrefix: string } | null = null;
  let highlightedCode: string | null = null;
  let playTimer: number | null = null;
  let currentVisible: typeof jittered = [];
  let insightsCtrl: AncientInsightsController | null = null;

  function syncActiveFilterBadge() {
    if (!activeFilterBadge) return;
    const parts: string[] = [];
    if (activeCladeFilter) parts.push(`Clade: ${activeCladeFilter}`);
    if (activeDualFilter) parts.push(`${activeDualFilter.mtGroup} × ${activeDualFilter.yPrefix}`);
    if (minYearFilter !== null) parts.push(`Era: ${fmtYear(minYearFilter)}–${fmtYear(maxYear)}`);
    if (!parts.length) {
      activeFilterBadge.hidden = true;
      activeFilterBadge.textContent = '';
    } else {
      activeFilterBadge.hidden = false;
      activeFilterBadge.textContent = parts.join(' · ');
    }
  }

  const W = 900;
  const H = 440;
  const projection = d3.geoNaturalEarth1().fitExtent([[12, 12], [W - 12, H - 12]], { type: 'Sphere' });
  const pathGen = d3.geoPath(projection);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const world = feature(countriesAtlas as any, (countriesAtlas as any).objects.countries) as any;

  container.innerHTML = '';
  const svg = d3.select(container).append('svg').attr('viewBox', `0 0 ${W} ${H}`).style('width', '100%').style('height', 'auto').style('display', 'block');
  const gMap = svg.append('g');
  gMap.append('path').datum({ type: 'Sphere' }).attr('d', pathGen as never).attr('class', 'map-ocean').attr('fill', '#dbeafe');
  const landPaths = gMap.selectAll<SVGPathElement, { id: string }>('path.land').data(world.features).join('path').attr('d', pathGen as never).attr('class', 'land').attr('fill', '#f1f5f9').attr('stroke', '#cbd5e1').attr('stroke-width', 0.45);
  const pinsLayer = gMap.append('g');

  // Modern country prevalence lookup
  const heatmapByCountryClade = new Map<string, number>();
  for (const c of data.heatmap.cells) {
    if (c.prevalence_pct !== null) heatmapByCountryClade.set(`${c.country}|${c.clade}`, c.prevalence_pct);
  }
  const bucketColorMap = new Map(data.ancient.buckets.map((b) => [b.key, b.color]));

  function applyModernOverlay() {
    if (!showModern) {
      landPaths.style('fill', null).style('fill-opacity', null);
      return;
    }
    const clade = selectedBucket || 'H';
    const col = bucketColorMap.get(clade) || '#2563eb';
    const vals = data.heatmap.countries.map((cn) => heatmapByCountryClade.get(`${cn}|${clade}`) ?? 0);
    const maxV = Math.max(1, d3.max(vals) ?? 1);
    landPaths
      .style('fill', (d: unknown) => {
        const cn = ISO_NUM_TO_COUNTRY[String((d as { id?: string | number }).id ?? '').padStart(3, '0')];
        if (!cn) return null;
        const v = heatmapByCountryClade.get(`${cn}|${clade}`);
        if (!v || v <= 0) return null;
        return d3.color(col)?.copy({ opacity: 0.14 + Math.min(1, v / maxV) * 0.62 }).formatRgb() ?? null;
      })
      .style('fill-opacity', null);
  }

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

  // Era jump strip
  if (eraStrip) {
    eraStrip.innerHTML = ERAS.map((e) => {
      const cnt = geocoded.filter((a) => a.year_mean !== null && a.year_mean > e.min && a.year_mean <= e.max).length;
      return `<button type="button" class="anc-era-btn" data-era-max="${e.max}"><strong>${esc(e.label)}</strong><span>${esc(e.range)}</span><small>${cnt.toLocaleString()} burials</small></button>`;
    }).join('');
    eraStrip.querySelectorAll<HTMLButtonElement>('.anc-era-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        minYearFilter = null;
        maxYear = Number(btn.dataset.eraMax);
        sliderEl.value = String(maxYear);
        eraStrip.querySelectorAll('.anc-era-btn').forEach((b) => b.classList.toggle('active', b === btn));
        syncActiveFilterBadge();
        update();
      });
    });
  }

  // Culture horizon buttons
  if (cultureGrid) {
    cultureGrid.innerHTML = CULTURE_HORIZONS.map((h) => {
      const cnt = geocoded.filter((a) => h.test(`${a.culture || ''} ${a.time_period || ''}`)).length;
      return `<button type="button" class="culture-btn" data-cid="${h.id}"><strong>${esc(h.label)}</strong><span>${esc(h.era)} &middot; ${cnt.toLocaleString()}</span></button>`;
    }).join('');
    cultureGrid.querySelectorAll<HTMLButtonElement>('.culture-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cid = btn.dataset.cid!;
        activeCultureId = activeCultureId === cid ? null : cid;
        cultureGrid.querySelectorAll('.culture-btn').forEach((b) => b.classList.toggle('active', (b as HTMLElement).dataset.cid === activeCultureId));
        update();
      });
    });
  }

  interface ResetFilterOpts {
    keepView?: boolean;
    keepDualUi?: boolean;
  }

  function resetAllFilters(opts?: ResetFilterOpts) {
    minYearFilter = null;
    maxYear = maxYearAll;
    sliderEl.value = String(maxYearAll);
    sexFilter = 'ALL';
    if (sexSel) sexSel.value = 'ALL';
    ydnaFilter = 'ALL';
    if (ydnaSel) ydnaSel.value = 'ALL';
    showModern = false;
    if (modernChk) modernChk.checked = false;
    cultureQuery = '';
    if (cultureInput) cultureInput.value = '';
    activeCultureId = null;
    selectedBucket = null;
    activeCladeFilter = null;
    activeDualFilter = null;
    if (!opts?.keepDualUi) insightsCtrl?.setActiveDual(null);
    eraStrip?.querySelectorAll('.anc-era-btn').forEach((b) => b.classList.remove('active'));
    cultureGrid?.querySelectorAll('.culture-btn').forEach((b) => b.classList.remove('active'));
    renderLegend();
    applyModernOverlay();
    syncActiveFilterBadge();
    if (!opts?.keepView) setView('world');
  }

  const allBurials = [...geocoded, ...data.ancient.pending_coords];
  const mappedClades = new Set(data.lookup.clades.map((c) => c.clade));
  insightsCtrl = mountAncientInsights({
    containerId: 'anc-sites-explorer',
    atlasSlug: 'mtdna-world',
    samples: allBurials,
    mappedClades,
    onFilterSite: (site) => {
      resetAllFilters({ keepView: true });
      if (cultureInput) {
        cultureInput.value = site;
        cultureQuery = site;
      }
      update();
    },
    onFilterDualLineage: (mtGroup, yPrefix) => {
      const hasPair = Boolean(mtGroup && yPrefix);
      resetAllFilters({ keepView: true, keepDualUi: hasPair });
      activeDualFilter = hasPair ? { mtGroup, yPrefix } : null;
      syncActiveFilterBadge();
      update();
    },
    onComparePair: (a, b) => callbacks.onComparePair?.(a, b),
  });

  // Pending coordinates table
  if (pendBody) {
    if (pendCountEl) pendCountEl.textContent = data.ancient.pending_coords.length.toLocaleString();
    pendBody.innerHTML = data.ancient.pending_coords
      .slice(0, 120)
      .map(
        (a) => `<tr class="clickable" data-code="${esc(a.code)}"><td><code>${esc(a.code)}</code></td><td>${a.sex === 'F' ? '♀' : a.sex === 'M' ? '♂' : '—'}</td><td>${fmtYear(a.year_mean)}</td><td><code>${esc(a.haplogroup)}</code></td><td>${esc(a.country || '—')}</td></tr>`,
      )
      .join('');
    pendBody.querySelectorAll<HTMLTableRowElement>('tr').forEach((tr) => {
      tr.addEventListener('click', () => {
        const hit = byCodeLower.get((tr.dataset.code || '').toLowerCase());
        if (hit) { showDetail(hit); onSelectSample?.(hit.code); }
      });
    });
  }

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
        applyModernOverlay();
        update();
      });
    });
  }

  function showDetail(a: AncientSample) {
    highlightedCode = a.code;
    const cit = getAncientCitation(a);
    const sxBadge = a.sex === 'F' ? '<span class="badge-neutral sex-badge-f">Female ♀</span>' : a.sex === 'M' ? '<span class="badge-neutral sex-badge-m">Male ♂</span>' : '<span class="badge-neutral">Unknown sex</span>';
    const yRow = a.ydna ? `<dt>Paired Y-DNA</dt><dd><code>${esc(a.ydna)}</code></dd>` : '';
    const coordsHtml = a.lat !== null && a.lon !== null ? `<code>${a.lat.toFixed(3)}, ${a.lon.toFixed(3)}</code>` : '<span class="badge-neutral">Pending coordinates</span>';

    const sameSite = a.site
      ? allBurials.filter((x) => x.code !== a.code && x.site && x.site.toLowerCase() === a.site!.toLowerCase())
      : [];
    const coburialScope = sameSite.length
      ? `Other burials at ${a.site}`
      : a.country
        ? `Other burials in ${a.country}`
        : '';
    const coburials = (sameSite.length
      ? sameSite
      : a.country
        ? allBurials.filter((x) => x.code !== a.code && x.country === a.country)
        : []
    ).slice(0, 6);

    const coburialHtml = coburials.length
      ? `<div class="anc-coburials">
          <div class="mini-kicker" style="margin-bottom:0.35rem;">${esc(coburialScope)} (${coburials.length})</div>
          <div class="anc-coburial-list">
            ${coburials
              .map((b) => {
                const sx = b.sex === 'F' ? '♀ ' : b.sex === 'M' ? '♂ ' : '';
                return `<button type="button" class="anc-coburial-chip" data-coburial="${esc(b.code)}"><i style="background:${esc(b.color)}"></i>${sx}${esc(b.name)} <span>${esc(b.haplogroup)}</span></button>`;
              })
              .join('')}
          </div>
        </div>`
      : '';

    detailEl.innerHTML = `
      <div class="card-head-row" style="margin-bottom:0.35rem;">
        <h3 style="margin:0;">${esc(a.name)} <code>(${esc(a.code)})</code></h3>
        <button type="button" class="btn-secondary anc-copy-link" id="anc-copy-btn">Copy link</button>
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
      <div class="anc-deep-links">
        <div class="anc-deep-actions">
          ${callbacks.onOpenClade ? `<button type="button" class="btn-secondary" data-anc-action="card">Open Clade Card</button>` : ''}
          ${callbacks.onZoomTree ? `<button type="button" class="btn-secondary" data-anc-action="tree">Zoom in Tree</button>` : ''}
          ${callbacks.onCompare ? `<button type="button" class="btn-secondary" data-anc-action="compare">Compare MRCA</button>` : ''}
          <button type="button" class="btn-secondary" data-anc-action="copy">Copy link</button>
        </div>
        ${coburialHtml}
      </div>
    `;
    const copyLink = () => {
      const url = `${window.location.origin}${window.location.pathname}?tab=ancient&sample=${encodeURIComponent(a.code)}`;
      copyText(url, 'Copied burial link').catch(() => {});
    };
    document.getElementById('anc-copy-btn')?.addEventListener('click', copyLink);
    detailEl.querySelector('[data-anc-action="copy"]')?.addEventListener('click', copyLink);
    detailEl.querySelector('[data-anc-action="card"]')?.addEventListener('click', () => {
      callbacks.onOpenClade?.(a.haplogroup, a.ancestors);
    });
    detailEl.querySelector('[data-anc-action="tree"]')?.addEventListener('click', () => {
      callbacks.onZoomTree?.(a.haplogroup, a.ancestors);
    });
    detailEl.querySelector('[data-anc-action="compare"]')?.addEventListener('click', () => {
      callbacks.onCompare?.(a.haplogroup, a.ancestors);
    });
    detailEl.querySelectorAll<HTMLButtonElement>('[data-coburial]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const hit = byCodeLower.get((btn.dataset.coburial || '').toLowerCase());
        if (hit) {
          showDetail(hit);
          onSelectSample?.(hit.code);
        }
      });
    });
    update();
  }

  function matchYdnaFilter(ydna: string | null | undefined): boolean {
    if (ydnaFilter === 'ALL') return true;
    const y = (ydna || '').trim();
    if (!y) return false;
    if (ydnaFilter === 'HAS') return true;
    if (ydnaFilter === 'R1b') return /^R(?:-|$|1b)/i.test(y);
    if (ydnaFilter === 'I') return /^I(?:-|$|[12])/i.test(y);
    if (ydnaFilter === 'GJEN') return /^[GJEN](?:-|$|[12])/i.test(y);
    return true;
  }

  function update() {
    const q = cultureQuery.trim().toLowerCase();
    const cladeNeedle = activeCladeFilter ? activeCladeFilter.trim().toLowerCase() : null;
    const horizon = activeCultureId ? CULTURE_HORIZONS.find((h) => h.id === activeCultureId) : null;
    const visible = jittered.filter(
      (a) =>
        (minYearFilter === null || (a.year_mean !== null && a.year_mean >= minYearFilter)) &&
        (a.year_mean === null || a.year_mean <= maxYear) &&
        (selectedBucket === null || a.major_clade === selectedBucket) &&
        (!cladeNeedle ||
          a.haplogroup.toLowerCase() === cladeNeedle ||
          (a.ancestors || []).some((anc) => anc.toLowerCase() === cladeNeedle)) &&
        (!activeDualFilter ||
          (mtGroupOf(a) === activeDualFilter.mtGroup &&
            normalizeYdnaPrefix(ydnaOf(a)) === activeDualFilter.yPrefix)) &&
        (sexFilter === 'ALL' || a.sex === sexFilter) &&
        matchYdnaFilter(a.ydna) &&
        (!horizon || horizon.test(`${a.culture || ''} ${a.time_period || ''}`)) &&
        (!q || `${a.name} ${a.code} ${a.site || ''} ${a.country || ''} ${a.culture || ''} ${a.haplogroup} ${a.ydna || ''}`.toLowerCase().includes(q)),
    );
    currentVisible = visible;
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
      .attr('stroke', (d) => (highlightedCode === d.code ? 'var(--ink)' : d.sex === 'F' ? 'var(--ink)' : 'var(--surface)'))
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

  sliderEl.addEventListener('input', () => { minYearFilter = null; maxYear = Number(sliderEl.value); syncActiveFilterBadge(); update(); });
  sexSel?.addEventListener('change', () => { sexFilter = sexSel.value; update(); });
  ydnaSel?.addEventListener('change', () => { ydnaFilter = ydnaSel.value; update(); });
  modernChk?.addEventListener('change', () => { showModern = modernChk.checked; applyModernOverlay(); });
  cultureInput?.addEventListener('input', () => { cultureQuery = cultureInput.value; update(); });
  resetBtn?.addEventListener('click', () => {
    resetAllFilters();
    update();
  });

  document.getElementById('export-anc-svg')?.addEventListener('click', () => {
    const s = container.querySelector('svg') as SVGSVGElement | null;
    if (s) void exportSvgWithCitation(s, 'mtdna-world-ancient-map', 'svg', `World mtDNA Atlas · Ancient Burials (up to ${fmtYear(maxYear)})`);
  });
  document.getElementById('export-anc-png')?.addEventListener('click', () => {
    const s = container.querySelector('svg') as SVGSVGElement | null;
    if (s) void exportSvgWithCitation(s, 'mtdna-world-ancient-map', 'png', `World mtDNA Atlas · Ancient Burials (up to ${fmtYear(maxYear)})`);
  });
  document.getElementById('export-anc-csv')?.addEventListener('click', () => {
    downloadCsv(
      'mtdna-world-ancient-visible.csv',
      ['Code', 'Name', 'Sex', 'YearMean', 'mtDNA', 'PairedYDNA', 'Site', 'Country', 'Culture', 'Lat', 'Lon'],
      currentVisible.map((a) => [a.code, a.name, a.sex || '', a.year_mean, a.haplogroup, a.ydna || '', a.site || '', a.country || '', a.culture || '', a.lat, a.lon]),
    );
  });
  document.getElementById('export-anc-json')?.addEventListener('click', () => {
    downloadJson(
      'mtdna-world-ancient-visible.json',
      {
        atlas: 'mtdna-world-atlas',
        tree_name: data.meta.tree_name,
        generated_at_utc: data.meta.generated_at_utc,
        privacy: 'aggregate-zero-pii',
      },
      currentVisible.map((a) => ({
        code: a.code,
        name: a.name,
        sex: a.sex,
        year_mean: a.year_mean,
        haplogroup: a.haplogroup,
        major_clade: a.major_clade,
        ydna: a.ydna || null,
        site: a.site,
        country: a.country,
        culture: a.culture,
        lat: a.lat,
        lon: a.lon,
      })),
    );
  });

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
    redraw: update,
    focusSample(code: string) {
      const hit = byCodeLower.get(code.toLowerCase());
      if (!hit) return;
      resetAllFilters({ keepView: true });
      if (hit.year_mean !== null && hit.year_mean > maxYear) {
        maxYear = Math.max(maxYearAll, hit.year_mean);
        sliderEl.value = String(maxYear);
      }
      showDetail(hit);
      if (hit.lat !== null && hit.lon !== null) {
        const pt = projection([hit.lon, hit.lat]);
        if (pt) {
          const k = Math.max(currentK, 3.2);
          svg.transition().duration(450).call(
            zoom.transform,
            d3.zoomIdentity.translate(W / 2 - k * pt[0], H / 2 - k * pt[1]).scale(k),
          );
        }
      }
    },
    filterByClade(clade: string | null) {
      resetAllFilters({ keepView: true });
      activeCladeFilter = clade ? clade.trim() : null;
      syncActiveFilterBadge();
      update();
    },
    filterByEra(minYearVal: number | null, maxYearVal: number) {
      resetAllFilters({ keepView: true });
      minYearFilter = minYearVal;
      maxYear = maxYearVal;
      sliderEl.value = String(maxYearVal);
      eraStrip?.querySelectorAll<HTMLButtonElement>('.anc-era-btn').forEach((b) => {
        b.classList.toggle('active', Number(b.dataset.eraMax) === maxYearVal);
      });
      syncActiveFilterBadge();
      update();
    },
    filterByDualLineage(mtGroup: string, yPrefix: string) {
      resetAllFilters({ keepView: true });
      if (mtGroup && yPrefix) {
        activeDualFilter = { mtGroup, yPrefix };
        insightsCtrl?.setActiveDual(`${mtGroup}|${yPrefix}`);
      }
      syncActiveFilterBadge();
      update();
    },
    filterBucket(bucket: string | null) {
      selectedBucket = bucket;
      renderLegend();
      applyModernOverlay();
      update();
    },
    setCountryFilter(country: string) {
      resetAllFilters({ keepView: true });
      if (cultureInput) {
        cultureInput.value = country;
        cultureQuery = country;
      }
      update();
    },
  };
}
