import type { AtlasData, LookupClade, MajorClade } from './types';
import { fmtYear, initLttModule } from './charts/ltt';
import { initPhyloExplorerModule } from './charts/phyloExplorer';
import { initGeoExplorerModule } from './charts/geoExplorer';
import { initMrcaCalculator, type MrcaCompareController } from './utils/mrcaCompare';
import { downloadCsv, downloadJson, exportSvgWithCitation } from './utils/researchExport';
import { enableHistory, mountCiteButton, readUrlState, syncUrlState, wireShareButton } from './utils/atlasTools';
import { initThemeToggle } from './utils/editorialAtlas';
import { findNearestBurials, orientRootFirst, type UrlState } from './utils/lineage';
import { esc, initCladeSearch, mountSuiteNav, setSuiteClade, type CladeCardModel, type CladeSearch } from './utils/suite';

function createTooltip() {
  const tip = document.getElementById('tooltip')!;
  function showTip(ev: MouseEvent, html: string) {
    tip.innerHTML = html;
    tip.hidden = false;
    const pad = 14;
    const rect = tip.getBoundingClientRect();
    let x = ev.clientX + pad;
    let y = ev.clientY + pad;
    if (x + rect.width > window.innerWidth - 10) x = ev.clientX - rect.width - pad;
    if (y + rect.height > window.innerHeight - 10) y = ev.clientY - rect.height - pad;
    tip.style.left = `${Math.max(8, x)}px`;
    tip.style.top = `${Math.max(8, y)}px`;
  }
  function showTipAtEl(el: HTMLElement, html: string) {
    tip.innerHTML = html;
    tip.hidden = false;
    const r = el.getBoundingClientRect();
    const tr = tip.getBoundingClientRect();
    tip.style.left = `${Math.min(Math.max(8, r.left), window.innerWidth - tr.width - 10)}px`;
    tip.style.top = `${r.bottom + 8 + tr.height < window.innerHeight ? r.bottom + 8 : Math.max(8, r.top - tr.height - 8)}px`;
  }
  function hideTip() {
    tip.hidden = true;
  }
  return { showTip, showTipAtEl, hideTip };
}

function hydrateSummary(data: AtlasData) {
  const { meta } = data;
  const set = (id: string, text: string) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };
  const knownPct = Math.round((meta.global_known_origin_testers / Math.max(1, meta.global_world_testers)) * 100);
  const ieH = data.major_clades.find((c) => c.clade === 'H')?.countries.find((r) => r.country === 'Ireland');
  const ieU5 = data.major_clades.find((c) => c.clade === 'U5')?.countries.find((r) => r.country === 'Ireland');

  set('hdr-global-testers', meta.global_world_testers.toLocaleString());
  set('hdr-tree-ver', meta.tree_name);
  set('ov-total', meta.global_world_testers.toLocaleString());

  set('kpi-global', meta.global_world_testers.toLocaleString());
  set('kpi-global-sub', `${meta.global_known_origin_testers.toLocaleString()} (${knownPct}%) listed origin`);
  set('kpi-clades', String(meta.discover_clades_loaded));
  set('kpi-clades-sub', `${meta.discover_clades_expanded} world backbone nodes expanded`);
  set('kpi-ancient', meta.ancient_total.toLocaleString());
  set('kpi-ancient-sub', `♀ ${meta.ancient_female_count.toLocaleString()} · ♂ ${meta.ancient_male_count.toLocaleString()} (${meta.ancient_geocoded.toLocaleString()} mapped)`);
  set('kpi-ireland', ieH?.prevalence_pct ? `H ${ieH.prevalence_pct.toFixed(0)}%` : 'H 43%');
  set('kpi-ireland-sub', ieU5?.prevalence_pct ? `U5 ${ieU5.prevalence_pct.toFixed(1)}% · Balanced mosaic` : 'Balanced maternal mosaic');
  const hvrPct = data.phylogeny.variant_stats.total_own_variants
    ? Math.round(((data.phylogeny.variant_stats.by_rate.Fast || 0) / data.phylogeny.variant_stats.total_own_variants) * 100)
    : 0;
  set('kpi-fast', `${hvrPct}% fast`);
  set('kpi-fast-sub', `${data.phylogeny.variant_stats.total_own_variants.toLocaleString()} defining variants tracked`);
  set('ftr-ver', meta.tree_name);
  set('ftr-date', meta.generated_at_utc.slice(0, 10));
}

function hydrateOverview(data: AtlasData, onJumpClade: (clade: string) => void) {
  const total = data.meta.global_world_testers;
  const mcMap = new Map(data.major_clades.map((c) => [c.clade, c]));
  const rootBar = document.getElementById('overview-root-bar');
  const segKeys = ['H', 'U', 'J', 'T', 'K', 'M', 'L0', 'V', 'I'];
  if (rootBar) {
    rootBar.innerHTML = segKeys
      .map((k) => mcMap.get(k))
      .filter((c): c is MajorClade => Boolean(c))
      .map((c) => {
        const pct = (c.global_testers / total) * 100;
        return `<button type="button" class="root-seg" data-clade="${esc(c.clade)}" style="flex:${Math.max(4, pct).toFixed(1)} 1 0;background:${c.color};" title="${esc(c.label)}: ${c.global_testers.toLocaleString()} (${pct.toFixed(1)}%)"><span>${esc(c.clade)} ${pct >= 7 ? `${pct.toFixed(0)}%` : ''}</span></button>`;
      })
      .join('');
    rootBar.querySelectorAll<HTMLButtonElement>('.root-seg').forEach((b) => {
      b.addEventListener('click', () => onJumpClade(b.dataset.clade!));
    });
  }

  const grid = document.getElementById('overview-branches');
  const cards = ['H', 'U5', 'K', 'J', 'T', 'V', 'I', 'W', 'X', 'D', 'A', 'L0', 'U5b1d1a5'];
  if (grid) {
    grid.innerHTML = cards
      .map((k) => mcMap.get(k))
      .filter((c): c is MajorClade => Boolean(c))
      .map((c) => {
        const pct = (c.global_testers / total) * 100;
        return `<button type="button" class="branch-mini-card" data-clade="${esc(c.clade)}"><div class="branch-mini-top"><span><span class="legend-dot" style="background:${c.color};width:8px;height:8px;margin-right:4px;"></span>${esc(c.clade)}</span><span>${pct >= 0.1 ? `${pct.toFixed(1)}%` : '<0.1%'}</span></div><div class="branch-mini-sub">${c.global_testers.toLocaleString()} &middot; ${fmtYear(c.tmrca_mean)}</div></button>`;
      })
      .join('');
    grid.querySelectorAll<HTMLButtonElement>('.branch-mini-card').forEach((b) => {
      b.addEventListener('click', () => onJumpClade(b.dataset.clade!));
    });
  }
}

function setupTabs(onTab: (idx: number, push: boolean) => void) {
  const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  const panels = Array.from(document.querySelectorAll<HTMLElement>('[role="tabpanel"]'));
  function activate(idx: number, push = true) {
    const safe = Math.max(0, Math.min(tabs.length - 1, idx));
    tabs.forEach((t, i) => {
      const active = i === safe;
      t.setAttribute('aria-selected', String(active));
      t.tabIndex = active ? 0 : -1;
      t.classList.toggle('active', active);
    });
    panels.forEach((p, i) => { p.hidden = i !== safe; });
    onTab(safe, push);
  }
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => activate(i, true));
    t.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowRight') activate((i + 1) % tabs.length, true);
      else if (ev.key === 'ArrowLeft') activate((i - 1 + tabs.length) % tabs.length, true);
    });
  });
  return { activate };
}

function createLookup(
  data: AtlasData,
  actions: {
    jumpPhylo: (c: string) => void;
    jumpGeo: (c: string) => void;
    jumpAncient: (sample?: string) => void;
    jumpCompare: (c: string) => void;
  },
): CladeSearch {
  const major = new Map<string, MajorClade>(data.major_clades.map((c) => [c.clade, c]));
  const paths = new Map(data.lookup.clades.map((c) => [c.clade, orientRootFirst(c.ancestors, c.clade)]));
  const countries = Array.from(
    new Map(
      data.major_clades.flatMap((mc) => mc.countries.filter((r) => r.count > 0).map((r) => [r.country, { country: r.country, testers: r.ftdna_denominator ?? r.count, topClade: mc.clade }])),
    ).values(),
  );

  function model(clade: string): CladeCardModel | null {
    const c = data.lookup.clades.find((x: LookupClade) => x.clade.toLowerCase() === clade.trim().toLowerCase());
    if (!c) return null;
    const path = paths.get(c.clade) ?? [c.clade];
    let featured = major.get(c.clade);
    if (!featured) {
      for (let i = path.length - 1; i >= 0; i--) {
        if (major.has(path[i])) { featured = major.get(path[i]); break; }
      }
    }
    const allAnc = [...data.ancient.geocoded, ...data.ancient.pending_coords];
    const nearest = findNearestBurials(path, allAnc, (k) => paths.get(k), 4);
    const pct = (c.testers / Math.max(1, data.meta.global_world_testers)) * 100;
    return {
      clade: c.clade,
      title: featured && featured.clade === c.clade ? featured.label : c.clade,
      region: featured?.region_tag,
      formed: c.formed_mean,
      tmrca: c.tmrca_mean,
      testers: c.testers,
      testersLabel: 'mtFull Sequence testers',
      extraStat: { value: `${pct >= 0.1 ? pct.toFixed(1) : '<0.1'}%`, label: 'Share of global kits' },
      path,
      nearest,
      countries: featured
        ? {
            of: featured.clade,
            rows: featured.countries
              .filter((r) => !r.is_diaspora && r.prevalence_pct !== null && r.count > 0)
              .slice(0, 6)
              .map((r) => ({ country: r.country, pct: r.prevalence_pct!, count: r.count })),
          }
        : null,
      actions: [
        { label: 'View in Tree', run: () => actions.jumpPhylo(c.clade) },
        ...(major.has(c.clade) ? [{ label: 'Top Homelands', run: () => actions.jumpGeo(c.clade) }] : []),
      ],
    };
  }

  return initCladeSearch({
    current: 'mtdna-world',
    clades: data.lookup.clades,
    testersOf: (c) => c.testers,
    model,
    scope: 'Covers the global Mitotree backbone rooted at L.',
    examples: ['H', 'U5', 'K', 'J', 'L0', 'U5b1d1a5'],
    surprise: ['U5b1d1a5', 'U5b1', 'H1', 'K', 'V', 'L0', 'D', 'X', 'T', 'I', 'W'],
    getBurials: () => [...data.ancient.geocoded, ...data.ancient.pending_coords],
    getCountries: () => countries,
    onSelectBurial: (code) => actions.jumpAncient(code),
    onSelectCountry: (c) => actions.jumpGeo(c.topClade || 'H'),
    onCompare: (clade) => actions.jumpCompare(clade),
  });
}

async function boot() {
  mountSuiteNav('mtdna-world');
  initThemeToggle('theme-toggle-btn');

  const glossaryBtn = document.getElementById('glossary-toggle-btn');
  const glossaryPanel = document.getElementById('glossary-panel');
  const glossaryClose = document.getElementById('glossary-close-btn');
  glossaryBtn?.addEventListener('click', () => { if (glossaryPanel) glossaryPanel.hidden = !glossaryPanel.hidden; });
  glossaryClose?.addEventListener('click', () => { if (glossaryPanel) glossaryPanel.hidden = true; });

  const { showTip, showTipAtEl, hideTip } = createTooltip();
  const baseData = (await fetch('./data/mtdna-world-atlas.core.json').then((r) => r.json())) as Omit<AtlasData, 'ancient'>;
  const restData = (await fetch('./data/mtdna-world-atlas.rest.json').then((r) => r.json())) as Pick<AtlasData, 'ancient'>;
  const data: AtlasData = { ...baseData, ...restData };

  hydrateSummary(data);
  const citeText = `World mtDNA Atlas (${data.meta.tree_name}, accessed ${data.meta.generated_at_utc.slice(0, 10)}). Aggregate public statistics from FamilyTreeDNA Discover Mitotree. https://davrock.github.io/mtdna-world-atlas/`;
  document.getElementById('cite-atlas-btn')?.addEventListener('click', () => {
    void navigator.clipboard?.writeText(citeText);
  });
  mountCiteButton(citeText);
  wireShareButton('share-view-btn');

  const tabNames = ['ltt', 'phylo', 'ancient', 'global', 'compare'] as const;
  let ancientReady = false;
  let ancientApi: { focusSample: (code: string) => void; filterBucket: (b: string | null) => void } | null = null;
  let mrcaCtrl: MrcaCompareController | null = null;

  const ensureAncient = async (sample?: string) => {
    if (!ancientReady) {
      const mod = await import('./charts/ancientMap');
      ancientApi = await mod.initAncientMapModule(data, showTip, hideTip, (code) => {
        if (code) syncUrlState('ancient', null, { sample: code });
      });
      ancientReady = true;
    }
    if (sample && ancientApi) ancientApi.focusSample(sample);
  };

  let phyloApi: ReturnType<typeof initPhyloExplorerModule> | null = null;
  let geoApi: ReturnType<typeof initGeoExplorerModule> | null = null;

  const tabCtrl = setupTabs((idx, push) => {
    const tName = tabNames[idx];
    if (push) syncUrlState(tName);
    if (tName === 'ancient') void ensureAncient();
    if (tName === 'phylo') phyloApi?.render();
    if (tName === 'global') geoApi?.render();
  });

  const jumpCompare = (clade: string) => {
    tabCtrl.activate(tabNames.indexOf('compare'), true);
    mrcaCtrl?.setPair(clade, '', true);
  };

  initLttModule(data, showTip, hideTip);
  phyloApi = initPhyloExplorerModule(data, showTip, hideTip, jumpCompare);
  geoApi = initGeoExplorerModule(data, showTip, hideTip, jumpCompare);

  const majorMap = new Map(data.major_clades.map((c) => [c.clade, c]));
  mrcaCtrl = initMrcaCalculator({
    atlasId: 'mtdna-world',
    rootClade: 'L',
    testersLabel: 'Global testers',
    defaultA: 'H',
    defaultB: 'U5',
    refYear: Number(data.meta.generated_at_utc.slice(0, 4)) || 2026,
    presets: [
      { a: 'H', b: 'U5', label: 'H vs U5' },
      { a: 'U5a', b: 'U5b', label: 'U5a vs U5b' },
      { a: 'L0', b: 'L3', label: 'L0 vs L3' },
      { a: 'M', b: 'N', label: 'M vs N' },
      { a: 'U5b1d1a5', b: 'K', label: 'U5b1d1a5 vs K' },
    ],
    getClades: () =>
      data.lookup.clades.map((c) => ({
        clade: c.clade,
        label: majorMap.get(c.clade)?.label,
        testers: c.testers,
        tmrcaMean: c.tmrca_mean,
        formedMean: c.formed_mean,
        color: majorMap.get(c.clade)?.color,
        ancestors: c.ancestors,
      })),
    getBurials: () => [...data.ancient.geocoded, ...data.ancient.pending_coords],
    getCountriesForPath: (path, clade) => {
      let hit = majorMap.get(clade);
      let inherited = false;
      if (!hit) {
        for (let i = path.length - 1; i >= 0; i--) {
          if (majorMap.has(path[i])) { hit = majorMap.get(path[i]); inherited = true; break; }
        }
      }
      if (!hit) return null;
      return {
        ofClade: hit.clade,
        isInherited: inherited,
        rows: hit.countries
          .filter((r) => !r.is_diaspora && r.count > 0)
          .map((r) => ({ country: r.country, count: r.count, prevalencePct: r.prevalence_pct, isDiaspora: r.is_diaspora })),
      };
    },
    onOpenBurial: (code) => {
      tabCtrl.activate(tabNames.indexOf('ancient'), true);
      void ensureAncient(code);
    },
  });

  // Export buttons
  document.getElementById('export-geo-csv')?.addEventListener('click', () => {
    downloadCsv(
      'mtdna-world-heatmap.csv',
      ['Country', 'Clade', 'Count', 'Denominator', 'SharePct', 'EstLivingCarriers'],
      data.heatmap.cells.map((c) => [c.country, c.clade, c.count, c.denominator, c.prevalence_pct, c.est_living_carriers]),
    );
  });
  document.getElementById('export-geo-png')?.addEventListener('click', () => {
    const svg = document.querySelector('#geo-bar-chart svg') as SVGSVGElement | null;
    if (svg) void exportSvgWithCitation(svg, 'mtdna-world-homelands', 'png', `World mtDNA Atlas · ${data.meta.tree_name}`);
  });
  document.getElementById('export-geo-json')?.addEventListener('click', () => {
    downloadJson('mtdna-world-homelands.json', { atlas: 'mtdna-world-atlas', tree_name: data.meta.tree_name, generated_at_utc: data.meta.generated_at_utc }, { heatmap: data.heatmap, major_clades: data.major_clades });
  });
  document.getElementById('export-ltt-json')?.addEventListener('click', () => {
    downloadJson('mtdna-world-ltt.json', { atlas: 'mtdna-world-atlas', tree_name: data.meta.tree_name, generated_at_utc: data.meta.generated_at_utc }, data.ltt);
  });
  document.getElementById('export-ltt-svg')?.addEventListener('click', () => {
    const svg = document.querySelector('#ltt-chart svg') as SVGSVGElement | null;
    if (svg) void exportSvgWithCitation(svg, 'mtdna-world-ltt', 'svg', `World mtDNA Atlas · ${data.meta.tree_name}`);
  });
  document.getElementById('export-ltt-png')?.addEventListener('click', () => {
    const svg = document.querySelector('#ltt-chart svg') as SVGSVGElement | null;
    if (svg) void exportSvgWithCitation(svg, 'mtdna-world-ltt', 'png', `World mtDNA Atlas · ${data.meta.tree_name}`);
  });
  document.getElementById('export-sunburst-svg')?.addEventListener('click', () => {
    const svg = document.querySelector('#phylo-sunburst svg') as SVGSVGElement | null;
    if (svg) void exportSvgWithCitation(svg, 'mtdna-world-sunburst', 'svg', `World mtDNA Atlas · Mitotree Sunburst`);
  });
  document.getElementById('export-sunburst-png')?.addEventListener('click', () => {
    const svg = document.querySelector('#phylo-sunburst svg') as SVGSVGElement | null;
    if (svg) void exportSvgWithCitation(svg, 'mtdna-world-sunburst', 'png', `World mtDNA Atlas · Mitotree Sunburst`);
  });

  const lookup = createLookup(data, {
    jumpPhylo: (c) => { tabCtrl.activate(tabNames.indexOf('phylo'), true); phyloApi?.zoomToClade(c); },
    jumpGeo: (c) => { tabCtrl.activate(tabNames.indexOf('global'), true); geoApi?.selectClade(c); },
    jumpAncient: (sample) => { tabCtrl.activate(tabNames.indexOf('ancient'), true); void ensureAncient(sample); },
    jumpCompare,
  });

  hydrateOverview(data, (clade) => lookup.open(clade, '', true));
  document.querySelectorAll<HTMLElement>('.kpi-card.has-tip').forEach((card) => {
    const txt = card.dataset.tip;
    if (!txt) return;
    card.addEventListener('mousemove', (ev) => showTip(ev, txt));
    card.addEventListener('mouseleave', hideTip);
    card.addEventListener('focus', () => showTipAtEl(card, txt));
    card.addEventListener('blur', hideTip);
  });

  const applyState = (st: UrlState) => {
    if (st.tab) {
      const idx = tabNames.indexOf(st.tab as (typeof tabNames)[number]);
      if (idx >= 0) tabCtrl.activate(idx, false);
    }
    if (st.tab === 'compare' && (st.a || st.b)) mrcaCtrl?.setPair(st.a || 'H', st.b || 'U5', false);
    if (st.tab === 'ancient' && st.sample) void ensureAncient(st.sample);
    if (st.clade) lookup.openFromUrl(st.clade, st.via);
    else setSuiteClade(null);
  };
  applyState(readUrlState());
  enableHistory(applyState);

  document.body.dataset.atlasReady = 'true';
}

void boot();
