"""Wild spawns from snacknap.com: only the "Today" tab (not the all-time or Unown ones).

The page lists how many of each Pokemon were seen today; spawnRate is the share (%) of all of today's
sightings. Costumes are separate entries there and are added to the regular Pokemon. Forms with other
types (Galarian Darumaka, Paldean Wooper, Oricorio styles...) stay separate, with their own name, types,
CP and image: the recommended Megas depend on the types.
"""
import json
import re

import requests
from bs4 import BeautifulSoup

from scrapers.cp_utils import load_pokedex_map, get_pokedex_stats, get_cp_for_level
from scrapers.scrape_raids import get_boss_image_url

URL = "https://www.snacknap.com/pokemon/spawns"
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
}
ARTWORK = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork"
# Non-regional forms with their own types (regional ones come from get_boss_image_url)
FORM_ART = {
    "castform (sunny)": 10013, "castform (rainy)": 10014, "castform (snowy)": 10015,
    "oricorio (pom-pom style)": 10123, "oricorio (pa'u style)": 10124, "oricorio (sensu style)": 10125,
}
UNITS = {"K": 1e3, "M": 1e6, "B": 1e9}


def _parse_count(text):
    """'1.83M' -> 1830000, '739' -> 739"""
    m = re.fullmatch(r"([\d.]+)([KMB]?)", str(text or "").replace(",", "").strip())
    return int(round(float(m.group(1)) * UNITS.get(m.group(2), 1))) if m else 0


def _types_of(entry):
    """Lowercase types of a Pokedex entry or regionForm"""
    types = [(entry.get(k) or {}).get("type", "") for k in ("primaryType", "secondaryType")]
    return [t.replace("POKEMON_TYPE_", "").lower() for t in types if t]


def _form_name(name):
    """'Wooper (Paldean Winter 2026)' -> 'Paldean Wooper'; other names are kept"""
    m = re.match(r"(.+?) \((Alolan|Galarian|Hisuian|Paldean)\b[^)]*\)$", name)
    return f"{m.group(2)} {m.group(1)}" if m else name


def parse_today(html, poke_map):
    """Today tab entries, grouped by dex number + types (types is None for the regular form)"""
    pane = BeautifulSoup(html, "html.parser").select_one("#today-tab-pane")
    groups = {}
    for el in pane.select("[data-stats]") if pane else []:
        stats = json.loads(el["data-stats"])
        # List rows carry the exact daily count; the top 3 (podium) only have the rounded one
        cell = el.select_one(".is-primary[data-val]")
        count = int(cell["data-val"]) if cell else _parse_count(stats.get("daily"))
        if count <= 0:
            continue
        dex_nr = int(stats["id"])
        types = [t["n"].lower() for t in stats.get("types") or []]
        # A few entries come without types: treat those as the regular form
        base_types = _types_of(poke_map.get(dex_nr) or {})
        is_form = bool(types and base_types and set(types) != set(base_types))
        entry = groups.setdefault((dex_nr, frozenset(types) if is_form else None), {
            "dexNr": dex_nr, "count": 0, "shiny": False,
            "name": _form_name(stats["name"]) if is_form else None,
            "types": types if is_form else None,
        })
        entry["count"] += count
        entry["shiny"] = entry["shiny"] or bool(stats.get("shiny"))
    return list(groups.values())


def _form_stats(poke_map, entry):
    """Stats of the regionForm with the same types, or None"""
    for form in ((poke_map.get(entry["dexNr"]) or {}).get("regionForms") or {}).values():
        if form and set(_types_of(form)) == set(entry["types"]):
            return get_pokedex_stats({"FORM": form}, "FORM")
    return None


def scrape_spawns():
    print("Scraping today's Wild Spawns from snacknap.com...")
    poke_map = load_pokedex_map()
    try:
        r = requests.get(URL, headers=HEADERS, timeout=60)
        r.raise_for_status()
        entries = parse_today(r.content.decode("utf-8", errors="replace"), poke_map)
    except Exception as e:
        print(f"Error scraping spawns: {e}")
        return []

    total = sum(e["count"] for e in entries)
    spawns = []
    for e in sorted(entries, key=lambda e: -e["count"]):
        spawn = {
            "dexNr": e["dexNr"],
            "spawnRate": round(e["count"] / total * 100, 2),
            "canBeShiny": e["shiny"],
        }
        stats = None
        if e["types"]:
            art = FORM_ART.get(e["name"].lower())
            spawn["name"] = e["name"]
            spawn["types"] = e["types"]
            spawn["asset_url"] = f"{ARTWORK}/{art}.png" if art else get_boss_image_url(e["name"], e["dexNr"])
            stats = _form_stats(poke_map, e)
        stats = stats or get_pokedex_stats(poke_map, e["dexNr"])
        if stats:
            spawn["combatPower"] = {
                "normal": get_cp_for_level(stats["atk"], stats["def"], stats["sta"], level=30, min_iv=0)
            }
        spawns.append(spawn)
    print(f"Successfully scraped {len(spawns)} wild spawns seen today!")
    return spawns
