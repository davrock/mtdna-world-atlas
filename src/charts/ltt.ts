import * as d3 from 'd3';
import type { AtlasData, LttSeries } from '../types';
import { MTDNA_CLIMATE_HORIZONS } from '../utils/editorialAtlas';

export function fmtYear(y: number | null): string {
  if (y === null || y === undefined) return '—';
  if (y < 0) return `${Math.abs(Math.round(y)).toLocaleString()} BCE`;
  if (y === 0) return '1 CE';
  return `${Math.round(y)} CE`;
}

type SmoothMode = 'ci' | 'light' | 'raw';
type MetricMode = 'share' | 'splits' | 'rate';

const STACK_KEYS = ['L0', 'M', 'D', 'A', 'U5', 'U', 'K', 'J', 'T', 'V', 'I', 'W', 'H'];

interface StoryAct {
  id: string;
  num: string;
  title: string;
  rangeLabel: string;
  start: number;
  end: number;
  accentColor: string;
  headline: string;
  narrative: string;
}

const STORY_ACTS: StoryAct[] = [
  {
    id: 'act1',
    num: 'Act I',
    title: 'Ice Age Refugia',
    rangeLabel: '24k–14k BCE',
    start: -24000,
    end: -14000,
    accentColor: '#7C3AED',
    headline: 'Deep maternal lineages shelter across Africa, Eurasia & refugia',
    narrative:
      'During the Last Glacial Maximum, deep maternal lines (<strong>U5</strong>, <strong>U</strong>, <strong>M</strong>, <strong>D</strong>, <strong>L0</strong>) persist in sheltered ecological refugia while ice sheets cap northern Eurasia — setting the stage for rapid post-glacial re-expansion.',
  },
  {
    id: 'act2',
    num: 'Act II',
    title: 'Post-Glacial Recovery',
    rangeLabel: '14k–7k BCE',
    start: -14000,
    end: -7000,
    accentColor: '#0891B2',
    headline: 'Hunter-gatherers recolonize Europe & Beringia (U5, V, A, D)',
    narrative:
      'Warming after the Ice Age drives <strong>U5</strong> hunter-gatherers (including Cheddar Man’s <code>U5b1</code>) and Atlantic <strong>V</strong> northward across Europe, while <strong>A</strong>, <strong>B</strong>, <strong>C</strong>, and <strong>D</strong> expand across Siberia and the Americas.',
  },
  {
    id: 'act3',
    num: 'Act III',
    title: 'Neolithic Wave',
    rangeLabel: '7k–4k BCE',
    start: -7000,
    end: -4000,
    accentColor: '#16A34A',
    headline: 'Farming fuels H, J, T &amp; K alongside surviving U5 mothers',
    narrative:
      'Unlike later male-biased turnovers, Anatolian and European Neolithic farming blends incoming <strong>H</strong>, <strong>J</strong>, <strong>T</strong>, and <strong>K</strong> maternal lineages with deep local <strong>U5</strong> mothers — preserving far greater female diversity.',
  },
  {
    id: 'act4',
    num: 'Act IV',
    title: 'Bronze &amp; Iron Age',
    rangeLabel: '4k–1 BCE',
    start: -4000,
    end: 0,
    accentColor: '#2563EB',
    headline: 'Maternal continuity through Steppe &amp; Bronze Age migrations',
    narrative:
      'While Steppe Y-DNA (<code>R1b</code>, <code>R1a</code>) sweeps nearly everything aside on the paternal line, maternal haplogroups stay strikingly balanced across Europe — with <strong>H</strong>, <strong>U5</strong>, <strong>K</strong>, <strong>J</strong>, <strong>T</strong>, <strong>V</strong>, and <strong>I</strong> all thriving together.',
  },
  {
    id: 'act5',
    num: 'Act V',
    title: 'Historical Era',
    rangeLabel: '1–1600 CE',
    start: 1,
    end: 1600,
    accentColor: '#0D9488',
    headline: 'Fine-scale maternal twigs enter recorded history',
    narrative:
      'Only the youngest full-sequence mtDNA twigs — such as Ireland-enriched <code>U5b1d1a5</code> (~328 CE) — coalesce in the Common Era. Because mtDNA mutates far more slowly than Big Y, HVR matches routinely trace thousands of years back.',
  },
];

export function initLttModule(
  data: AtlasData,
  showTip: (ev: MouseEvent, html: string) => void,
  hideTip: () => void,
) {
  const bins = data.ltt.bins;
  const seriesMap = data.ltt.series;
  const keys = Object.keys(seriesMap);

  let metric: MetricMode = 'splits';
  let smooth: SmoothMode = 'ci';
  let activeKey = 'ALL';
  let showClimate = true;
  let activeAct: StoryAct | null = null;

  const actStrip = document.getElementById('story-acts-strip');
  const actCallout = document.getElementById('story-act-callout');
  const pillsWrap = document.getElementById('ltt-series-pills')!;
  const chartEl = document.getElementById('ltt-chart')!;
  const cumEl = document.getElementById('ltt-cum-chart')!;
  const titleEl = document.getElementById('ltt-chart-title')!;
  const subEl = document.getElementById('ltt-chart-sub')!;
  const takeEl = document.getElementById('ltt-takeaways')!;

  const btnShare = document.getElementById('ltt-mode-share') as HTMLButtonElement | null;
  const btnSplits = document.getElementById('ltt-mode-splits') as HTMLButtonElement | null;
  const btnRate = document.getElementById('ltt-mode-rate') as HTMLButtonElement | null;
  const chkClimate = document.getElementById('ltt-climate-toggle') as HTMLInputElement | null;
  const smoothSel = document.getElementById('ltt-smooth-select') as HTMLSelectElement | null;

  if (actStrip) {
    const btnPrev = document.getElementById('story-prev-btn') as HTMLButtonElement | null;
    const btnPlay = document.getElementById('story-play-btn') as HTMLButtonElement | null;
    const btnNext = document.getElementById('story-next-btn') as HTMLButtonElement | null;
    const btnClear = document.getElementById('story-clear-btn') as HTMLButtonElement | null;
    let storyTimer: number | null = null;

    const selectAct = (idx: number | null) => {
      activeAct = idx === null ? null : STORY_ACTS[(idx + STORY_ACTS.length) % STORY_ACTS.length];
      actStrip.querySelectorAll('.act-pill').forEach((b) => b.classList.toggle('active', (b as HTMLElement).dataset.act === activeAct?.id));
      if (btnClear) btnClear.hidden = !activeAct;
      if (actCallout) {
        if (activeAct) {
          actCallout.hidden = false;
          actCallout.innerHTML = `<strong style="color:${activeAct.accentColor};">${activeAct.num}: ${activeAct.headline}</strong><p style="margin:0.25rem 0 0;">${activeAct.narrative}</p>`;
        } else {
          actCallout.hidden = true;
        }
      }
      render();
    };
    const stopStory = () => {
      if (storyTimer !== null) { window.clearInterval(storyTimer); storyTimer = null; }
      if (btnPlay) btnPlay.innerHTML = '&#9654; Play 5-Act Story';
    };

    actStrip.innerHTML = STORY_ACTS.map(
      (a) => `<button type="button" class="act-pill" data-act="${a.id}"><span class="act-num">${a.num}</span><strong>${a.title}</strong><span class="act-range">${a.rangeLabel}</span></button>`,
    ).join('');
    actStrip.querySelectorAll<HTMLButtonElement>('.act-pill').forEach((btn, idx) => {
      btn.addEventListener('click', () => {
        stopStory();
        selectAct(activeAct?.id === STORY_ACTS[idx].id ? null : idx);
      });
    });
    btnPrev?.addEventListener('click', () => {
      stopStory();
      const cur = activeAct ? STORY_ACTS.findIndex((x) => x.id === activeAct!.id) : 0;
      selectAct(cur - 1);
    });
    btnNext?.addEventListener('click', () => {
      stopStory();
      const cur = activeAct ? STORY_ACTS.findIndex((x) => x.id === activeAct!.id) : -1;
      selectAct(cur + 1);
    });
    btnClear?.addEventListener('click', () => { stopStory(); selectAct(null); });
    btnPlay?.addEventListener('click', () => {
      if (storyTimer !== null) { stopStory(); return; }
      let idx = activeAct ? STORY_ACTS.findIndex((x) => x.id === activeAct!.id) : 0;
      selectAct(idx);
      btnPlay.innerHTML = '&#9208; Pause';
      storyTimer = window.setInterval(() => {
        idx += 1;
        if (idx >= STORY_ACTS.length) { stopStory(); return; }
        selectAct(idx);
      }, 3500);
    });
  }

  pillsWrap.innerHTML = keys
    .map((k) => {
      const s = seriesMap[k];
      return `<button type="button" class="pill${k === activeKey ? ' active' : ''}" data-key="${k}"><span class="legend-dot" style="background:${s.color}"></span>${s.short_label} (${s.clade_count})</button>`;
    })
    .join('');
  pillsWrap.querySelectorAll<HTMLButtonElement>('.pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeKey = btn.dataset.key!;
      pillsWrap.querySelectorAll('.pill').forEach((b) => b.classList.toggle('active', (b as HTMLElement).dataset.key === activeKey));
      render();
    });
  });

  function valsFor(s: LttSeries): (number | null)[] {
    if (metric === 'rate') {
      return smooth === 'raw' ? s.raw_rate_per_100 : smooth === 'light' ? s.light_rate_per_100 : s.ci_rate_per_100;
    }
    return smooth === 'raw' ? s.raw_per_century : smooth === 'light' ? s.light_smoothed_per_century : s.ci_smoothed_per_century;
  }

  function renderMain() {
    chartEl.innerHTML = '';
    const W = Math.max(320, chartEl.clientWidth || 920);
    const H = 370;
    const m = { top: 26, right: 24, bottom: 38, left: 54 };

    const svg = d3.select(chartEl).append('svg').attr('viewBox', `0 0 ${W} ${H}`).style('width', '100%').style('height', 'auto');
    const x = d3.scaleLinear().domain([bins[0], bins[bins.length - 1]]).range([m.left, W - m.right]);

    if (metric === 'share') {
      const stackKeys = STACK_KEYS.filter((k) => seriesMap[k]);
      const rows = bins.map((year, i) => {
        const obj: Record<string, number> = { year };
        let sum = 0;
        for (const k of stackKeys) {
          const v = Math.max(0, Number(valsFor(seriesMap[k])[i] ?? 0));
          obj[k] = v;
          sum += v;
        }
        for (const k of stackKeys) obj[k] = sum > 0 ? (obj[k] / sum) * 100 : 0;
        return obj;
      });
      const y = d3.scaleLinear().domain([0, 100]).range([H - m.bottom, m.top]);
      const stacked = d3.stack<Record<string, number>>().keys(stackKeys)(rows);
      const area = d3.area<d3.SeriesPoint<Record<string, number>>>()
        .x((d) => x(d.data.year))
        .y0((d) => y(d[0]))
        .y1((d) => y(d[1]))
        .curve(d3.curveMonotoneX);

      svg.selectAll('path.stack-area')
        .data(stacked)
        .join('path')
        .attr('d', area)
        .attr('fill', (d) => seriesMap[d.key].color)
        .attr('fill-opacity', 0.85)
        .on('mousemove', (ev, d) => showTip(ev, `<strong>${seriesMap[d.key].label}</strong><br/>Share of new dated subclades per 400-yr bin`))
        .on('mouseleave', hideTip);

      svg.append('g').attr('transform', `translate(0,${H - m.bottom})`).call(d3.axisBottom(x).ticks(8).tickFormat((d) => fmtYear(Number(d))));
      svg.append('g').attr('transform', `translate(${m.left},0)`).call(d3.axisLeft(y).ticks(5).tickFormat((d) => `${d}%`));
      titleEl.textContent = 'Share of New Maternal Subclades by Macro-Haplogroup (24,000 BCE – 1600 CE)';
      subEl.textContent = 'Normalized per 400-year bin across all major world mtDNA branches';
      return;
    }

    const s = seriesMap[activeKey] || seriesMap.ALL;
    const ys = valsFor(s);
    const pts = bins.map((b, i) => ({ year: b, val: ys[i] })).filter((d): d is { year: number; val: number } => d.val !== null && d.val !== undefined);
    const maxY = d3.max(pts, (d) => d.val) ?? 1;
    const y = d3.scaleLinear().domain([0, maxY * 1.15]).nice().range([H - m.bottom, m.top]);

    if (showClimate) {
      MTDNA_CLIMATE_HORIZONS.forEach((h, i) => {
        const x1 = Math.max(m.left, x(h.start));
        const x2 = Math.min(W - m.right, x(h.end));
        if (x2 <= x1) return;
        svg.append('rect').attr('x', x1).attr('y', m.top).attr('width', x2 - x1).attr('height', H - m.top - m.bottom).attr('fill', h.color).attr('fill-opacity', 0.16);
        svg.append('text').attr('x', (x1 + x2) / 2).attr('y', m.top + 11 + (i % 2) * 11).attr('text-anchor', 'middle').attr('font-size', 9.5).attr('fill', 'var(--muted)').text(h.label);
      });
    }

    if (activeAct) {
      const x1 = Math.max(m.left, x(activeAct.start));
      const x2 = Math.min(W - m.right, x(activeAct.end));
      svg.append('rect').attr('x', x1).attr('y', m.top).attr('width', Math.max(2, x2 - x1)).attr('height', H - m.top - m.bottom).attr('fill', activeAct.accentColor).attr('fill-opacity', 0.11).attr('stroke', activeAct.accentColor).attr('stroke-dasharray', '4,3');
    }

    svg.append('g').attr('class', 'grid').attr('transform', `translate(${m.left},0)`).call(d3.axisLeft(y).ticks(5).tickSize(-(W - m.left - m.right)).tickFormat(() => '')).call((g) => g.select('.domain').remove()).call((g) => g.selectAll('line').attr('stroke', 'var(--border)').attr('stroke-opacity', 0.6));

    if (smooth !== 'raw' && metric === 'splits') {
      const bw = Math.max(2, (W - m.left - m.right) / bins.length - 1);
      svg.selectAll('rect.raw-bar')
        .data(bins.map((b, i) => ({ year: b, val: s.raw_per_century[i] })))
        .join('rect')
        .attr('x', (d) => x(d.year) - bw / 2)
        .attr('y', (d) => y(d.val))
        .attr('width', bw)
        .attr('height', (d) => Math.max(0, y(0) - y(d.val)))
        .attr('fill', s.color)
        .attr('fill-opacity', 0.14);
    }

    const line = d3.line<{ year: number; val: number }>().x((d) => x(d.year)).y((d) => y(d.val)).curve(smooth === 'raw' ? d3.curveLinear : d3.curveMonotoneX);
    const area = d3.area<{ year: number; val: number }>().x((d) => x(d.year)).y0(y(0)).y1((d) => y(d.val)).curve(smooth === 'raw' ? d3.curveLinear : d3.curveMonotoneX);
    svg.append('path').datum(pts).attr('d', area).attr('fill', s.color).attr('fill-opacity', 0.12);
    svg.append('path').datum(pts).attr('d', line).attr('fill', 'none').attr('stroke', s.color).attr('stroke-width', 2.4);

    svg.selectAll('circle.pt')
      .data(pts)
      .join('circle')
      .attr('cx', (d) => x(d.year))
      .attr('cy', (d) => y(d.val))
      .attr('r', 3)
      .attr('fill', s.color)
      .attr('fill-opacity', 0.01)
      .on('mousemove', (ev, d) => {
        showTip(ev, `<strong>${s.short_label} &middot; ${fmtYear(d.year)}</strong><br/>${metric === 'rate' ? `Branching rate: <b>${d.val.toFixed(2)}%</b> per active line / 400 yrs` : `Estimated new subclades: <b>${d.val.toFixed(2)}</b>`}`);
      })
      .on('mouseleave', hideTip);

    // Invisible wide hover overlay
    svg.append('rect').attr('x', m.left).attr('y', m.top).attr('width', W - m.left - m.right).attr('height', H - m.top - m.bottom).attr('fill', 'transparent').on('mousemove', (ev) => {
      const [mx] = d3.pointer(ev);
      const yr = x.invert(mx);
      const nearest = pts.reduce((best, cur) => (Math.abs(cur.year - yr) < Math.abs(best.year - yr) ? cur : best), pts[0]);
      if (nearest) {
        showTip(ev, `<strong>${s.short_label} &middot; ${fmtYear(nearest.year)}</strong><br/>${metric === 'rate' ? `Branching rate: <b>${nearest.val.toFixed(2)}%</b> per active line / 400 yrs` : `New dated subclades: <b>${nearest.val.toFixed(2)}</b>`}`);
      }
    }).on('mouseleave', hideTip);

    svg.append('g').attr('transform', `translate(0,${H - m.bottom})`).call(d3.axisBottom(x).ticks(8).tickFormat((d) => fmtYear(Number(d))));
    svg.append('g').attr('transform', `translate(${m.left},0)`).call(d3.axisLeft(y).ticks(5).tickFormat((d) => (metric === 'rate' ? `${d}%` : String(d))));

    titleEl.textContent = metric === 'rate' ? `Per-Lineage Maternal Growth Rate — ${s.label}` : `New Maternal Subclades per 400 Years — ${s.label}`;
    subEl.textContent = `${s.clade_count} dated subclades plotted (${smooth === 'ci' ? '68% CI Gaussian' : smooth === 'light' ? 'Light 440-yr smoothing' : 'Raw point TMRCAs'})`;
  }

  function renderCumulative() {
    cumEl.innerHTML = '';
    const s = seriesMap[activeKey] || seriesMap.ALL;
    const W = Math.max(300, cumEl.clientWidth || 440);
    const H = 220;
    const m = { top: 18, right: 16, bottom: 32, left: 46 };
    const svg = d3.select(cumEl).append('svg').attr('viewBox', `0 0 ${W} ${H}`).style('width', '100%').style('height', 'auto');
    const x = d3.scaleLinear().domain([bins[0], bins[bins.length - 1]]).range([m.left, W - m.right]);
    const y = d3.scaleLinear().domain([0, (d3.max(s.cumulative_clades) || 1) * 1.08]).nice().range([H - m.bottom, m.top]);
    const pts = bins.map((b, i) => ({ year: b, val: s.cumulative_clades[i] }));
    svg.append('path').datum(pts).attr('d', d3.area<{ year: number; val: number }>().x((d) => x(d.year)).y0(y(0)).y1((d) => y(d.val)).curve(d3.curveMonotoneX)).attr('fill', s.color).attr('fill-opacity', 0.14);
    svg.append('path').datum(pts).attr('d', d3.line<{ year: number; val: number }>().x((d) => x(d.year)).y((d) => y(d.val)).curve(d3.curveMonotoneX)).attr('fill', 'none').attr('stroke', s.color).attr('stroke-width', 2);
    svg.append('g').attr('transform', `translate(0,${H - m.bottom})`).call(d3.axisBottom(x).ticks(5).tickFormat((d) => fmtYear(Number(d))));
    svg.append('g').attr('transform', `translate(${m.left},0)`).call(d3.axisLeft(y).ticks(4));
  }

  function renderTakeaways() {
    const peaks = data.ltt.detected_peaks.slice(0, 3);
    const pre = data.ltt.pre_window_clades;
    takeEl.innerHTML = `
      <li><strong>Deep pre-LGM backbone:</strong> <strong>${pre}</strong> major clades (including <code>L</code>, <code>L0–L3</code>, <code>M</code>, <code>N</code>, <code>R</code>, <code>U</code>, <code>U5</code>) formed before 24,000 BCE.</li>
      <li><strong>Peak diversification waves:</strong> ${peaks.map((p) => `${fmtYear(p.year)} (~${p.smoothed_splits.toFixed(1)} splits/bin)`).join(' &middot; ')}.</li>
      <li><strong>Female continuity vs. Y-DNA:</strong> Compare with the <a href="https://davrock.github.io/ydna-world-atlas/" target="_blank" rel="noopener">World Y-DNA Atlas</a> — Bronze Age Y-lineages collapse violently around 3000–2000 BCE while maternal lineages diversify smoothly from the Post-Glacial through the Neolithic.</li>
    `;
  }

  function setMetric(m: MetricMode) {
    metric = m;
    btnShare?.classList.toggle('active', m === 'share');
    btnSplits?.classList.toggle('active', m === 'splits');
    btnRate?.classList.toggle('active', m === 'rate');
    render();
  }

  btnShare?.addEventListener('click', () => setMetric('share'));
  btnSplits?.addEventListener('click', () => setMetric('splits'));
  btnRate?.addEventListener('click', () => setMetric('rate'));
  chkClimate?.addEventListener('change', () => { showClimate = chkClimate.checked; render(); });
  smoothSel?.addEventListener('change', () => { smooth = smoothSel.value as SmoothMode; render(); });

  function render() {
    renderMain();
    renderCumulative();
    renderTakeaways();
  }

  render();
  return { render };
}
