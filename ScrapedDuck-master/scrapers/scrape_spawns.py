"""Wild spawns from snacknap.com: only the "Today" tab (not the all-time or Unown ones).

The page lists how many of each Pokemon were seen today; spawnRate is the share (%) of all of today's
sightings. Forms and costumes are separate entries there and are added up per species, because the site
and the apps look spawns up by dex number.
"""
import json
import re

import requests
from bs4 import BeautifulSoup

from scrapers.cp_utils import load_pokedex_map, get_pokedex_stats, get_cp_for_level

URL = "https://www.snacknap.com/pokemon/spawns"
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
}
UNITS = {"K": 1e3, "M": 1e6, "B": 1e9}


def _parse_count(text):
    """'1.83M' -> 1830000, '739' -> 739"""
    m = re.fullmatch(r"([\d.]+)([KMB]?)", str(text or "").replace(",", "").strip())
    return int(round(float(m.group(1)) * UNITS.get(m.group(2), 1))) if m else 0


def parse_today(html):
    """{dexNr: {"count", "shiny"}} from the Today tab"""
    pane = BeautifulSoup(html, "html.parser").select_one("#today-tab-pane")
    species = {}
    for el in pane.select("[data-stats]") if pane else []:
        stats = json.loads(el["data-stats"])
        # List rows carry the exact daily count; the top 3 (podium) only have the rounded one
        cell = el.select_one(".is-primary[data-val]")
        count = int(cell["data-val"]) if cell else _parse_count(stats.get("daily"))
        if count <= 0:
            continue
        entry = species.setdefault(int(stats["id"]), {"count": 0, "shiny": False})
        entry["count"] += count
        entry["shiny"] = entry["shiny"] or bool(stats.get("shiny"))
    return species


def scrape_spawns():
    print("Scraping today's Wild Spawns from snacknap.com...")
    try:
        r = requests.get(URL, headers=HEADERS, timeout=60)
        r.raise_for_status()
        species = parse_today(r.content.decode("utf-8", errors="replace"))
    except Exception as e:
        print(f"Error scraping spawns: {e}")
        return []

    total = sum(s["count"] for s in species.values())
    poke_map = load_pokedex_map()
    spawns = []
    for dex_nr, s in sorted(species.items(), key=lambda kv: -kv[1]["count"]):
        spawn = {
            "dexNr": dex_nr,
            "spawnRate": round(s["count"] / total * 100, 2),
            "canBeShiny": s["shiny"],
        }
        stats = get_pokedex_stats(poke_map, dex_nr)
        if stats:
            spawn["combatPower"] = {
                "normal": get_cp_for_level(stats["atk"], stats["def"], stats["sta"], level=30, min_iv=0)
            }
        spawns.append(spawn)
    print(f"Successfully scraped {len(spawns)} wild spawns seen today!")
    return spawns
