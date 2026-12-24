import * as d3 from 'd3';
import type { AtlasData, CountryStat, HeatmapCell, MajorClade } from '../types';
import { esc } from '../utils/suite';
import { fmtYear } from './ltt';

export function fmtCarriers(n: number | null): string {
  if (n === null || n === undefined) return '—';
  if (n >= 1_000_000_000) return `~${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `~${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `~${Math.round(n / 1_000)}k`;
  if (n >= 1_000) return `~${(n / 1_000).toFixed(1)}k`;
  return `~${n.toLocaleString()}`;
}

export function initGeoExplorerModule(
  data: AtlasData,
  showTip: (ev: MouseEvent, html: string) => void,
  hideTip: () => void,
  onCompare?: (clade: string) => void,
) {
  const selectEl = document.getElementById('geo-clade-select') as HTMLSelectElement;
  const btnPrev = document.getElementById('mode-prev') as HTMLButtonElement;
  const btnPop = document.getElementById('mode-pop') as HTMLButtonElement;
  const btnRaw = document.getElementById('mode-raw') as HTMLButtonElement;
  const diasporaChk = document.getElementById('geo-include-diaspora') as HTMLInputElement | null;
  const titleEl = document.getElementById('geo-chart-title')!;
  const subEl = document.getElementById('geo-chart-sub')!;
  const tableBody = document.querySelector('#global-matrix-table tbody')!;

  let mode: 'prev' | 'pop' | 'raw' = 'prev';
  let includeDiaspora = false;
  let selectedCladeKey = 'H';

  const cladeMap = new Map<string, MajorClade>(data.major_clades.map((c) => [c.clade, c]));
  if (!cladeMap.has(selectedCladeKey)) selectedCladeKey = data.major_clades[0]?.clade || 'L';

  selectEl.innerHTML = data.major_clades
    .map((c) => `<option value="${esc(c.clade)}">${esc(c.label)} (${c.global_testers.toLocaleString()} kits)</option>`)
    .join('');
  selectEl.value = selectedCladeKey;

  const cellMap = new Map<string, HeatmapCell>(data.heatmap.cells.map((c) => [`${c.country}|${c.clade}`, c]));

  function renderHeatmap() {
    const wrap = document.getElementById('world-heatmap-wrap')!;
    const cols = data.heatmap.clades;
    const colMax = new Map<string, number>();
    for (const col of cols) {
      let mx = 0.01;
      for (const country of data.heatmap.countries) {
        const v = cellMap.get(`${country}|${col.clade}`)?.prevalence_pct ?? 0;
        if (v > mx) mx = v;
      }
      colMax.set(col.clade, mx);
    }

    const headCells = cols
      .map((c) => `<th data-hm-clade="${esc(c.clade)}" style="cursor:pointer;"><span class="heatmap-col-dot" style="background:${c.color}"></span>${esc(c.label)}</th>`)
      .join('');

    const bodyRows = data.heatmap.countries
      .map((country) => {
        const tds = cols
          .map((col) => {
            const cell = cellMap.get(`${country}|${col.clade}`);
            const v = cell?.prevalence_pct;
            const mx = colMax.get(col.clade) || 1;
            const ratio = v && v > 0 ? Math.min(1, v / mx) : 0;
            const bg = ratio > 0 ? d3.color(col.color)?.copy({ opacity: 0.06 + ratio * 0.4 }).formatRgb() ?? 'transparent' : 'transparent';
            const txt = v === null || v === undefined ? '—' : v >= 1 ? `${v.toFixed(1)}%` : v > 0 ? `${v.toFixed(2)}%` : '0%';
            return `<td data-country="${esc(country)}" data-clade="${esc(col.clade)}" style="background:${bg};color:var(--ink);font-weight:${ratio > 0.45 ? 700 : 500};">${txt}</td>`;
          })
          .join('');
        return `<tr><th>${esc(country)}</th>${tds}</tr>`;
      })
      .join('');

    wrap.innerHTML = `<table class="heatmap-table"><thead><tr><th>Country (FTDNA Denominator)</th>${headCells}</tr></thead><tbody>${bodyRows}</tbody></table>`;

    wrap.querySelectorAll<HTMLElement>('th[data-hm-clade]').forEach((th) => th.addEventListener('click', () => selectClade(th.dataset.hmClade!)));
    wrap.querySelectorAll<HTMLTableCellElement>('td[data-clade]').forEach((td) => {
      td.addEventListener('click', () => selectClade(td.dataset.clade!));
      td.addEventListener('mousemove', (ev) => {
        const cell = cellMap.get(`${td.dataset.country}|${td.dataset.clade}`);
        if (!cell) return;
        showTip(
          ev,
          `<strong>${esc(cell.country)} &middot; <code>${esc(cell.clade)}</code></strong><br/>` +
            `Adjusted share: <b>${cell.prevalence_pct !== null ? `${cell.prevalence_pct.toFixed(2)}%` : '—'}</b><br/>` +
            `Raw kits: <b>${cell.count.toLocaleString()}</b> / ${cell.denominator?.toLocaleString() ?? '—'}<br/>` +
            `Est. living carriers (full pop.): <b>${fmtCarriers(cell.est_living_carriers)}</b>`,
        );
      });
      td.addEventListener('mouseleave', hideTip);
    });
  }

  function renderBarChart() {
    const container = document.getElementById('geo-bar-chart')!;
    container.innerHTML = '';
    const mc = cladeMap.get(selectedCladeKey);
    if (!mc) return;

    const rows: CountryStat[] = mc.countries
      .filter((c) => (includeDiaspora || !c.is_diaspora) && c.count > 0)
      .filter((c) => (mode === 'prev' ? c.prevalence_pct !== null : mode === 'pop' ? c.est_living_carriers !== null : true))
      .sort((a, b) =>
        mode === 'prev'
          ? (b.prevalence_pct ?? 0) - (a.prevalence_pct ?? 0)
          : mode === 'pop'
            ? (b.est_living_carriers ?? 0) - (a.est_living_carriers ?? 0)
            : b.count - a.count,
      )
      .slice(0, 14);

    titleEl.textContent =
      mode === 'prev'
        ? `${mc.label} — Adjusted Share by Country`
        : mode === 'pop'
          ? `${mc.label} — Estimated Living Carriers (Full Population)`
          : `${mc.label} — Raw FTDNA mtFull Sequence Kits`;
    subEl.textContent = `${mc.global_testers.toLocaleString()} global kits · TMRCA ${fmtYear(mc.tmrca_mean)} · ${includeDiaspora ? 'incl. diaspora' : 'homelands only'}`;

    const W = Math.max(320, container.clientWidth || 720);
    const barH = 26;
    const m = { top: 14, right: 98, bottom: 28, left: 130 };
    const H = m.top + m.bottom + rows.length * barH;
    const valOf = (r: CountryStat) => (mode === 'prev' ? r.prevalence_pct ?? 0 : mode === 'pop' ? r.est_living_carriers ?? 0 : r.count);
    const hiOf = (r: CountryStat) => (mode === 'prev' ? r.prevalence_ci95_high ?? valOf(r) : mode === 'pop' ? r.est_living_carriers_high ?? valOf(r) : valOf(r));
    const maxV = d3.max(rows, hiOf) || 1;
    const x = d3.scaleLinear().domain([0, maxV * 1.08]).range([m.left, W - m.right]);
    const y = d3.scaleBand().domain(rows.map((r) => r.country)).range([m.top, H - m.bottom]).padding(0.24);

    const svg = d3.select(container).append('svg').attr('viewBox', `0 0 ${W} ${H}`).style('width', '100%').style('height', 'auto');

    svg.selectAll('rect.bar')
      .data(rows)
      .join('rect')
      .attr('x', m.left)
      .attr('y', (d) => y(d.country)!)
      .attr('width', (d) => Math.max(2, x(valOf(d)) - m.left))
      .attr('height', y.bandwidth())
      .attr('rx', 3)
      .attr('fill', mc.color)
      .attr('fill-opacity', 0.85)
      .on('mousemove', (ev, d) => {
        showTip(
          ev,
          `<strong>${esc(d.country)} &middot; ${esc(mc.clade)}</strong><br/>` +
            `Adjusted share: <b>${d.prevalence_pct !== null ? `${d.prevalence_pct.toFixed(2)}%` : '—'}</b> (95% CI: ${d.prevalence_ci95_low?.toFixed(2)}–${d.prevalence_ci95_high?.toFixed(2)}%)<br/>` +
            `Raw kits: <b>${d.count.toLocaleString()}</b> / ${d.ftdna_denominator?.toLocaleString() ?? '—'}<br/>` +
            `Est. living carriers: <b>${fmtCarriers(d.est_living_carriers)}</b>`,
        );
      })
      .on('mouseleave', hideTip);

    if (mode !== 'raw') {
      svg.selectAll('line.ci')
        .data(rows)
        .join('line')
        .attr('x1', (d) => x(mode === 'prev' ? d.prevalence_ci95_low ?? 0 : d.est_living_carriers_low ?? 0))
        .attr('x2', (d) => x(hiOf(d)))
        .attr('y1', (d) => y(d.country)! + y.bandwidth() / 2)
        .attr('y2', (d) => y(d.country)! + y.bandwidth() / 2)
        .attr('stroke', 'var(--ink)')
        .attr('stroke-opacity', 0.6)
        .attr('stroke-width', 1.4);
    }

    svg.selectAll('text.lbl')
      .data(rows)
      .join('text')
      .attr('x', (d) => x(hiOf(d)) + 6)
      .attr('y', (d) => y(d.country)! + y.bandwidth() / 2 + 4)
      .attr('font-size', 11)
      .attr('font-weight', 600)
      .attr('fill', 'var(--ink)')
      .text((d) => (mode === 'prev' ? `${(d.prevalence_pct ?? 0).toFixed(2)}%` : mode === 'pop' ? fmtCarriers(d.est_living_carriers) : d.count.toLocaleString()));

    svg.append('g').attr('transform', `translate(${m.left},0)`).call(d3.axisLeft(y).tickSize(0)).call((g) => g.select('.domain').remove()).call((g) => g.selectAll('text').attr('font-size', 11.5).attr('fill', 'var(--ink)'));
  }

  function renderMatrixTable() {
    tableBody.innerHTML = data.major_clades
      .map((c) => {
        const top = c.countries.filter((r) => !r.is_diaspora && r.count >= 5)[0];
        return `<tr class="clickable" data-clade="${esc(c.clade)}">
          <td><span class="clade-tag"><span class="legend-dot" style="background:${c.color}"></span><code>${esc(c.clade)}</code></span><div class="muted" style="font-size:0.74rem;">${esc(c.region_tag)}</div></td>
          <td>${fmtYear(c.tmrca_mean)}</td>
          <td><strong>${c.global_testers.toLocaleString()}</strong></td>
          <td>${c.share_of_world_pct.toFixed(1)}%</td>
          <td>${top ? `${esc(top.country)} (${(top.prevalence_pct ?? 0).toFixed(1)}%)` : '—'}</td>
          <td>${c.ancient_count}</td>
          <td>${onCompare ? `<button type="button" class="btn-ghost" style="padding:0.15rem 0.45rem;font-size:0.75rem;" data-cmp="${esc(c.clade)}">Compare</button>` : ''}</td>
        </tr>`;
      })
      .join('');
    tableBody.querySelectorAll<HTMLTableRowElement>('tr').forEach((tr) => {
      tr.addEventListener('click', (ev) => {
        if ((ev.target as HTMLElement).closest('button')) return;
        selectClade(tr.dataset.clade!);
      });
    });
    tableBody.querySelectorAll<HTMLButtonElement>('button[data-cmp]').forEach((b) => {
      b.addEventListener('click', () => onCompare?.(b.dataset.cmp!));
    });
  }

  function selectClade(key: string) {
    if (!cladeMap.has(key)) return;
    selectedCladeKey = key;
    selectEl.value = key;
    renderBarChart();
  }

  function setMode(m: 'prev' | 'pop' | 'raw') {
    mode = m;
    btnPrev.classList.toggle('active', m === 'prev');
    btnPop.classList.toggle('active', m === 'pop');
    btnRaw.classList.toggle('active', m === 'raw');
    renderBarChart();
  }

  selectEl.addEventListener('change', () => selectClade(selectEl.value));
  btnPrev.addEventListener('click', () => setMode('prev'));
  btnPop.addEventListener('click', () => setMode('pop'));
  btnRaw.addEventListener('click', () => setMode('raw'));
  diasporaChk?.addEventListener('change', () => { includeDiaspora = diasporaChk.checked; renderBarChart(); });

  renderHeatmap();
  renderBarChart();
  renderMatrixTable();

  return { selectClade, render: () => renderBarChart() };
}
