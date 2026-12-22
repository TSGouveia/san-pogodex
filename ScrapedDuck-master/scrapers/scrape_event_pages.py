"""Reads a LeekDuck event page into structured details (bonuses, featured Pokémon per day, raids, moves...).

The result is stored as the event's `extraData`, which the site reads as `ev.details`:
  description   first paragraphs of the event description
  schedule      [{label, date, time}] for multi-day events ("Day 1", "Day 2")
  bonuses       [str]                       (the event modal lists these)
  bonusItems    [{text, icon}]              icon = LeekDuck bonus icon key (xp, stardust2x, candy, ...)
  ticketBonuses [{text, icon}]              bonuses that need the paid ticket
  ticketPrice   "US$4.99"
  bonusNotes    [str]                       footnotes under the bonus list
  spawns        [{name, asset_url, shiny_available, day, rare}]
  raids         [{name, tier, asset_url, shiny_available}]
  eggs          [{name, egg, asset_url, shiny_available}]
  moves         [{pokemon, move, kind, from, until}]   until = "9:00 p.m." when the page says when it ends
  shinies       [name]
  research      [{title, price}]
"""
import re
from bs4 import BeautifulSoup

MONTHS = "January|February|March|April|May|June|July|August|September|October|November|December"
SPAWN_SECTIONS = {"spawns", "featured-pokemon", "featured-pokémon", "wild-encounters"}


TIER_WORDS = {"one": "1", "two": "2", "three": "3", "four": "4", "five": "5", "six": "6"}


def _clean(t):
    return re.sub(r"\s+", " ", t or "").strip()


def _icon_key(img):
    if not img or not img.get("src"):
        return ""
    return img["src"].rsplit("/", 1)[-1].rsplit(".", 1)[0]


def _pkmn_list(ul):
    out = []
    for li in ul.select("li.pkmn-list-item"):
        name_el = li.select_one(".pkmn-name")
        if not name_el:
            continue
        name = _clean(name_el.get_text(" "))
        img = li.select_one(".pkmn-list-img img")
        box = li.select_one(".pkmn-list-img")
        classes = (box.get("class") or []) if box else []
        out.append({
            "name": name,
            "asset_url": img.get("src", "") if img else "",
            "shiny_available": bool(li.select_one(".shiny-icon")),
            "egg": next((c.replace("egg", "") for c in classes if re.fullmatch(r"egg\d+km", c)), ""),
        })
    return out


def _evolve_moves(text):
    """"Evolve Charcadet from 2:00 p.m. to 9:00 p.m. local time to get an Armarouge that knows the Charged Attack
    Armor Cannon or a Ceruledge that knows the Charged Attack Bitter Blade." -> one entry per evolution."""
    m = re.search(r"Evolve (.+?) to get (an? .+ that knows the .+)", text)
    if not m:
        return []
    # who evolves, without "(Treecko's Evolution)" and the time window
    frm = re.sub(r"\s*\(.*?\)", "", m.group(1))
    frm = re.sub(r"\s+(?:during|from \d|between|before|by|until|up to|or up to|within|while)\b.*$", "", frm).strip()
    until = re.search(r"(?:ends at|until|to) (\d{1,2}(?::\d\d)? [ap]\.?m\.?)", text)
    out = []
    for x in re.finditer(r"\ban? ([A-Z][^,]*?) that knows the (Charged|Fast) Attack (.+?)"
                         r"(?=,? (?:or|and) (?:to get )?an? [A-Z]|\s*[.!,](?:\s|$)|\s*$)", m.group(2)):
        out.append({"pokemon": x.group(1), "move": x.group(3), "kind": x.group(2), "from": frm,
                    **({"until": until.group(1)} if until else {})})
    return out


def _day_of(text, schedule):
    """Day index (1-based) of a schedule row whose date appears in `text`."""
    for i, row in enumerate(schedule):
        m = re.search(rf"({MONTHS})\s+(\d+)", row.get("date", ""))
        if m and re.search(rf"\b{m.group(1)}\s+{m.group(2)}\b", text):
            return i + 1
    return 0


def _join_split_bonuses(d):
    """LeekDuck sometimes splits one sentence into tiles: "Increased chance to encounter Shiny Abra", "Shiny Aipom",
    "and Shiny Popplio from Field Research". Put it back together."""
    items, out = d["bonusItems"], []
    for it in items:
        if re.match(r"and\s", it["text"]) and out:
            parts = [it["text"]]
            while len(out) > 1 and re.match(r"Shiny\s", out[-1]["text"]):
                parts.insert(0, out.pop()["text"])
            out[-1] = {**out[-1], "text": ", ".join([out[-1]["text"]] + parts)}
        else:
            out.append(it)
    if len(out) != len(items):
        d["bonusItems"], d["bonuses"] = out, [x["text"] for x in out]


def parse_event_page(html):
    soup = BeautifulSoup(html, "html.parser")
    pc = soup.select_one(".page-content")
    if not pc:
        return None
    for t in pc(["script", "style", "svg"]):
        t.decompose()

    d = {"description": [], "schedule": [], "bonuses": [], "bonusItems": [], "ticketBonuses": [], "bonusNotes": [],
         "spawns": [], "raids": [], "eggs": [], "moves": [], "shinies": [], "research": []}

    for row in pc.select(".event-schedule .schedule-row"):
        d["schedule"].append({
            "label": _clean(row.select_one(".label").get_text()) if row.select_one(".label") else "",
            "date": _clean(row.select_one(".date").get_text()).rstrip(",") if row.select_one(".date") else "",
            "time": _clean(row.select_one(".time").get_text()) if row.select_one(".time") else "",
        })

    desc = pc.select_one(".event-description")
    if desc:
        d["description"] = [_clean(p.get_text(" ")) for p in desc.find_all("p") if _clean(p.get_text(" "))][:3]

    section = ""      # big section (bonuses, features, spawns, raids, research, shiny, moves, ...)
    sub = ""          # sub heading text inside it
    ticket = False    # inside a "Ticketed Bonus" / "Event Ticket" block
    day = 0
    rare = False
    tier = ""
    seen_spawn = set()

    for el in pc.find_all(["h2", "h3", "p", "ul", "div"]):
        cls = el.get("class") or []
        if el.find_parent(class_="header-page"):
            continue
        # The description's text is read above; Pokémon lists in it (Max Mondays) are the featured Pokémon
        if el.find_parent(class_="event-description") and not (el.name == "ul" and "pkmn-list-flex" in cls):
            continue
        if el.find_parent("li"):
            continue
        text = _clean(el.get_text(" "))

        if el.name == "h2" and "event-section-header" in cls:
            section = (el.get("id") or "").lower()
            sub, ticket, day, rare, tier = "", False, 0, False, ""
            continue
        if el.name == "h2":
            hid = (el.get("id") or "").lower()
            if not hid and text.lower() == "leek duck":
                break  # author box: end of the article
            sub = text
            tier, rare = "", False
            if hid in ("event-ticket",) or "ticket" in text.lower() and section in ("bonuses", ""):
                ticket = True
            if hid in SPAWN_SECTIONS or text.lower() in ("featured pokémon", "wild encounters"):
                section = "spawns" if section in ("features", "spawns", "") else section
            continue
        if el.name == "h3":
            sub_h3 = text
            m = re.search(r"^(?:Appearing in )?(?:(\d|One|Two|Three|Four|Five|Six)[- ]Star(?: Shadow)?|(?:Super )?(Mega|Shadow)) Raids?\b", text, re.I)
            if m:
                tier = m.group(1) or m.group(2)
                tier = TIER_WORDS.get(tier.lower(), tier)
            elif "ticket" in text.lower():
                ticket = True
            else:
                sub = sub_h3
            continue

        if el.name == "div" and "bonus-item" in cls:
            item = {"text": _clean(el.select_one(".bonus-text").get_text(" ")) if el.select_one(".bonus-text") else text,
                    "icon": _icon_key(el.select_one(".item-circle img"))}
            if ticket:
                d["ticketBonuses"].append(item)
            else:
                d["bonuses"].append(item["text"])
                d["bonusItems"].append(item)
            continue

        if el.name == "p" and text:
            low = text.lower()
            if section == "bonuses" and text.startswith("*"):
                d["bonusNotes"].append(text)
            if ticket and not d.get("ticketPrice"):
                m = re.search(r"US\$\s?\d+(?:\.\d\d)?", text)
                if m:
                    d["ticketPrice"] = m.group(0).replace(" ", "")
            if section == "spawns" or section == "":
                dd = _day_of(text, d["schedule"])
                if dd:
                    day, rare = dd, False
                if "might even encounter" in low or "rarely" in low or "lucky" in low and "encounter" in low:
                    rare = True
            if section == "moves" or "knows the" in low:
                evolved = _evolve_moves(text)
                if evolved:
                    d["moves"].extend(evolved)
                else:
                    m = re.search(r"^(.+?) (?:caught|obtained) .*?(?:will )?knows? the (Charged|Fast) Attack (.+?)\s*[.!]?$", text)
                    if m:
                        d["moves"].append({"pokemon": m.group(1), "move": m.group(3), "kind": m.group(2), "from": ""})
            if section == "research" and sub:
                m = re.search(r"US\$\s?\d+(?:\.\d\d)?", text)
                cur = next((r for r in d["research"] if r["title"] == sub), None)
                if not cur:
                    d["research"].append({"title": sub, "price": m.group(0).replace(" ", "") if m else ""})
                elif m and not cur["price"]:
                    cur["price"] = m.group(0).replace(" ", "")
            continue

        if el.name == "ul" and "pkmn-list-flex" in cls:
            mons = _pkmn_list(el)
            if section == "raids" or tier:
                for x in mons:
                    d["raids"].append({"name": x["name"], "tier": tier or "", "asset_url": x["asset_url"],
                                       "shiny_available": x["shiny_available"]})
            elif section == "shiny":
                for x in mons:
                    if x["name"] not in d["shinies"]:
                        d["shinies"].append(x["name"])
            elif any(x["egg"] for x in mons) or section == "eggs":
                for x in mons:
                    d["eggs"].append({"name": x["name"], "egg": x["egg"], "asset_url": x["asset_url"],
                                      "shiny_available": x["shiny_available"]})
                if section in ("spawns", ""):
                    for x in mons:
                        k = (x["name"], day)
                        if k not in seen_spawn:
                            seen_spawn.add(k)
                            d["spawns"].append({"name": x["name"], "asset_url": x["asset_url"],
                                                "shiny_available": x["shiny_available"], "day": day, "rare": rare})
            elif section in ("spawns", ""):
                for x in mons:
                    k = (x["name"], day)
                    if k in seen_spawn:
                        continue
                    seen_spawn.add(k)
                    d["spawns"].append({"name": x["name"], "asset_url": x["asset_url"],
                                        "shiny_available": x["shiny_available"], "day": day, "rare": rare})

    _join_split_bonuses(d)

    # A single-day event has no "day" split
    if len(d["schedule"]) < 2:
        for s in d["spawns"]:
            s["day"] = 0

    # Raid Hours list their bosses only in the description ("A Raid Hour featuring A, B, and C is scheduled")
    if not d["raids"] and d["description"]:
        m = re.search(r"Raid Hour featuring (.+?) is scheduled", " ".join(d["description"]))
        if m:
            names = [n.strip() for n in re.split(r",\s*(?:and\s+)?|\s+and\s+", m.group(1)) if n.strip()]
            d["raids"] = [{"name": n, "tier": "5", "asset_url": "", "shiny_available": False} for n in names]

    return {k: v for k, v in d.items() if v}
