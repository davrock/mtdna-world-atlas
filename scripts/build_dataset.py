#!/usr/bin/env python3
"""
Compile live FTDNA Discover Mitotree crawl (raw_cache/discover_mtdna_world_summary.json)
into public/data/mtdna-world-atlas.json for Tier-1 World mtDNA Atlas (Root: L).

Strictly public aggregate clade statistics & published ancient archaeological samples only —
ZERO living-person PII, ZERO kit IDs, ZERO surnames.

Biological note: Both women and men inherit mtDNA from their mothers, so population-weighted
living carriers use FULL country population (not 0.5x).
"""
import collections
import json
import math
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DISC_PATH = os.path.join(ROOT, "raw_cache", "discover_mtdna_world_summary.json")
OUT_PATH = os.path.join(ROOT, "public", "data", "mtdna-world-atlas.json")

# Major World mtDNA Buckets (specific first, Okabe-Ito-inspired palette)
MAJOR_BUCKETS = [
    ("H", "H — Western & Central Europe / Near East", "#2563EB"),
    ("U5", "U5 — European Mesolithic Hunter-Gatherers", "#7C3AED"),
    ("K", "K — Near Eastern & European Neolithic", "#0D9488"),
    ("U", "U (non-U5/K) — Eurasia, N. Africa & S. Asia", "#0284C7"),
    ("J", "J — Near East & Neolithic Europe", "#D97706"),
    ("T", "T — Near East, Caucasus & Europe", "#EA580C"),
    ("V", "V — Atlantic, Iberia & Sámi", "#0891B2"),
    ("I", "I — Northern Europe & Steppe", "#16A34A"),
    ("W", "W — Steppe, South Asia & Europe", "#65A30D"),
    ("X", "X — Near East, Europe & Americas", "#4F46E5"),
    ("D", "D — East Asia, Siberia & Americas", "#DB2777"),
    ("M", "M (other) — South & East Asia / Oceania", "#BE185D"),
    ("A", "A — Indigenous Americas & East Asia", "#B45309"),
    ("B", "B — East Asia, Oceania & Americas", "#9333EA"),
    ("C", "C — Siberia, East Asia & Americas", "#CA8A04"),
    ("F", "F — Southeast & East Asia", "#6366F1"),
    ("L0", "L0 — Southern & Eastern Africa", "#DC2626"),
    ("L", "L1–L6 — Sub-Saharan Africa & Deep Backbone", "#475569"),
]

CLADE_DESCRIPTIONS = {
    "L": ("Mitochondrial Eve (L)", "Global mtDNA Root (~141,000 BCE)"),
    "L0": ("L0", "Southern & Eastern Africa — Deepest Diverging Maternal Branch"),
    "L1": ("L1", "Central & West-Central Africa"),
    "L2": ("L2", "West, Central & Sub-Saharan Africa"),
    "L3": ("L3", "East Africa & Out-of-Africa Ancestor (M + N)"),
    "M": ("M", "South, East & Southeast Asia / Oceania"),
    "N": ("N", "Global Out-of-Africa Macro-Lineage"),
    "R": ("R", "West Eurasia, South Asia & Oceania Backbone"),
    "HV": ("HV", "Near East, Europe & Mediterranean"),
    "H": ("H", "Europe's Largest Maternal Haplogroup (~40–45%)"),
    "H1": ("H1", "Western Europe, Iberia & British Isles"),
    "H3": ("H3", "Atlantic Europe, Iberia & Sardinia"),
    "V": ("V", "Atlantic Fringe, Iberia & Sámi"),
    "U": ("U", "Paleolithic Eurasia, North Africa & South Asia"),
    "U5": ("U5", "Classic European Mesolithic Hunter-Gatherers"),
    "U5a": ("U5a", "Eastern, Northern & Central Europe / Steppe"),
    "U5b": ("U5b", "Western & Central Europe / Sámi / North Africa"),
    "U5b1": ("U5b1", "Cheddar Man & Mesolithic Atlantic/Nordic Europe"),
    "U5b1d": ("U5b1d", "Atlantic, Irish & Northern European Branch"),
    "U5b1d1a": ("U5b1d1a", "Central European Neolithic/BA Roots (Bohemia/Austria)"),
    "U5b1d1a5": ("U5b1d1a5", "Ireland-Enriched Historical Subclade (~328 CE)"),
    "K": ("K", "Near Eastern & European Neolithic (Ötzi — K1f)"),
    "J": ("J", "Near Eastern Neolithic & Atlantic Europe"),
    "T": ("T", "Near East, Caucasus, Mediterranean & Europe"),
    "I": ("I", "Northern Europe, British Isles & Steppe"),
    "W": ("W", "Pontic Steppe, South Asia & Northern Europe"),
    "X": ("X", "Near East, Europe, Mediterranean & Indigenous Americas"),
    "A": ("A", "Indigenous Americas, Northeast Asia & Siberia"),
    "B": ("B", "East & Southeast Asia, Polynesia & Americas"),
    "C": ("C", "Siberia, East Asia & Indigenous Americas"),
    "D": ("D", "East Asia, Japan, Siberia & Indigenous Americas"),
    "F": ("F", "Southeast & East Asia"),
    "G": ("G", "Northeast Asia, Japan & Siberia"),
    "Z": ("Z", "Siberia, East Asia, Finnic & Sámi"),
}

HEATMAP_COUNTRIES = [
    "Ireland", "United Kingdom", "Spain", "France", "Netherlands", "Germany",
    "Switzerland", "Italy", "Sweden", "Norway", "Finland", "Poland",
    "Ukraine", "Russia", "Greece", "Croatia", "Hungary", "Turkey",
    "Armenia", "Iran", "Iraq", "Saudi Arabia", "Egypt", "Nigeria",
    "China", "Japan", "Mexico", "United States",
]

HEATMAP_CLADES = [
    ("H", "H", "#2563EB"),
    ("U5", "U5", "#7C3AED"),
    ("K", "K", "#0D9488"),
    ("U", "U", "#0284C7"),
    ("J", "J", "#D97706"),
    ("T", "T", "#EA580C"),
    ("V", "V", "#0891B2"),
    ("I", "I", "#16A34A"),
    ("D", "D", "#DB2777"),
    ("M", "M", "#BE185D"),
    ("A", "A", "#B45309"),
    ("L", "L*", "#475569"),
]

FOCUS_COUNTRIES = list(dict.fromkeys(HEATMAP_COUNTRIES + [
    "Portugal", "Belgium", "Denmark", "Austria", "Czech Republic", "Lithuania",
    "Latvia", "Estonia", "Belarus", "Serbia", "Bulgaria", "Romania",
    "Georgia", "Lebanon", "Syria", "Yemen", "Morocco", "India", "South Africa",
    "Ethiopia", "Cameroon", "Pakistan", "South Korea", "Vietnam", "Philippines",
    "Canada", "Brazil", "Australia", "England", "Scotland", "Wales", "Northern Ireland",
]))

# UN 2024-2025 total populations (millions) — FULL population because all humans carry mtDNA!
COUNTRY_POP_MILLIONS = {
    "Ireland": 5.3, "Northern Ireland": 1.9, "United Kingdom": 68.0, "Spain": 48.6,
    "Portugal": 10.6, "France": 68.0, "Belgium": 11.7, "Netherlands": 17.9,
    "Germany": 84.0, "Switzerland": 8.9, "Italy": 59.0, "Austria": 9.1,
    "Denmark": 5.9, "Sweden": 10.5, "Norway": 5.5, "Finland": 5.6,
    "Poland": 37.0, "Czech Republic": 10.9, "Hungary": 9.6, "Ukraine": 37.0,
    "Russia": 144.0, "Belarus": 9.1, "Lithuania": 2.9, "Latvia": 1.9,
    "Estonia": 1.4, "Greece": 10.4, "Croatia": 3.9, "Serbia": 6.6,
    "Bulgaria": 6.4, "Romania": 19.0, "Turkey": 85.0, "Armenia": 3.0,
    "Georgia": 3.7, "Iran": 89.0, "Iraq": 46.0, "Saudi Arabia": 37.0,
    "Yemen": 40.0, "Syria": 24.0, "Lebanon": 5.8, "Egypt": 114.0,
    "Morocco": 38.0, "Nigeria": 230.0, "South Africa": 63.0, "Ethiopia": 130.0,
    "Cameroon": 29.0, "India": 1440.0, "Pakistan": 250.0, "China": 1410.0,
    "Japan": 124.0, "South Korea": 52.0, "Vietnam": 101.0, "Philippines": 119.0,
    "United States": 335.0, "Canada": 41.0, "Mexico": 130.0, "Brazil": 212.0,
    "Australia": 27.0,
}

DIASPORA_COUNTRIES = {"United States", "Canada", "Brazil", "Australia"}


def wilson_ci_pct(k, n, z=1.959964):
    if not n or n <= 0:
        return None, None
    p = k / n
    z2 = z * z
    denom = 1.0 + z2 / n
    center = (p + z2 / (2.0 * n)) / denom
    margin = (z * math.sqrt((p * (1.0 - p) + z2 / (4.0 * n)) / n)) / denom
    return round(max(0.0, center - margin) * 100.0, 4), round(min(1.0, center + margin) * 100.0, 4)


def build_ancestor_map(nodes):
    anc = {}
    for name in nodes:
        chain = []
        cur = name
        seen = set()
        while cur and cur not in seen:
            seen.add(cur)
            chain.append(cur)
            if cur == "L":
                break
            cur = (nodes.get(cur) or {}).get("parent")
        anc[name] = chain
    return anc


def classify_bucket(hg, anc_map, root_letter=""):
    chain = set(anc_map.get(hg, [hg]))
    for key, label, color in MAJOR_BUCKETS:
        if key in chain:
            return key, label, color
    pref = (root_letter or hg[:1]).upper()
    if pref == "L" and hg.startswith("L0"):
        return "L0", "L0 — Southern & Eastern Africa", "#DC2626"
    for key, label, color in MAJOR_BUCKETS:
        if key == pref:
            return key, label, color
    return "L", "L1–L6 — Sub-Saharan Africa & Deep Backbone", "#475569"


def main():
    with open(DISC_PATH, "r", encoding="utf-8") as f:
        disc = json.load(f)

    nodes = disc["nodes"]
    anc_map = build_ancestor_map(nodes)
    denominators = disc.get("country_denominators") or {}

    # Ensure 100% connected tree topology for d3.stratify (prune any disconnected orphans)
    connected = {"L"}
    q = collections.deque(["L"])
    children_idx = collections.defaultdict(list)
    for cname, n in nodes.items():
        par = n.get("parent")
        if par and par in nodes:
            children_idx[par].append(cname)
    depths = {"L": 0}
    while q:
        cur = q.popleft()
        for ch in children_idx.get(cur, []):
            if ch not in connected:
                connected.add(ch)
                depths[ch] = depths[cur] + 1
                q.append(ch)
    orphans = [k for k in nodes if k not in connected]
    if orphans:
        print(f"Note: pruning {len(orphans)} disconnected nodes: {orphans[:10]}")
        for k in orphans:
            del nodes[k]
        anc_map = build_ancestor_map(nodes)

    # Comparative Global Maternal LTT: -24000 -> 1600 CE in 400-yr bins (65 bins)
    bins = list(range(-24000, 2000, 400))
    ltt_defs = [
        ("ALL", "All World mtDNA (Mitotree L)", "All World", "#0F172A"),
        ("H", "H (Europe / Near East)", "H", "#2563EB"),
        ("U5", "U5 (European Hunter-Gatherers)", "U5", "#7C3AED"),
        ("K", "K (Neolithic Europe / Near East)", "K", "#0D9488"),
        ("U", "U (Eurasia / N. Africa)", "U", "#0284C7"),
        ("J", "J (Near East / Neolithic)", "J", "#D97706"),
        ("T", "T (Near East / Caucasus / Europe)", "T", "#EA580C"),
        ("V", "V (Atlantic / Iberia / Sámi)", "V", "#0891B2"),
        ("I", "I (Northern Europe / Steppe)", "I", "#16A34A"),
        ("W", "W (Steppe / South Asia / Europe)", "W", "#65A30D"),
        ("D", "D (East Asia / Siberia / Americas)", "D", "#DB2777"),
        ("M", "M (South & East Asia / Oceania)", "M", "#BE185D"),
        ("A", "A (Americas / East Asia)", "A", "#B45309"),
        ("L0", "L0 (Southern & Eastern Africa)", "L0", "#DC2626"),
    ]

    clade_points = []
    pre_window = 0
    for name, n in nodes.items():
        tm = n.get("tmrca") or {}
        mean = tm.get("mean")
        if mean is None:
            continue
        if mean < bins[0]:
            pre_window += 1
        o68 = tm.get("oldest68") if tm.get("oldest68") is not None else mean - 900
        y68 = tm.get("youngest68") if tm.get("youngest68") is not None else mean + 900
        sigma = max(350.0, (y68 - o68) / 2.0)
        b_key, _, _ = classify_bucket(name, anc_map, n.get("root") or "")
        clade_points.append({
            "name": name,
            "mean": mean,
            "sigma": sigma,
            "testers": n.get("testers_total", 0),
            "bucket": b_key,
            "ancestors": anc_map.get(name, [name]),
        })

    ltt_series = {}
    for s_key, s_label, s_short, s_col in ltt_defs:
        if s_key == "ALL":
            subset = [p for p in clade_points if p["mean"] >= bins[0]]
            tot_t = nodes["L"]["testers_total"]
        else:
            subset = [p for p in clade_points if s_key in p["ancestors"] and p["mean"] >= bins[0]]
            tot_t = (nodes.get(s_key) or {}).get("testers_total", 0)

        raw_counts = [0] * len(bins)
        smooth_density = [0.0] * len(bins)
        light_density = [0.0] * len(bins)
        cumulative = [0] * len(bins)
        for p in subset:
            idx = int(round((p["mean"] - bins[0]) / 400.0))
            if 0 <= idx < len(bins):
                raw_counts[idx] += 1
            weights = [math.exp(-0.5 * ((b - p["mean"]) / p["sigma"]) ** 2) for b in bins]
            lweights = [math.exp(-0.5 * ((b - p["mean"]) / 440.0) ** 2) for b in bins]
            wsum = sum(weights) or 1.0
            lwsum = sum(lweights) or 1.0
            for i, (w, lw) in enumerate(zip(weights, lweights)):
                smooth_density[i] += w / wsum
                light_density[i] += lw / lwsum

        running = 0
        ci_rate, light_rate, raw_rate = [], [], []
        min_active = 4 if s_key != "ALL" else 10
        for i in range(len(bins)):
            running += raw_counts[i]
            cumulative[i] = running
            if running >= min_active:
                ci_rate.append(round((smooth_density[i] / running) * 100.0, 2))
                light_rate.append(round((light_density[i] / running) * 100.0, 2))
                raw_rate.append(round((raw_counts[i] / running) * 100.0, 2))
            else:
                ci_rate.append(None)
                light_rate.append(None)
                raw_rate.append(None)

        ltt_series[s_key] = {
            "key": s_key,
            "label": s_label,
            "short_label": s_short,
            "color": s_col,
            "clade_count": len(subset),
            "testers_total": tot_t,
            "raw_per_century": raw_counts,
            "ci_smoothed_per_century": [round(x, 3) for x in smooth_density],
            "light_smoothed_per_century": [round(x, 3) for x in light_density],
            "ci_rate_per_100": ci_rate,
            "light_rate_per_100": light_rate,
            "raw_rate_per_100": raw_rate,
            "cumulative_clades": cumulative,
        }

    all_sm = ltt_series["ALL"]["ci_smoothed_per_century"]
    peaks = []
    for i in range(1, len(bins) - 1):
        if all_sm[i] >= all_sm[i - 1] and all_sm[i] >= all_sm[i + 1] and all_sm[i] > 2.0:
            peaks.append({"year": bins[i], "smoothed_splits": all_sm[i], "raw_splits": ltt_series["ALL"]["raw_per_century"][i]})
    peaks.sort(key=lambda x: -x["smoothed_splits"])

    # Ancient DNA (Females & Males!)
    ancient_geocoded = []
    ancient_pending = []
    ancient_counter = collections.Counter()
    female_count = 0
    male_count = 0

    for a in disc["ancient_samples_raw"]:
        code = a.get("code")
        hg = (a.get("haplogroup_mt") or "").strip()
        mrca_hg = (a.get("haplogroup_mrca") or "").strip()
        root_l = (a.get("root_mt") or "").strip()
        if not code or not hg:
            continue
        if hg in anc_map:
            chain = anc_map[hg]
        elif mrca_hg in anc_map:
            chain = [hg] + anc_map[mrca_hg]
        else:
            chain = [hg]

        b_key, b_label, b_col = classify_bucket(hg, anc_map, root_l)
        if b_key == "L" and mrca_hg in anc_map:
            b_key, b_label, b_col = classify_bucket(mrca_hg, anc_map, root_l)

        for ac in set(chain) | {b_key}:
            ancient_counter[ac] += 1

        sx = (a.get("sex") or "").strip().upper()
        if sx == "F":
            female_count += 1
        elif sx == "M":
            male_count += 1
        else:
            sx = ""

        studies = a.get("studies") or []
        rec = {
            "code": code,
            "name": a.get("name") or code,
            "haplogroup": hg,
            "major_clade": b_key,
            "major_clade_label": b_label,
            "color": b_col,
            "year_mean": a.get("age_estimate_mean"),
            "year_upper": a.get("age_estimate_upper"),
            "year_lower": a.get("age_estimate_lower"),
            "country": a.get("country_name"),
            "site": a.get("site"),
            "culture": a.get("culture"),
            "time_period": a.get("time_period"),
            "lat": a.get("latitude"),
            "lon": a.get("longitude"),
            "sex": sx or None,
            "ydna": a.get("haplogroup_y") or None,
            "pub": studies[0] if studies else None,
            "uncertain_placement": bool(a.get("uncertain_placement")),
            "discover_url": f"https://discover.familytreedna.com/mtdna/{hg}/ancient",
            "ancestors": chain[:10],
        }
        if rec["lat"] is not None and rec["lon"] is not None:
            ancient_geocoded.append(rec)
        else:
            ancient_pending.append(rec)

    ancient_geocoded.sort(key=lambda x: x["year_mean"] if x["year_mean"] is not None else 9999)
    ancient_pending.sort(key=lambda x: x["year_mean"] if x["year_mean"] is not None else 9999)

    # Major Clades
    root_n = nodes["L"]["testers_total"]
    featured_keys = [k for k in CLADE_DESCRIPTIONS if k in nodes]
    major_clades_out = []
    for cl in featured_keys:
        n = nodes[cl]
        tot = n["testers_total"]
        known = n["testers_known_origin"]
        c_raw = {c["name"]: c["count"] for c in (n.get("countries") or []) if c.get("name") != "Unknown Origin"}
        c_geo = {g["name"]: g for g in (n.get("geochart_countries") or [])}

        country_stats = []
        for cname in FOCUS_COUNTRIES:
            ge = c_geo.get(cname)
            cnt = ge["count"] if ge is not None else c_raw.get(cname, 0)
            denom = (ge or {}).get("total") or denominators.get(cname)
            prev_pct = round((cnt / denom * 100.0), 4) if (denom and denom > 0) else None
            ci_lo, ci_hi = wilson_ci_pct(cnt, denom) if (denom and denom > 0) else (None, None)
            pop_m = COUNTRY_POP_MILLIONS.get(cname)
            tests_per_m = round((denom / pop_m), 1) if (denom and denom > 0 and pop_m) else None
            # Full population (both females and males carry mtDNA!)
            est_car = int(round((cnt / denom) * (pop_m * 1_000_000))) if (denom and denom > 0 and pop_m) else None
            est_lo = int(round((ci_lo / 100.0) * (pop_m * 1_000_000))) if (ci_lo is not None and pop_m) else None
            est_hi = int(round((ci_hi / 100.0) * (pop_m * 1_000_000))) if (ci_hi is not None and pop_m) else None
            if cnt > 0 or cl == "L":
                country_stats.append({
                    "country": cname,
                    "count": cnt,
                    "share_of_known_pct": round((cnt / known * 100.0), 1) if known > 0 else 0.0,
                    "ftdna_denominator": denom,
                    "prevalence_pct": prev_pct,
                    "prevalence_ci95_low": ci_lo,
                    "prevalence_ci95_high": ci_hi,
                    "pop_millions": pop_m,
                    "tests_per_million": tests_per_m,
                    "est_living_carriers": est_car,
                    "est_living_carriers_low": est_lo,
                    "est_living_carriers_high": est_hi,
                    "is_diaspora": cname in DIASPORA_COUNTRIES,
                })
        country_stats.sort(key=lambda x: -(x["prevalence_pct"] or 0))
        b_key, _, b_col = classify_bucket(cl, anc_map, n.get("root") or "")
        if cl == "L":
            b_col = "#0F172A"
        f_mean = (n.get("formed") or {}).get("mean")
        t_mean = (n.get("tmrca") or {}).get("mean")
        b_yrs = max(0, int(round(t_mean - f_mean))) if (f_mean is not None and t_mean is not None) else None
        lbl, rtag = CLADE_DESCRIPTIONS[cl]
        major_clades_out.append({
            "clade": cl,
            "label": lbl,
            "region_tag": rtag,
            "parent": n.get("parent"),
            "depth": depths.get(cl, 0),
            "bucket": b_key,
            "color": b_col,
            "formed_mean": f_mean,
            "tmrca_mean": t_mean,
            "bottleneck_yrs": b_yrs,
            "child_count": len(n.get("children") or []),
            "global_testers": tot,
            "global_known_origin": known,
            "share_of_world_pct": round((tot / root_n * 100.0), 2) if root_n > 0 else 0.0,
            "ancient_count": ancient_counter.get(cl, 0),
            "discover_url": f"https://discover.familytreedna.com/mtdna/{cl}/story",
            "countries": country_stats,
        })

    # Heatmap
    heatmap_cells = []
    for cname in HEATMAP_COUNTRIES:
        denom = denominators.get(cname)
        pop_m = COUNTRY_POP_MILLIONS.get(cname)
        for cl_key, _, _ in HEATMAP_CLADES:
            n = nodes.get(cl_key)
            if not n:
                continue
            c_geo = {g["name"]: g for g in (n.get("geochart_countries") or [])}
            c_raw = {c["name"]: c["count"] for c in (n.get("countries") or []) if c.get("name") != "Unknown Origin"}
            ge = c_geo.get(cname)
            cnt = ge["count"] if ge is not None else c_raw.get(cname, 0)
            c_denom = (ge or {}).get("total") or denom
            prev_pct = round((cnt / c_denom * 100.0), 3) if (c_denom and c_denom > 0) else None
            est_car = int(round((cnt / c_denom) * (pop_m * 1_000_000))) if (c_denom and c_denom > 0 and pop_m) else None
            heatmap_cells.append({
                "country": cname,
                "clade": cl_key,
                "count": cnt,
                "denominator": c_denom,
                "prevalence_pct": prev_pct,
                "est_living_carriers": est_car,
            })

    # Phylogeny nodes, Starbursts, Bottlenecks & Variant Stability summary
    loaded_ch = collections.Counter()
    for cname, n in nodes.items():
        par = n.get("parent")
        if par and par in nodes:
            loaded_ch[par] += 1

    phylo_nodes = []
    reg_counter = collections.Counter()
    rate_counter = collections.Counter()
    reg_rate_counter = collections.Counter()
    for cname, n in nodes.items():
        par = n.get("parent")
        if par not in nodes:
            par = None
        f_mean = (n.get("formed") or {}).get("mean")
        t_mean = (n.get("tmrca") or {}).get("mean")
        b_yrs = max(0, int(round(t_mean - f_mean))) if (f_mean is not None and t_mean is not None) else None
        b_key, _, b_col = classify_bucket(cname, anc_map, n.get("root") or "")
        if cname == "L":
            b_col = "#0F172A"
        own_vars = n.get("own_variants") or []
        for ov in own_vars:
            reg_counter[ov.get("region") or "Unknown"] += 1
            rate_counter[ov.get("rate_class") or "Unknown"] += 1
            reg_rate_counter[(ov.get("region") or "Unknown", ov.get("rate_class") or "Unknown")] += 1
        phylo_nodes.append({
            "clade": cname,
            "parent": par,
            "depth": depths.get(cname, 0),
            "major_clade": b_key,
            "color": b_col,
            "formed_mean": f_mean,
            "tmrca_mean": t_mean,
            "bottleneck_yrs": b_yrs,
            "variants_count": n.get("variants_count") or 0,
            "own_variants": own_vars[:8],
            "coding_count": n.get("coding_count") or 0,
            "hvr_count": n.get("hvr_count") or 0,
            "fast_count": n.get("fast_count") or 0,
            "slow_count": n.get("slow_count") or 0,
            "testers": n.get("testers_total", 0),
            "child_count": len(n.get("children") or []) if n.get("expanded") else loaded_ch.get(cname, 0),
            "expanded": bool(n.get("expanded")),
            "discover_url": f"https://discover.familytreedna.com/mtdna/{cname}/story",
        })
    phylo_nodes.sort(key=lambda x: (x["depth"], -x["testers"], x["clade"]))

    starbursts = sorted(
        [x for x in phylo_nodes if x["child_count"] >= 3],
        key=lambda x: (-x["child_count"], -x["testers"], x["clade"]),
    )[:18]

    bottlenecks = sorted(
        [x for x in phylo_nodes if x["bottleneck_yrs"] is not None and x["bottleneck_yrs"] >= 2000 and x["testers"] >= 200 and x["parent"] is not None],
        key=lambda x: (-x["bottleneck_yrs"], -x["testers"]),
    )[:18]

    variant_stats = {
        "total_own_variants": sum(reg_counter.values()),
        "by_region": dict(reg_counter.most_common()),
        "by_rate": dict(rate_counter.most_common()),
        "matrix": [
            {"region": r, "rate": rc, "count": cnt}
            for (r, rc), cnt in sorted(reg_rate_counter.items())
        ],
    }

    clades_lookup = [
        {
            "clade": cname,
            "parent": n.get("parent"),
            "tmrca_mean": (n.get("tmrca") or {}).get("mean"),
            "formed_mean": (n.get("formed") or {}).get("mean"),
            "testers": n.get("testers_total", 0),
            "major_clade": classify_bucket(cname, anc_map, n.get("root") or "")[0],
            "ancestors": anc_map.get(cname, [cname]),
        }
        for cname, n in nodes.items()
    ]
    clades_lookup.sort(key=lambda x: (-x["testers"], x["clade"]))

    atlas = {
        "meta": {
            "generated_at_utc": disc["fetched_at_utc"],
            "discover_tree_version": disc["tree_version"],
            "tree_name": disc.get("tree_name") or f"Mitotree {disc['tree_version']}",
            "discover_clades_loaded": len(nodes),
            "discover_clades_expanded": sum(1 for n in nodes.values() if n.get("expanded")),
            "expand_policy": disc["expand_policy"],
            "global_world_testers": root_n,
            "global_known_origin_testers": nodes["L"]["testers_known_origin"],
            "ancient_total": len(ancient_geocoded) + len(ancient_pending),
            "ancient_geocoded": len(ancient_geocoded),
            "ancient_pending_coords": len(ancient_pending),
            "ancient_female_count": female_count,
            "ancient_male_count": male_count,
            "major_haplogroups_count": len(ltt_defs) - 1,
        },
        "ltt": {
            "bins": bins,
            "series": ltt_series,
            "detected_peaks": peaks[:6],
            "clades_plotted": len([p for p in clade_points if p["mean"] >= bins[0]]),
            "pre_window_clades": pre_window,
        },
        "phylogeny": {
            "nodes": phylo_nodes,
            "starbursts": starbursts,
            "bottlenecks": bottlenecks,
            "variant_stats": variant_stats,
        },
        "ancient": {
            "geocoded": ancient_geocoded,
            "pending_coords": ancient_pending,
            "buckets": [{"key": k, "label": l, "color": c} for k, l, c in MAJOR_BUCKETS],
        },
        "major_clades": major_clades_out,
        "heatmap": {
            "countries": HEATMAP_COUNTRIES,
            "clades": [{"clade": k, "label": l, "color": c} for k, l, c in HEATMAP_CLADES],
            "cells": heatmap_cells,
        },
        "lookup": {
            "clades": clades_lookup,
        },
    }

    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(atlas, f, separators=(",", ":"))
    print(f"Wrote {OUT_PATH} ({os.path.getsize(OUT_PATH):,} bytes)")
    print("META:", json.dumps(atlas["meta"], indent=2))
    print("VARIANT STATS:", json.dumps(variant_stats, indent=2))
    print("TOP BOTTLENECKS:", [(b["clade"], b["bottleneck_yrs"], b["testers"]) for b in bottlenecks[:8]])
    print("TOP STARBURSTS:", [(s["clade"], s["child_count"], s["testers"]) for s in starbursts[:8]])


if __name__ == "__main__":
    main()
