# World mtDNA Atlas (Mitotree L)

**Live Interactive Atlas:** https://davrock.github.io/mtdna-world-atlas/  
**1-Page Publication Poster:** [PNG (3200×2240)](./poster/MTDNA-World-Atlas-2026-12.png) · [Vector PDF](./poster/MTDNA-World-Atlas-2026-12.pdf) · [Print View](https://davrock.github.io/mtdna-world-atlas/poster.html)

An open, aggregate, **EU GDPR-clean** global atlas of human mitochondrial DNA (mtDNA) built from **FamilyTreeDNA Discover Mitotree** — covering **325,790+ mtFull Sequence testers**, **ancient women and men** across six continents, **Coding vs. HVR1 mutation stability**, and **28-country testing-bias-corrected homelands**.

## Features

1. **Maternal Growth & Waves (24,000 BCE – 1600 CE):** 5-Act story of human maternal history across Ice Age refugia, post-glacial hunter-gatherers (`U5`, `V`), Neolithic farming (`H`, `J`, `T`, `K`), and Bronze Age maternal continuity.
2. **Zoomable Mitotree Sunburst & Mutation Stability:** Interactive sunburst of loaded Mitotree clades with **Defining Mutations** color-coded by mitochondrial region (`Coding`, `HVR1`, `HVR2`) and mutation rate class (`Slow`, `Medium`, `Fast`), exposing the **HVR1 fast-mutation trap**.
3. **Global Ancient mtDNA Map (Women & Men):** Interactive Natural Earth projection with timeline playback, sex filter (`♀ Female` / `♂ Male`), culture/site search, and dual-lineage detail cards showing paired Y-DNA haplogroups for ancient men.
4. **Global Homelands & Full-Population Estimates:** 28-country × 12-haplogroup prevalence heatmap with 95% Wilson CI whiskers. Because both women and men inherit mtDNA, estimated living carriers scale against full national populations.
5. **Two-Clade Maternal MRCA Calculator:** Compare any two mtDNA haplogroups (e.g. `H` vs `U5`, `U5b1d1a5` vs `K`, `L0` vs `L3`) with divergence dates, shared ancient burials, and shareable links.
6. **Static SEO Haplogroup Pages:** Auto-generated HTML page for every loaded clade (`dist/clade/<slug>/`) with unique URL-safe slugs, A–Z directory, and `sitemap.xml`.

## Privacy & Data Policy

- Strictly compiled from public aggregate FTDNA Discover Mitotree JSONs and published ancient genomes.
- **Zero kit IDs, zero surnames, zero personal records** — enforced on every build by `scripts/verify_atlas_data.py`.
- Independent community project, not affiliated with FamilyTreeDNA / Gene by Gene, Ltd.

## Local Development

```bash
npm install
python3 scripts/verify_atlas_data.py
npm test
npm run build
```

## Related Suite

- **World Y-DNA Atlas:** https://davrock.github.io/ydna-world-atlas/
- **Macro R1b Atlas:** https://davrock.github.io/r1b-macro-atlas/
- **Ireland Y-DNA Atlas:** https://davrock.github.io/ireland-ydna-atlas/
- **R-S1194 Atlas:** https://davrock.github.io/r-s1194-atlas/
