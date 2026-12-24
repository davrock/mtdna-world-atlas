#!/usr/bin/env python3
"""
Polite, curated Global Human mtDNA (Mitotree L) fetcher for FTDNA Discover:
  https://discover.familytreedna.com/resources/mtdna/<CLADE>.json

Design:
- Fetches a balanced curated global set (~180–220 clades) across every human macro-haplogroup
  (African L0–L6, Asian/Oceanian M/D/F/G/Z/P/Q/E, American A/B/C/X2a, Eurasian N/R/H/V/U/U5/K/J/T/I/W/X,
  plus the complete U5 -> U5b1d1a5 chain).
- Automatically closes parent chains back to root L so d3.stratify has 100% connected topology.
- Reuses every already-cached JSON in raw_cache/discover/ at zero network cost.
- Polite 1.1s pacing between network requests with 30/60/90s backoff on 429.
- Harvests unique published ancient genomes from all cached files (excluding archaic AA/AB outgroups).
"""
import collections
import hashlib
import json
import os
import re
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE_DIR = os.path.join(ROOT_DIR, "raw_cache", "discover")
OUT_PATH = os.path.join(ROOT_DIR, "raw_cache", "discover_mtdna_world_summary.json")
os.makedirs(CACHE_DIR, exist_ok=True)

CTX = ssl.create_default_context()
UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) MTDNA-World-Atlas/1.0"}
DELAY_SEC = 1.1

CURATED_TARGETS = [
    # African backbone (L)
    "L", "L0", "L0a", "L0d", "L0k", 'L1"7', "L1", "L1b", "L1c",
    'L2"7', "L2'3'4'6", "L2", "L2a", "L2b", "L2c",
    "L3'4'6", "L3'4", "L3", "L3b", "L3d", "L3e", "L3f", "L4", "L5", "L6",
    # Macro M / Asian / Oceanian / Americas
    "M", "M1", "M2", "M3", 'M4"67', "M7", "M7a", "M7b", "M8", "M9", "M10",
    "CZ", "C", "C1", "C4", "Z", "D", "D1", "D4", "D4a", "D4b", "D5",
    "E", "G", "G2", "Q",
    # Macro N / R / Americas / SE Asia / Near East
    "N", "N1", "N1a", "N1b", "I", "I1", "I2", "I3", "I4", "I5",
    "N2", "W", "W1", "W3", "W5", "W6", "X", "X2", "X2a", "X2b", "X2c",
    "A", "A2", "A4", "O", "S", "Y",
    "R", "R0", "R0a", "R9", "F", "F1", "F1a", "F2",
    "B", "B2", "B4", "B4a", "B5", "P",
    "JT", "J", "J1", "J1b", "J1c", "J1c1", "J1c2", "J1c3", "J2", "J2a", "J2b",
    "T", "T1", "T1a", "T2", "T2a", "T2b", "T2c", "T2e",
    # HV / H / V
    "HV", "HV0", "V", "V1", "V2", "V3", "V7",
    "H", "H1", "H1a", "H1b", "H1c", "H1e", "H1n",
    "H2", "H2a", "H2a1", "H2a2", "H2a2a", "H2a2a1",
    "H3", "H3a", "H3b", "H3c",
    "H4", "H5", "H5a", "H6", "H6a", "H7", "H8",
    "H10", "H11", "H13", "H14", "H15", "H16", "H17", "H20", "H24", "H27",
    # U & K (including complete U5 -> U5b1d1a5 chain)
    "U", "U1", "U1a", "U2'3'4'7'8'9", "U2", "U2e", "U3", "U3a", "U3b",
    "U4'9", "U4", "U4a", "U4b", "U4c",
    "U5", "U5a'b", "U5a", "U5a1", "U5a1a", "U5a1b", "U5a2",
    "U5b", "U5b1", "U5b1b", "U5b1c", "U5b1d", "U5b1d1", "U5b1d1a'f",
    "U5b1d1a", "U5b1d1a2", "U5b1d1a3", "U5b1d1a4", "U5b1d1a5",
    "U5b2", "U5b2a", "U5b2b", "U5b2c",
    "U6", "U6a", "U7", "U8", "U8a", "U8b",
    "K", "K1", "K1a", "K1a1", "K1a4", "K1b", "K1c", "K1f", "K2", "K2a", "K2b",
]


def safe_filename(clade: str) -> str:
    s = clade.replace("/", "_sl_").replace('"', "_dq_").replace("'", "_sq_")
    s = s.replace("*", "_st_").replace("?", "_qm_").replace("+", "_pl_").replace("^", "_ct_")
    s = re.sub(r"[^A-Za-z0-9_.-]", "_", s)
    return s or hashlib.sha1(clade.encode("utf-8")).hexdigest()[:12]


def is_archaic_outgroup(sample: dict) -> bool:
    root_mt = (sample.get("root_mt") or "").strip().upper()
    name = (sample.get("name") or "").lower()
    hg = (sample.get("haplogroup_mt") or "").lower()
    if root_mt in ("AA", "AB"):
        return True
    for tok in ("neanderthal", "denisova", "vindija", "altai", "chagyrskaya"):
        if tok in name or tok in hg:
            return True
    return False


def fetch_clade(clade: str, consec_429: list[int]):
    cpath = os.path.join(CACHE_DIR, f"{safe_filename(clade)}.json")
    if os.path.exists(cpath) and os.path.getsize(cpath) > 20:
        with open(cpath, "r", encoding="utf-8") as f:
            return clade, json.load(f), True

    url = f"https://discover.familytreedna.com/resources/mtdna/{urllib.parse.quote(clade, safe='')}.json"
    backoffs = [30, 60, 90]
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=15, context=CTX) as r:
                raw = r.read().decode("utf-8")
            data = json.loads(raw)
            with open(cpath, "w", encoding="utf-8") as f:
                f.write(raw)
            consec_429[0] = 0
            time.sleep(DELAY_SEC)
            return clade, data, False
        except urllib.error.HTTPError as e:
            if e.code in (403, 404):
                return clade, None, False
            if e.code == 429:
                consec_429[0] += 1
                wait_s = backoffs[min(attempt, len(backoffs) - 1)]
                print(f"  [429 on {clade} (#{consec_429[0]})] backing off {wait_s}s...", flush=True)
                if consec_429[0] >= 4:
                    raise RuntimeError(f"Aborting: {consec_429[0]} consecutive 429s at {clade}")
                time.sleep(wait_s)
            else:
                time.sleep(3 * (attempt + 1))
        except Exception as e:
            print(f"  [err on {clade}: {e}] retry {attempt + 1}...", flush=True)
            time.sleep(3 * (attempt + 1))
    return clade, None, False


def record_ancient(ancient_map: dict, samples: list):
    for a in samples:
        code = a.get("code")
        if not code or is_archaic_outgroup(a):
            continue
        prev = ancient_map.get(code)
        if prev is None or (len(a.get("haplogroup_mt") or "") > len(prev.get("haplogroup_mt") or "")):
            ancient_map[code] = {
                "code": code,
                "name": a.get("name") or code,
                "haplogroup_mt": a.get("haplogroup_mt"),
                "haplogroup_mrca": a.get("haplogroup_mrca"),
                "root_mt": a.get("root_mt"),
                "haplogroup_y": a.get("haplogroup_y"),
                "sex": a.get("sex"),
                "latitude": a.get("latitude"),
                "longitude": a.get("longitude"),
                "site": a.get("site") or a.get("geography"),
                "country_name": a.get("country_name"),
                "age_estimate_mean": a.get("age_estimate_mean"),
                "age_estimate_upper": a.get("age_estimate_upper"),
                "age_estimate_lower": a.get("age_estimate_lower"),
                "culture": a.get("culture"),
                "time_period": a.get("time_period"),
                "studies": a.get("studies") or [],
                "uncertain_placement": bool(a.get("uncertain_placement")),
            }


def main():
    t0 = time.time()
    seen = set()
    queue = collections.deque()
    for c in CURATED_TARGETS:
        if c not in seen:
            seen.add(c)
            queue.append(c)

    clades = {}
    missing = []
    cached_cnt = 0
    fetched_cnt = 0
    consec_429 = [0]

    while queue:
        clade = queue.popleft()
        clade_name, data, was_cached = fetch_clade(clade, consec_429)
        if was_cached:
            cached_cnt += 1
        else:
            fetched_cnt += 1
        if data is None:
            missing.append(clade_name)
            continue
        clades[clade_name] = data

        # Automatic parent-chain closure back to L
        parent = (data.get("haplogroup") or {}).get("parent_name")
        if parent and parent not in seen:
            seen.add(parent)
            queue.appendleft(parent)

        if not was_cached and (fetched_cnt % 15 == 0):
            print(
                f"  progress: {len(clades)} loaded ({fetched_cnt} fetched, {cached_cnt} cached), "
                f"{len(queue)} queued ({time.time() - t0:.1f}s)",
                flush=True,
            )

    root_data = clades["L"]
    tree_ver = root_data.get("tree") or {}
    version_str = f"{tree_ver.get('version_major')}.{tree_ver.get('version_minor')}.{tree_ver.get('version_micro')}"
    tree_name = tree_ver.get("name") or f"Mitotree {version_str}"

    denominators = {}
    for c in (root_data.get("countries") or []):
        nm, tot = c.get("name"), c.get("total")
        if nm and nm != "Unknown Origin" and tot:
            denominators[nm] = int(tot)
    for g in (root_data.get("geochart_countries") or []):
        nm, tot = g.get("name"), g.get("total")
        if nm and nm != "Unknown Origin" and tot and nm not in denominators:
            denominators[nm] = int(tot)

    nodes = {}
    ancient_map = {}

    # Harvest ancient samples from ALL cached files (including earlier HV* pulls)
    for fn in sorted(os.listdir(CACHE_DIR)):
        if not fn.endswith(".json"):
            continue
        try:
            with open(os.path.join(CACHE_DIR, fn), "r", encoding="utf-8") as f:
                cd = json.load(f)
            record_ancient(ancient_map, cd.get("ancient") or [])
        except Exception:
            pass

    for name, d in clades.items():
        hg = d.get("haplogroup") or {}
        tm = d.get("time") or {}
        countries = d.get("countries") or []
        geo = d.get("geochart_countries") or []
        tot_t = sum(c.get("count", 0) for c in countries)
        known_t = sum(c.get("count", 0) for c in countries if c.get("name") != "Unknown Origin")

        all_vars = d.get("variants") or []
        own_vars = []
        coding_cnt = hvr_cnt = fast_cnt = slow_cnt = 0
        for v in all_vars:
            reg = (v.get("region") or "").strip()
            rc = (v.get("rate_class") or "").strip()
            if reg.lower() == "coding":
                coding_cnt += 1
            elif reg.lower().startswith("hvr"):
                hvr_cnt += 1
            if rc.lower() == "fast":
                fast_cnt += 1
            elif rc.lower() == "slow":
                slow_cnt += 1
            if v.get("haplogroup") == name:
                own_vars.append({
                    "name": v.get("name"),
                    "region": reg or "Unknown",
                    "rate_class": rc or "Unknown",
                    "position": v.get("position"),
                    "weight": v.get("weight"),
                })

        children = (d.get("descendants") or {}).get("children") or []
        nodes[name] = {
            "name": name,
            "parent": hg.get("parent_name"),
            "root": hg.get("root") or "",
            "color": hg.get("color") or "",
            "formed": tm.get("formed"),
            "tmrca": tm.get("tmrca"),
            "children": children,
            "expanded": any(ch in clades for ch in children),
            "testers_total": tot_t,
            "testers_known_origin": known_t,
            "countries": [
                {"name": c.get("name"), "code": c.get("code"), "count": c.get("count", 0), "total": c.get("total")}
                for c in countries
            ],
            "geochart_countries": [
                {"name": g.get("name"), "count": g.get("count", 0), "total": g.get("total"), "frequency": g.get("frequency")}
                for g in geo
            ],
            "variants_count": len(all_vars),
            "own_variants": own_vars[:10],
            "coding_count": coding_cnt,
            "hvr_count": hvr_cnt,
            "fast_count": fast_cnt,
            "slow_count": slow_cnt,
        }
        record_ancient(ancient_map, d.get("ancient") or [])

    summary = {
        "fetched_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "tree_version": version_str,
        "tree_name": tree_name,
        "clade_count": len(nodes),
        "expanded_count": sum(1 for n in nodes.values() if n["expanded"]),
        "missing_count": len(missing),
        "missing_sample": missing[:30],
        "expand_policy": {
            "h_min_testers": 0,
            "eur_min_testers": 0,
            "global_min_testers": 0,
            "max_clades": len(nodes),
        },
        "country_denominators": denominators,
        "nodes": nodes,
        "ancient_samples_raw": list(ancient_map.values()),
    }

    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(summary, f, separators=(",", ":"))

    print(
        f"\nDONE in {time.time() - t0:.1f}s!\n"
        f"  Tree: {tree_name} (v{version_str})\n"
        f"  Curated connected clades: {len(nodes)} ({summary['expanded_count']} with children loaded, {len(missing)} 404/skipped)\n"
        f"  Network fetched: {fetched_cnt}, cached: {cached_cnt}\n"
        f"  Unique ancient samples (incl. cache): {len(ancient_map)}\n"
        f"  Output: {OUT_PATH} ({os.path.getsize(OUT_PATH):,} bytes)",
        flush=True,
    )


if __name__ == "__main__":
    main()
