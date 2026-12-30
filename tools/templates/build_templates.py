#!/usr/bin/env python3
"""Makes data/tables/templates.json, service_years.json and threat_weights.json.

    python3 tools/templates/build_templates.py --study <folder> --threats <threats.json> --aircraft <aircraft_types.json> [--check]

<folder> holds the study of the groups: gabarits.json, annees_service.json and aerodrome.json.
threats.json and aircraft_types.json are those of DCS Mission Plan (data/), where their sources are written.
The same input always gives the same bytes; --check fails if the tables in the repository are not those bytes.
"""
import argparse
import json
import re
import sys
from pathlib import Path

import engine_constants as our

HERE = Path(__file__).resolve().parent
TABLES = HERE.parent.parent / "data" / "tables"
LAST_YEAR_STUDIED = 2020


def read(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def number(value):
    return int(value) if float(value).is_integer() else value


def origins(sentence):
    """The words that open each part of « lu : …  ; mesuré : … »."""
    found = re.findall(r"(mesuré|lu|supposé)\b[^:;]*:", sentence)
    return list(dict.fromkeys(our.ORIGINS[word] for word in found))


def layout(variant):
    return {
        "id": variant["id"],
        "name": {"fr": variant["nom_fr"], "en": variant["nom_en"]},
        "moving": variant["en_marche"],
        "spacingFrom": origins(variant["origine_ecarts"]),
        "units": [[our.LEVELS[p["niveau"]], p["type"], number(p["x"]), number(p["y"]), number(p["cap"]),
                   our.PARTS[p["groupe"]]] for p in variant["pieces"]],
    }


def level(source):
    return {
        "alarm": source["alerte"],
        "dispersalS": source["dispersion_s"],
        "asks": {"fr": source["demande_fr"], "en": source["demande_en"]},
    }


def years(source):
    """The study stops in 2020: a unit still in use that year has no end."""
    last = source["annees"]["fin"]
    return [source["annees"]["debut"], None if last == LAST_YEAR_STUDIED else last]


def era(source):
    return {"from": source.get("de", 0), "to": None if source["a"] == LAST_YEAR_STUDIED else source["a"], "replace": source["remplace"]}


def template(source, real_en):
    return {
        "id": our.TEMPLATE_IDS[source["id"]],
        "name": {"fr": source["nom_fr"], "en": source["nom_en"]},
        "role": our.ROLES[source["role"]],
        "family": our.FAMILIES[source["famille"]],
        "fixed": source["site_fixe"],
        "faces": our.FACES[source["orientation"]],
        "years": years(source),
        "periods": [our.PERIODS[p] for p in source["periodes"]],
        "confidence": our.CONFIDENCE[source["confiance_disposition"]],
        "real": {"fr": source["reel_fr"], "en": real_en[source["id"]]},
        "eras": [era(e) for e in source["epoques"]],
        "levels": {our.LEVEL_NAMES[k]: level(v) for k, v in source["niveaux"].items()},
        "layouts": [layout(v) for v in source["variantes"]],
        "sources": source["sources"],
    }


def building_site(row):
    site_id, name_fr, name_en, role, pieces = row
    return {
        "id": site_id, "name": {"fr": name_fr, "en": name_en}, "role": role, "family": "any", "fixed": True,
        "faces": "threat", "years": [1950, None], "periods": ["coldWar", "modern"], "confidence": "low", "eras": [],
        "levels": {name: {"alarm": 0, "dispersalS": 0} for name in our.LEVEL_NAMES.values()},
        "layouts": [{"id": "A", "name": {"fr": "compacte", "en": "compact"}, "moving": False, "spacingFrom": ["assumed"],
                     "units": [[0, t, x, y, h, "static"] for t, x, y, h in pieces]}],
    }


def levels_of(asks_by_level):
    return {name: {"alarm": 0 if name == "easy" else 2, "dispersalS": 0, "asks": {"fr": asks[0], "en": asks[1]}}
            for name, asks in asks_by_level.items()}


def escort(row):
    site_id, name_fr, name_en, family, years, eras, units = row
    return {
        "id": site_id, "name": {"fr": name_fr, "en": name_en}, "role": "guns", "family": family, "fixed": False, "faces": "road",
        "years": years, "periods": ["coldWar", "modern"], "confidence": "low",
        "real": {"fr": "Composition supposée par nous.", "en": "Composition assumed by us."}, "eras": eras,
        "levels": levels_of(our.ESCORT_ASKS),
        "layouts": [{"id": "A", "name": {"fr": "colonne", "en": "column"}, "moving": True, "spacingFrom": ["assumed"],
                     "units": [[level, kind, -behind, 0, 0, "site"] for level, kind, behind in units]}],
        "sources": [],
    }


def bofors_battery():
    layouts = [{"id": letter, "name": {"fr": name_fr, "en": name_en}, "moving": False, "spacingFrom": ["assumed"],
                "units": [list(unit) for unit in units]} for letter, name_fr, name_en, units in our.BOFORS_LAYOUTS]
    return {
        "id": "nato-bofors", "name": {"fr": "Batterie de Bofors de 40 mm", "en": "40 mm Bofors battery"}, "role": "guns",
        "family": "nato", "fixed": True, "faces": "threat", "years": our.BOFORS_YEARS, "periods": ["coldWar"], "confidence": "low",
        "real": {"fr": "Disposition supposée par nous ; trois à huit canons.", "en": "Layout assumed by us; three to eight guns."},
        "eras": [],
        "levels": levels_of(our.BOFORS_ASKS),
        "layouts": layouts, "sources": [],
    }


def airfield_piece(piece, types):
    kind = types.get(piece["type"], piece["type"]) if types else piece["type"]
    if kind is None:
        return None
    static = kind in our.STATIC_PARTS_ON_AIRFIELD
    row = {"level": our.LEVELS[piece["niveau"]], "type": kind, "part": "static" if static else "guard"}
    if piece["ancre"] == "piste":
        row.update(along=piece["le_long"], acrossM=piece["lateral_m"])
    else:
        row.update(besideM=piece["ecart_m"])
    return row


def airfield(source):
    def family(types, parked):
        rows = [airfield_piece(p, types) for p in source["pieces"]]
        return {"pieces": [r for r in rows if r], "parked": parked}

    parked_east = [{"to": None if p["jusqu_a"] == LAST_YEAR_STUDIED else p["jusqu_a"], "types": p["types"]}
                   for p in source["avions_au_sol"]["types_par_annee"]]
    counts = source["avions_au_sol"]
    return {
        "spacingFrom": ["assumed"],
        "parkedCount": {our.LEVEL_NAMES[k]: counts[k] for k in our.LEVELS},
        "east": family(None, parked_east),
        "nato": family(our.NATO_AIRFIELD_TYPES, our.NATO_PARKED),
    }


def templates_table(study, field, real_en):
    return {
        "format": "mg-templates-v1",
        "note": "x forward (towards the threat, or along the road), y to the right, metres; heading in degrees, clockwise from forward. "
                "A unit is present from its level up: 0 easy, 1 normal, 2 hard.",
        "skills": {our.LEVEL_NAMES[k]: v for k, v in study["niveaux_ia"].items()},
        "replaceBefore": study["remplacements"]["avant"],
        "replaceAfter": study["remplacements"]["apres"],
        "replaceForCountry": study["equivalents_pays"]["types"],
        "templates": [*(template(g, real_en) for g in study["gabarits"]), bofors_battery(), *map(escort, our.ESCORTS)],
        "sites": [building_site(row) for row in our.BUILDING_SITES],
        "airfield": airfield(field),
    }


def years_table(study):
    sources = sorted({row["source"] for kind in ("vehicules", "appareils") for row in study[kind] if row["source"]})
    place = {source: i for i, source in enumerate(sources)}

    def row(entry):
        return [entry["emploi_depuis"], entry["entree_modele"], entry.get("emploi_jusqua"), our.ORIGINS[entry["origine"]],
                our.CONFIDENCE[entry["confiance"]], place.get(entry["source"])]

    return {
        "format": "mg-service-years-v1",
        "note": "First year the type can stand for its family, year of the exact model, last common year (null: still in use in 2020), "
                "origin of the date, confidence, index in sources (null: none).",
        "vehicles": {v["type"]: row(v) for v in study["vehicules"]},
        "aircraft": {v["type"]: row(v) for v in study["appareils"]},
        "sources": sources,
    }


def unit_weights(points, systems):
    units = {kind: {"points": value} for kind, value in {**our.MORE_POINTS, **points}.items()}
    for system in systems:
        for kind in system["pieces"]:
            entry = units.setdefault(kind, {})
            entry["radarM"] = max(entry.get("radarM", 0), system["detect_m"])
            if system["fire_m"] and kind not in our.NOT_ARMED:
                entry["rangeM"] = max(entry.get("rangeM", 0), system["fire_m"])
                entry.setdefault("points", our.OTHER_GUN_POINTS)
    for entry in units.values():
        entry.setdefault("points", 0)
    return {kind: units[kind] for kind in sorted(units)}


def weights_table(budget, systems, aircraft):
    helicopters = set(aircraft["helicopters"])

    def plane(kind, weight):
        rotary = kind in helicopters
        row = {"weight": weight, "category": "helicopter" if rotary else "plane",
               "cruiseKmh": our.CRUISE_KMH.get(kind, our.CRUISE_HELICOPTER if rotary else our.CRUISE_JET),
               "rangeKm": our.RANGE_KM[kind]}
        if kind in budget["capables_sead"]:
            row["sead"] = True
        return row

    return {
        "format": "mg-threat-weights-v1",
        "note": "Weights and points are assumed, to be set after the first missions flown. Ranges are those of DCS Mission Plan.",
        "difficulty": {our.LEVEL_NAMES[k]: number(v) for k, v in budget["coefficients"].items()},
        "skill": {our.LEVEL_NAMES[k]: number(v) for k, v in budget["coefficient_ia"].items()},
        "runwayM": {"usual": our.RUNWAY_USUAL_M, "types": dict(sorted(our.RUNWAY_M.items()))},
        "aircraft": {kind: plane(kind, budget["poids_appareils"][kind]) for kind in sorted(budget["poids_appareils"])},
        "units": unit_weights(budget["points_par_type"], systems),
    }


def one_line(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def text_of(table, open_keys):
    """JSON with one entry per line under open_keys, so that a change shows as the lines that changed."""
    parts = []
    for key, value in table.items():
        if key in open_keys and isinstance(value, list):
            body = "[\n" + ",\n".join(one_line(v) for v in value) + "\n]"
        elif key in open_keys:
            body = "{\n" + ",\n".join(f"{one_line(k)}:{one_line(v)}" for k, v in value.items()) + "\n}"
        else:
            body = one_line(value)
        parts.append(f"{one_line(key)}:{body}")
    return "{\n" + ",\n".join(parts) + "\n}\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--study", required=True, type=Path)
    parser.add_argument("--threats", required=True, type=Path)
    parser.add_argument("--aircraft", required=True, type=Path)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    study = read(args.study / "gabarits.json")
    texts = {
        "templates.json": text_of(templates_table(study, read(args.study / "aerodrome.json"), read(HERE / "real_units_en.json")),
                                  {"templates", "sites"}),
        "service_years.json": text_of(years_table(read(args.study / "annees_service.json")), {"vehicles", "aircraft", "sources"}),
        "threat_weights.json": text_of(weights_table(study["budget"], read(args.threats)["systems"], read(args.aircraft)),
                                       {"aircraft", "units"}),
    }
    stale = [name for name, text in texts.items() if not (TABLES / name).exists() or (TABLES / name).read_text(encoding="utf-8") != text]
    if args.check:
        sys.exit(f"out of date: {', '.join(stale)}" if stale else 0)
    for name, text in texts.items():
        (TABLES / name).write_text(text, encoding="utf-8")
        print(f"{name}: {len(text.encode()) / 1024:.0f} KiB")


if __name__ == "__main__":
    main()
