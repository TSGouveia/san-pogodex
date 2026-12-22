import os
import json
import datetime
import sys

# Ensure scrapers module import path
sys.path.append(os.path.dirname(__file__))

from scrapers.scrape_events import scrape_events
from scrapers.past_events import archive_past_events
from scrapers.scrape_raids import scrape_raids
from scrapers.scrape_research import scrape_research
from scrapers.scrape_eggs import scrape_eggs
from scrapers.scrape_rocket import scrape_rocket
from scrapers.scrape_promos import scrape_promo_codes
from scrapers.scrape_party import scrape_party
from scrapers.scrape_pokedex import scrape_pokedex, scrape_types
from scrapers.scrape_buddy import scrape_buddy_distances
from scrapers.scrape_mega_attacks import scrape_mega_attacks
from scrapers.scrape_pvp import scrape_pvp
from scrapers.scrape_pvp_rankings import scrape_pvp_rankings
from scrapers.scrape_pve_rankings import scrape_pve_rankings
from scrapers.scrape_spawns import scrape_spawns

def ensure_files_dir():
    paths = [
        os.path.join(os.path.dirname(__file__), "files"),
        os.path.join(os.path.dirname(__file__), "..", "files")
    ]
    for p in paths:
        if not os.path.exists(p):
            os.makedirs(p, exist_ok=True)

def save_json(filename, data):
    ensure_files_dir()
    paths = [
        os.path.join(os.path.dirname(__file__), "files", filename),
        os.path.join(os.path.dirname(__file__), "..", "files", filename)
    ]
    for filepath in paths:
        with open(filepath, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=4, ensure_ascii=False)

        min_filename = filename.replace(".json", ".min.json")
        min_filepath = filepath.replace(".json", ".min.json")
        with open(min_filepath, "w", encoding="utf-8") as f:
            json.dump(data, f, separators=(",", ":"), ensure_ascii=False)

def main():
    print("=== STARTING SCRAPEDDUCK MAIN ORCHESTRATOR ===")
    
    # 1. Scrape Pokedex & Types FIRST so pokedex.json exists for cp_utils
    pokedex = scrape_pokedex()
    save_json("pokedex.json", pokedex)

    types = scrape_types()
    save_json("types.json", types)

    # 2. Scrape Events
    events = scrape_events()
    save_json("events_past.json", archive_past_events(events))  # reads the previous events.json: keep before the next line
    save_json("events.json", events)

    # 3. Scrape Raids & Max Battles
    raids, max_battles = scrape_raids()
    save_json("raids.json", raids)
    if isinstance(raids, dict) and "schedule" in raids:
        save_json("raids_schedule.json", raids["schedule"])
    save_json("maxBattles.json", max_battles)

    # 4. Scrape Research
    research = scrape_research()
    save_json("research.json", research)

    # 5. Scrape Eggs
    eggs = scrape_eggs()
    save_json("eggs.json", eggs)

    # 6. Scrape Rocket
    rocket = scrape_rocket()
    save_json("rocketLineups.json", rocket)

    # 7. Scrape Promo Codes
    promo_codes = scrape_promo_codes()
    save_json("promoCodes.json", promo_codes)

    # 8. Scrape Party Challenges
    party_challenges = scrape_party()
    save_json("partyChallenges.json", party_challenges)

    # 9. Scrape Buddy Distances
    buddy_distances = scrape_buddy_distances()
    save_json("buddyDistances.json", buddy_distances)

    # 10. Scrape Wild Spawns (today's, from SnackNap); on failure keep the previous data
    spawns = scrape_spawns()
    if spawns:
        save_json("spawns.json", spawns)

    # 11. Scrape Mega Attacks
    mega_attacks = scrape_mega_attacks()
    save_json("megaAttacks.json", mega_attacks)

    # 12. Scrape GO Battle League (latest season with Pokémon encounters)
    pvp = scrape_pvp()
    save_json("pvp.json", pvp)

    # 13. PvP rankings per league (PvPoke), trimmed to rank / score / moveset
    pvp_rankings = scrape_pvp_rankings()
    if pvp_rankings:
        save_json("pvpRankings.json", pvp_rankings)

    # 14. Raid attacker rankings per type (DialgaDex method and data)
    pve_rankings = scrape_pve_rankings()
    if pve_rankings:
        save_json("pveRankings.json", pve_rankings)

    # Save metadata with timestamp so the client knows when data was updated
    metadata = {
        "updatedAt": datetime.datetime.now(datetime.timezone.utc).isoformat()
    }
    save_json("metadata.json", metadata)

    print("=== SCRAPE COMPLETE ===")

if __name__ == "__main__":
    main()
