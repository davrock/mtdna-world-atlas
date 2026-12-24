#!/usr/bin/env python3
"""Automated integrity & EU GDPR zero-PII verification gate for public/data/mtdna-world-atlas.json."""
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ATLAS_PATH = os.path.join(ROOT, "public", "data", "mtdna-world-atlas.json")


def clade_slug(clade: str) -> str:
    return (
        clade.replace('"', "_to_")
        .replace("'", "_")
        .replace("+", "_p")
        .replace("^", "_c")
        .replace("*", "_s")
        .replace("/", "_")
    )


def main():
    with open(ATLAS_PATH, "r", encoding="utf-8") as f:
        raw = f.read()
    d = json.loads(raw)
    meta = d["meta"]

    mc = {c["clade"]: c for c in d["major_clades"]}
    root_n = mc["L"]["global_testers"]
    assert root_n >= 300_000, f"Unexpectedly low L testers: {root_n}"
    assert "Mitotree" in meta.get("tree_name", ""), f"Bad tree_name: {meta.get('tree_name')}"
    for req in ("L", "L0", "M", "N", "R", "H", "U", "U5", "K", "J", "T", "V", "I", "W", "X", "A", "B", "C", "D", "U5b1d1a5"):
        assert req in mc and mc[req]["global_testers"] >= 20, f"Missing/low haplogroup {req}"

    # Slug collision gate across all loaded clades
    slugs = [clade_slug(c["clade"]) for c in d["lookup"]["clades"]]
    assert len(slugs) == len(set(slugs)), "Slug collision detected among Mitotree clades!"

    all_anc = d["ancient"]["geocoded"] + d["ancient"]["pending_coords"]
    codes = [a["code"] for a in all_anc]
    assert len(codes) == len(set(codes)), "Duplicate ancient sample codes!"
    assert len(d["ancient"]["geocoded"]) >= 500, f"Too few geocoded burials: {len(d['ancient']['geocoded'])}"
    assert meta["ancient_female_count"] > 100, f"Too few ancient females: {meta['ancient_female_count']}"
    assert meta["ancient_male_count"] > 100, f"Too few ancient males: {meta['ancient_male_count']}"

    # EU GDPR Zero-PII gate
    assert '"surname"' not in raw, "GDPR VIOLATION: surname key!"
    assert '"kit"' not in raw, "GDPR VIOLATION: kit key!"
    emails = re.findall(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", raw)
    assert not emails, f"PRIVACY VIOLATION: emails found: {emails[:5]}"
    for forbidden in ["genealogy.db", "gmail.com"]:
        assert forbidden.lower() not in raw.lower(), f"PRIVACY VIOLATION: forbidden token '{forbidden}'"

    assert len(d["phylogeny"]["nodes"]) == meta["discover_clades_loaded"]
    assert len(d["heatmap"]["cells"]) == len(d["heatmap"]["countries"]) * len(d["heatmap"]["clades"])

    # Geographic sanity checks
    hm = {(c["country"], c["clade"]): (c["prevalence_pct"] or 0) for c in d["heatmap"]["cells"]}
    assert hm[("Ireland", "H")] > 35, f"Expected Ireland H > 35%, got {hm[('Ireland', 'H')]}"
    assert hm[("Ireland", "U5")] > 7, f"Expected Ireland U5 > 7%, got {hm[('Ireland', 'U5')]}"
    assert hm[("Finland", "U5")] > 12, f"Expected Finland U5 > 12%, got {hm[('Finland', 'U5')]}"
    assert hm[("Japan", "D")] > 20, f"Expected Japan D > 20%, got {hm[('Japan', 'D')]}"
    assert hm[("Nigeria", "L")] > 50, f"Expected Nigeria L > 50%, got {hm[('Nigeria', 'L')]}"

    # Verify full-population carriers formula (Ireland H ~43% of 5.3M -> ~2.3M)
    ie_h = next(c for c in mc["H"]["countries"] if c["country"] == "Ireland")
    assert 1_800_000 < ie_h["est_living_carriers"] < 2_900_000, f"Unexpected Ireland H living carriers: {ie_h['est_living_carriers']}"

    print(
        f"PASS: All World mtDNA integrity & EU GDPR zero-PII checks passed!\n"
        f"  {meta['tree_name']}: {root_n:,} global testers across {meta['discover_clades_loaded']} clades ({meta['discover_clades_expanded']} expanded)\n"
        f"  Ancient DNA: {meta['ancient_geocoded']:,} geocoded + {meta['ancient_pending_coords']:,} pending "
        f"(♀ {meta['ancient_female_count']:,} / ♂ {meta['ancient_male_count']:,})\n"
        f"  Heatmap: {len(d['heatmap']['countries'])} countries x {len(d['heatmap']['clades'])} haplogroups\n"
        f"  Ireland H={hm[('Ireland', 'H')]:.1f}%, U5={hm[('Ireland', 'U5')]:.1f}% | "
        f"Finland U5={hm[('Finland', 'U5')]:.1f}% | Japan D={hm[('Japan', 'D')]:.1f}% | Nigeria L={hm[('Nigeria', 'L')]:.1f}%"
    )


if __name__ == "__main__":
    main()
