/**
 * Lazy-loaded Ancient Co-Burial Site Explorer & Dual-Lineage (mtDNA x Y-DNA) Intelligence.
 * Imported SOLELY from src/charts/ancientMap.ts so it stays out of the initial SPA bundle.
 */
import {
  summarizeAncientSites,
  summarizeDualLineagePairs,
  type AncientSiteRecord,
  type AncientSiteSummary,
} from './lineage';
import { downloadCsv } from './researchExport';
import { esc, year } from './suite';

export interface AncientInsightsConfig {
  containerId?: string;
  atlasSlug: string;
  samples: AncientSiteRecord[];
  mappedClades?: Set<string>;
  onFilterSite: (site: string, country: string) => void;
  onFilterDualLineage?: (mtGroup: string, yPrefix: string) => void;
  onComparePair?: (cladeA: string, cladeB: string) => void;
}

export interface AncientInsightsController {
  clearActiveDual: () => void;
  setActiveDual: (key: string | null) => void;
}

export function mountAncientInsights(cfg: AncientInsightsConfig): AncientInsightsController {
  const root = document.getElementById(cfg.containerId ?? 'anc-sites-explorer');
  if (!root) return { clearActiveDual: () => {}, setActiveDual: () => {} };

  const allSites: AncientSiteSummary[] = summarizeAncientSites(cfg.samples, {
    minSamples: 2,
    multiCladeOnly: false,
    limit: 120,
  });
  const dualPairs = summarizeDualLineagePairs(cfg.samples, 12);

  let searchQuery = '';
  let multiOnly = true;
  let shownLimit = 8;
  let activeDualKey: string | null = null;

  root.innerHTML = `
    ${
      dualPairs.length
        ? `<div class="anc-dual-section">
            <div class="anc-dual-head">
              <div>
                <h3 style="margin:0;font-size:0.96rem;">Dual-Lineage Co-Occurrence (mtDNA &times; Paired Y-DNA)</h3>
                <span class="small-note" style="margin:0;">Click any maternal &times; paternal pairing observed in ancient male burials to filter the map</span>
              </div>
              <span class="badge-neutral">${dualPairs.reduce((a, p) => a + p.count, 0).toLocaleString()} top pairings</span>
            </div>
            <div class="anc-dual-strip" role="group" aria-label="Filter by mtDNA and paired Y-DNA lineage">
              ${dualPairs
                .map((p) => {
                  const key = `${p.mtdna}|${p.ydna}`;
                  const eraTxt = p.eras.length ? ` · ${p.eras.join('–')}` : '';
                  return `<button type="button" class="anc-dual-chip" data-dual-key="${esc(key)}" data-dual-mt="${esc(p.mtdna)}" data-dual-y="${esc(p.ydna)}" aria-pressed="false" title="Filter burials carrying mtDNA ${esc(p.mtdna)} with Y-DNA ${esc(p.ydna)}${esc(eraTxt)}"><span><code>${esc(p.mtdna)}</code> &times; <code>${esc(p.ydna)}</code></span><span class="anc-dual-meta">${p.count}${p.eras[0] ? ` · ${esc(p.eras[0])}` : ''}</span></button>`;
                })
                .join('')}
            </div>
          </div>`
        : ''
    }
    <div class="anc-sites-head">
      <div>
        <h3 style="margin:0;">Co-Burial Cemeteries &amp; Multi-Clade Archaeological Sites</h3>
        <span class="small-note" style="margin:0;" id="anc-sites-subtitle">Showing multi-clade cemeteries with shared maternal &amp; paternal ancestry</span>
      </div>
      <div class="anc-sites-toolbar">
        <input type="search" id="anc-site-filter" placeholder="Filter site or country..." aria-label="Filter archaeological sites" />
        <button type="button" class="btn-secondary anc-multi-toggle" id="anc-site-multi-toggle" aria-pressed="true">Multi-Clade Only</button>
        <button type="button" class="export-btn" id="anc-site-export-csv">Export Sites CSV</button>
      </div>
    </div>
    <div id="anc-sites-strip" class="anc-sites-grid"></div>
    <div class="anc-sites-more-wrap" id="anc-sites-more-wrap" hidden>
      <button type="button" class="btn-secondary" id="anc-sites-more-btn">Show More Sites</button>
    </div>
  `;

  const filterInput = root.querySelector<HTMLInputElement>('#anc-site-filter');
  const multiBtn = root.querySelector<HTMLButtonElement>('#anc-site-multi-toggle');
  const exportBtn = root.querySelector<HTMLButtonElement>('#anc-site-export-csv');
  const gridEl = root.querySelector<HTMLElement>('#anc-sites-strip');
  const moreWrap = root.querySelector<HTMLElement>('#anc-sites-more-wrap');
  const moreBtn = root.querySelector<HTMLButtonElement>('#anc-sites-more-btn');
  const subEl = root.querySelector<HTMLElement>('#anc-sites-subtitle');
  const dualBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('.anc-dual-chip'));

  const syncDualButtons = () => {
    dualBtns.forEach((b) => {
      b.setAttribute('aria-pressed', b.dataset.dualKey === activeDualKey ? 'true' : 'false');
    });
  };

  dualBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.dualKey || null;
      const mt = btn.dataset.dualMt || '';
      const yd = btn.dataset.dualY || '';
      if (activeDualKey === key) {
        activeDualKey = null;
        syncDualButtons();
        cfg.onFilterDualLineage?.('', '');
      } else {
        activeDualKey = key;
        syncDualButtons();
        cfg.onFilterDualLineage?.(mt, yd);
      }
    });
  });

  function getFiltered(): AncientSiteSummary[] {
    const q = searchQuery.trim().toLowerCase();
    return allSites.filter((s) => {
      if (multiOnly && s.clades.length < 2) return false;
      if (!q) return true;
      return (
        s.site.toLowerCase().includes(q) ||
        s.country.toLowerCase().includes(q) ||
        s.clades.some((c) => c.clade.toLowerCase().includes(q)) ||
        s.ydnaTop.some((y) => y.clade.toLowerCase().includes(q))
      );
    });
  }

  function renderSites() {
    if (!gridEl) return;
    const list = getFiltered();
    const visible = list.slice(0, shownLimit);

    if (subEl) {
      subEl.textContent = `${list.length.toLocaleString()} archaeological sites (${multiOnly ? '2+ maternal clades' : '2+ burials'})`;
    }

    if (!visible.length) {
      gridEl.innerHTML = `<p class="small-note" style="grid-column:1 / -1;">No sites match those filters. Clear the search or turn off Multi-Clade Only.</p>`;
      if (moreWrap) moreWrap.hidden = true;
      return;
    }

    gridEl.innerHTML = visible
      .map((s) => {
        const span =
          s.minYear !== null && s.maxYear !== null
            ? s.minYear === s.maxYear
              ? year(s.minYear)
              : `${year(s.minYear)} – ${year(s.maxYear)}`
            : 'Undated';
        const barSegs = s.clades
          .map((c) => {
            const pct = (c.count / Math.max(1, s.count)) * 100;
            return `<span style="width:${pct.toFixed(1)}%;background:${esc(c.color)};" title="${esc(c.clade)}: ${c.count}"></span>`;
          })
          .join('');
        const legendChips = s.clades
          .slice(0, 5)
          .map(
            (c) =>
              `<span class="site-clade-chip"><i style="background:${esc(c.color)};"></i><code>${esc(c.clade)}</code> ${c.count}</span>`,
          )
          .join('');
        const yBadge = s.ydnaTop.length
          ? `<span class="anc-ydna-pill" title="Paired Y-DNA lineages at this site">Y: ${s.ydnaTop.slice(0, 2).map((y) => `${esc(y.clade)}×${y.count}`).join(', ')}</span>`
          : '';
        const sexBadge = `<span class="anc-sex-pill">♀${s.femaleCount} / ♂${s.maleCount}</span>`;

        const pairCandidates = cfg.mappedClades
          ? s.clades.filter((c) => cfg.mappedClades!.has(c.clade))
          : s.clades;
        const canCompare = Boolean(cfg.onComparePair && pairCandidates.length >= 2);

        return `
          <article class="anc-site-card">
            <div class="anc-site-top">
              <div>
                <strong>${esc(s.site)}</strong>${s.country ? ` <span class="muted">(${esc(s.country)})</span>` : ''}
              </div>
              <div class="anc-site-badges">
                <span class="badge-neutral">${s.count} burials</span>
                ${sexBadge}
                ${yBadge}
              </div>
            </div>
            <div class="anc-site-meta">${esc(span)} &middot; ${s.clades.length} ${s.clades.length === 1 ? 'clade' : 'clades'}</div>
            <div class="site-clade-bar" aria-hidden="true">${barSegs}</div>
            <div class="site-clade-legend">${legendChips}${s.clades.length > 5 ? `<span class="muted">+${s.clades.length - 5} more</span>` : ''}</div>
            <div class="anc-site-actions">
              <button type="button" class="btn-secondary" data-site-filter="${esc(s.site)}" data-site-country="${esc(s.country)}">Filter on Map</button>
              ${
                canCompare
                  ? `<button type="button" class="btn-ghost" data-site-cmp-a="${esc(pairCandidates[0].clade)}" data-site-cmp-b="${esc(pairCandidates[1].clade)}">Compare Top 2 Clades</button>`
                  : ''
              }
            </div>
          </article>
        `;
      })
      .join('');

    gridEl.querySelectorAll<HTMLButtonElement>('[data-site-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        cfg.onFilterSite(btn.dataset.siteFilter || '', btn.dataset.siteCountry || '');
      });
    });
    gridEl.querySelectorAll<HTMLButtonElement>('[data-site-cmp-a]').forEach((btn) => {
      btn.addEventListener('click', () => {
        cfg.onComparePair?.(btn.dataset.siteCmpA || '', btn.dataset.siteCmpB || '');
      });
    });

    if (moreWrap && moreBtn) {
      const remaining = list.length - visible.length;
      moreWrap.hidden = remaining <= 0;
      moreBtn.textContent = `Show More Sites (${remaining} remaining)`;
    }
  }

  filterInput?.addEventListener('input', () => {
    searchQuery = filterInput.value;
    shownLimit = 8;
    renderSites();
  });

  multiBtn?.addEventListener('click', () => {
    multiOnly = !multiOnly;
    multiBtn.setAttribute('aria-pressed', String(multiOnly));
    shownLimit = 8;
    renderSites();
  });

  moreBtn?.addEventListener('click', () => {
    shownLimit += 8;
    renderSites();
  });

  exportBtn?.addEventListener('click', () => {
    const list = getFiltered();
    downloadCsv(
      `${cfg.atlasSlug}-ancient-sites.csv`,
      ['Site', 'Country', 'Burials', 'Female', 'Male', 'PairedYDNA_Count', 'MinYear', 'MaxYear', 'Top_mtDNA_Clades', 'Top_YDNA_Lineages'],
      list.map((s) => [
        s.site,
        s.country,
        s.count,
        s.femaleCount,
        s.maleCount,
        s.pairedYCount,
        s.minYear ?? '',
        s.maxYear ?? '',
        s.clades.map((c) => `${c.clade}(${c.count})`).join('; '),
        s.ydnaTop.map((y) => `${y.clade}(${y.count})`).join('; '),
      ]),
    );
  });

  renderSites();

  return {
    clearActiveDual() {
      activeDualKey = null;
      syncDualButtons();
    },
    setActiveDual(key: string | null) {
      activeDualKey = key;
      syncDualButtons();
    },
  };
}
