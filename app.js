/**
 * SilphRoad Dex - Core Application JavaScript
 * Dynamic Pokémon GO PokéDex Loader, local storage state persistence, and filtering.
 */

import { auth, db } from './firebase.js';
import { initDexImport } from './dexImport.js';
import { 
    signInWithEmailAndPassword, 
    createUserWithEmailAndPassword, 
    signOut, 
    onAuthStateChanged,
    GoogleAuthProvider,
    signInWithPopup,
    signInWithRedirect,
    getRedirectResult,
    updateProfile,
    sendPasswordResetEmail
} from 'firebase/auth';
import { 
    doc, 
    getDoc, 
    setDoc,
    collection,
    query,
    where,
    getDocs,
    updateDoc,
    arrayUnion,
    arrayRemove,
    onSnapshot,
    writeBatch,
    deleteDoc
} from 'firebase/firestore';

// Global Application Database loaded dynamically
let pokemonDatabase = [];
let rawPokedexData = null;
let hideUnreleased = false;

// Safe lowercasing helper function
function safeLower(val) {
    return (val && typeof val === 'string') ? val.toLowerCase() : (val != null ? String(val).toLowerCase() : '');
}

// Ntfy Notification helper for error alerts (with rate limiting and deduplication)
let lastNtfySentTime = 0;
const sentNtfyMessages = new Set();

window.sendNtfyNotification = function(message, title = 'PoGo Website Warning', tags = 'warning') {
    const now = Date.now();
    if (sentNtfyMessages.has(message) || (now - lastNtfySentTime < 5000)) {
        return;
    }
    sentNtfyMessages.add(message);
    lastNtfySentTime = now;

    try {
        fetch('https://ntfy.sh/lazysan', {
            method: 'POST',
            headers: {
                'Title': title,
                'Tags': tags
            },
            body: message
        }).catch(err => console.error('Failed to send ntfy notification:', err));
    } catch (e) {
        console.error('Error sending ntfy notification:', e);
    }
};

window.addEventListener('error', (event) => {
    // Do not spam ntfy for image load failures (handled by UI fallbacks)
    if (event.target && event.target.tagName === 'IMG') {
        return;
    }
    if (window.sendNtfyNotification) {
        const msg = event.message || 'Erro JavaScript';
        window.sendNtfyNotification(`Erro no site: ${msg}`, 'PoGo Website Error', 'warning,bug');
    }
}, true);

const regionalFormPokeApiIds = {
  "rattata-alola": "10091",
  "raticate-alola": "10092",
  "raticate-totem-alola": "10093",
  "pikachu-alola-cap": "10099",
  "raichu-alola": "10100",
  "sandshrew-alola": "10101",
  "sandslash-alola": "10102",
  "vulpix-alola": "10103",
  "ninetales-alola": "10104",
  "diglett-alola": "10105",
  "dugtrio-alola": "10106",
  "meowth-alola": "10107",
  "persian-alola": "10108",
  "geodude-alola": "10109",
  "graveler-alola": "10110",
  "golem-alola": "10111",
  "grimer-alola": "10112",
  "muk-alola": "10113",
  "exeggutor-alola": "10114",
  "marowak-alola": "10115",
  "meowth-galar": "10161",
  "ponyta-galar": "10162",
  "rapidash-galar": "10163",
  "slowpoke-galar": "10164",
  "slowbro-galar": "10165",
  "farfetchd-galar": "10166",
  "farfetch-d-galar": "10166",
  "weezing-galar": "10167",
  "mr-mime-galar": "10168",
  "articuno-galar": "10169",
  "zapdos-galar": "10170",
  "moltres-galar": "10171",
  "slowking-galar": "10172",
  "corsola-galar": "10173",
  "zigzagoon-galar": "10174",
  "linoone-galar": "10175",
  "darumaka-galar": "10176",
  "darmanitan-galar-standard": "10177",
  "darmanitan-galar-zen": "10178",
  "darmanitan-galar": "10177",
  "yamask-galar": "10179",
  "stunfisk-galar": "10180",
  "growlithe-hisui": "10229",
  "arcanine-hisui": "10230",
  "voltorb-hisui": "10231",
  "electrode-hisui": "10232",
  "typhlosion-hisui": "10233",
  "qwilfish-hisui": "10234",
  "sneasel-hisui": "10235",
  "samurott-hisui": "10236",
  "lilligant-hisui": "10237",
  "zorua-hisui": "10238",
  "zoroark-hisui": "10239",
  "braviary-hisui": "10240",
  "sliggoo-hisui": "10241",
  "goodra-hisui": "10242",
  "avalugg-hisui": "10243",
  "decidueye-hisui": "10244",
  "tauros-paldea": "10250",
  "tauros-paldea-combat-breed": "10250",
  "tauros-paldea-combat": "10250",
  "tauros-combat-breed": "10250",
  "tauros-combat": "10250",
  "tauros-paldea-blaze-breed": "10251",
  "tauros-paldea-blaze": "10251",
  "tauros-blaze-breed": "10251",
  "tauros-blaze": "10251",
  "tauros-paldea-aqua-breed": "10252",
  "tauros-paldea-aqua": "10252",
  "tauros-aqua-breed": "10252",
  "tauros-aqua": "10252",
  "wooper-paldea": "10253",
  "basculin-white-striped": "10247",
  "basculin-white": "10247",
  "basculin-blue-striped": "10016",
  "basculin-blue": "10016"
};

const shinySpriteScaleCompensation = {"710":1.249,"711":1.266,"721":1.102,"808":0.739,"809":0.931,"849":0.731,"890":0.964,"899":0.958,"900":0.874,"901":0.903,"902":0.945,"903":0.895,"904":0.882,"905":0.846,"906":0.836,"907":0.866,"909":0.933,"910":0.74,"911":0.914,"912":0.84,"913":0.926,"914":0.927,"915":0.705,"916":0.844,"917":0.754,"918":0.867,"919":0.703,"920":0.943,"921":0.941,"922":0.949,"923":0.956,"924":0.851,"925":0.882,"927":0.954,"928":0.768,"929":0.878,"931":1.14,"932":0.847,"933":0.904,"934":0.915,"935":1.121,"936":0.945,"937":0.958,"938":0.877,"939":0.655,"942":0.85,"943":0.841,"944":0.852,"945":0.838,"946":1.164,"948":0.704,"949":0.904,"950":0.853,"951":1.158,"952":0.917,"953":0.945,"954":1.031,"955":1.099,"957":1.088,"958":1.036,"960":0.611,"961":0.779,"962":0.913,"963":0.842,"964":0.842,"965":0.929,"966":0.908,"967":0.872,"969":0.97,"971":0.914,"972":0.953,"976":0.946,"977":0.964,"978":0.874,"979":0.906,"981":0.891,"982":0.779,"984":0.943,"985":0.864,"986":0.837,"987":0.946,"988":0.897,"989":0.899,"990":0.962,"991":0.83,"992":1.04,"993":0.909,"995":0.901,"996":0.942,"997":0.942,"998":0.971,"999":0.886,"1000":0.903,"1001":0.866,"1003":0.933,"1007":0.834,"1008":0.909,"1009":0.957,"1010":0.944,"1011":1.177,"1012":1.313,"1013":1.106,"1015":0.968,"1017":0.949,"1018":1.054,"1019":0.949,"1020":0.947,"1022":0.947,"1024":0.823,"1025":0.952,"10091":0.798,"10092":0.802,"10093":0.802,"10100":0.804,"10101":0.804,"10102":0.851,"10103":0.8,"10104":0.916,"10105":0.752,"10106":0.891,"10107":0.798,"10108":0.802,"10109":0.891,"10110":0.928,"10111":0.834,"10112":0.886,"10113":0.952,"10114":0.912,"10115":0.876,"10118":0.804,"10120":0.924,"10123":0.846,"10124":0.796,"10125":0.8,"10126":0.8,"10127":0.863,"10136":0.798,"10140":0.971,"10149":0.876,"10152":0.954,"10161":0.771,"10162":0.655,"10163":0.796,"10164":0.848,"10165":0.855,"10166":0.834,"10167":0.851,"10168":0.884,"10169":0.914,"10170":0.808,"10171":0.928,"10173":0.64,"10174":0.827,"10175":0.872,"10176":0.651,"10177":0.84,"10179":0.823,"10180":0.808,"10181":0.804,"10182":0.867,"10184":0.804,"10185":0.888,"10186":0.764,"10187":0.823,"10188":0.952,"10189":0.941,"10190":0.962,"10191":0.848,"10193":0.874,"10194":0.928,"10195":0.918,"10196":0.861,"10197":0.891,"10198":0.882,"10199":0.884,"10200":0.884,"10201":0.817,"10202":0.926,"10203":0.768,"10204":0.903,"10205":0.888,"10206":0.863,"10207":0.924,"10208":0.916,"10209":0.903,"10210":0.754,"10211":0.958,"10213":0.893,"10214":0.749,"10215":0.758,"10216":0.76,"10217":0.76,"10218":0.825,"10219":0.971,"10220":0.861,"10221":0.739,"10222":0.935,"10223":0.804,"10224":0.783,"10225":0.924,"10226":0.817,"10227":0.796,"10228":0.971,"10229":0.823,"10230":0.964,"10233":1.031,"10234":0.781,"10235":0.756,"10237":0.848,"10238":0.823,"10239":0.855,"10240":0.897,"10241":0.863,"10242":0.851,"10243":0.794,"10245":0.931,"10246":0.937,"10247":0.752,"10248":0.933,"10249":0.848,"10251":0.953,"10252":1.056,"10254":0.859,"10259":0.946,"10260":1.042,"10261":1.047,"10262":1.037,"10263":0.96,"10272":1.172,"10273":0.947,"10274":0.947,"10275":0.949};

function updateModalPokemonImageDisplay(artworkId) {
    if (!modalPokeImg) return;
    const normal = modalPokeImg.dataset.normal || modalPokeImg.src;
    const shiny = modalPokeImg.dataset.shiny || normal;
    modalPokeImg.src = isModalShinyActive ? shiny : normal;
    if (modalPokeImgContainer) {
        modalPokeImgContainer.classList.toggle('is-shiny', isModalShinyActive);
    }
    if (modalShinyToggleBtn) {
        modalShinyToggleBtn.classList.toggle('active', isModalShinyActive);
    }
    const targetId = String(artworkId || modalPokeImg.dataset.artworkId || '');
    if (isModalShinyActive && targetId && shinySpriteScaleCompensation[targetId]) {
        const scaleVal = shinySpriteScaleCompensation[targetId];
        modalPokeImg.style.setProperty('--shiny-scale', scaleVal);
    } else {
        modalPokeImg.style.removeProperty('--shiny-scale');
    }
}

// PokeAPI name -> id ("froslass-mega" -> "10285"), from the full /pokemon list; cached so it is ready before the
// background refresh lands. Covers every Mega / Primal / form PokeAPI knows, including future ones.
let pokeApiIdMapping = (() => { try { return JSON.parse(localStorage.getItem('pokeapi_id_mapping') || '{}') || {}; } catch (e) { return {}; } })();

function getRegionalFormPokeApiId(name) {
    if (!name) return null;
    let nameLower = name.toLowerCase().trim();
    
    // Clean up shadow prefix if present (e.g. "Alola Shadow Sandslash" or "Shadow Alolan Rattata")
    nameLower = nameLower.replace(/\bshadow\b/g, '').replace(/\s+/g, ' ').trim();
    const nameClean = nameLower.replace(/['’]/g, '').replace(/_/g, ' ');

    // Direct checks for Tauros breeds
    if (nameClean.includes('combat breed') || nameClean.includes('combat-breed') || nameClean.includes('paldea combat') || nameClean.includes('paldea-combat')) {
        return '10250';
    }
    if (nameClean.includes('blaze breed') || nameClean.includes('blaze-breed') || nameClean.includes('paldea blaze') || nameClean.includes('paldea-blaze')) {
        return '10251';
    }
    if (nameClean.includes('aqua breed') || nameClean.includes('aqua-breed') || nameClean.includes('paldea aqua') || nameClean.includes('paldea-aqua')) {
        return '10252';
    }

    // Gimmighoul: use the Roaming form artwork instead of the Chest
    if (/gimmighoul/.test(nameClean)) return '10263';

    // Direct checks for Basculin
    if (nameClean.includes('white-striped') || nameClean.includes('white striped')) {
        return '10247';
    }
    if (nameClean.includes('blue-striped') || nameClean.includes('blue striped')) {
        return '10016';
    }

    // Direct checks for Female gender variations with distinct PokeAPI sprites
    if (nameClean.includes('basculegion') && (nameClean.includes('female') || nameClean.includes('(f)'))) {
        return '10248';
    }
    if (nameClean.includes('oinkologne') && (nameClean.includes('female') || nameClean.includes('(f)'))) {
        return '10254';
    }
    if (nameClean.includes('indeedee') && (nameClean.includes('female') || nameClean.includes('(f)'))) {
        return '10186';
    }
    if (nameClean.includes('meowstic') && (nameClean.includes('female') || nameClean.includes('(f)'))) {
        return '10025';
    }

    let key = '';
    if (/\b(alolan|alola)\b/.test(nameClean)) {
        const base = nameClean.replace(/\b(alolan|alola)\b/g, '').replace(/[()]/g, ' ').trim();
        key = `${base}-alola`;
    } else if (/\b(galarian|galar)\b/.test(nameClean)) {
        const base = nameClean.replace(/\b(galarian|galar)\b/g, '').replace(/[()]/g, ' ').trim();
        key = `${base}-galar`;
    } else if (/\b(hisuian|hisui)\b/.test(nameClean)) {
        const base = nameClean.replace(/\b(hisuian|hisui)\b/g, '').replace(/[()]/g, ' ').trim();
        key = `${base}-hisui`;
    } else if (/\b(paldean|paldea)\b/.test(nameClean)) {
        const base = nameClean.replace(/\b(paldean|paldea)\b/g, '').replace(/[()]/g, ' ').trim();
        key = `${base}-paldea`;
    }
    
    if (key) {
        key = key.replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
        if (pokeApiIdMapping[key] || regionalFormPokeApiIds[key]) {
            return pokeApiIdMapping[key] || regionalFormPokeApiIds[key];
        }
    }

    const rawKey = nameClean.replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
    if (pokeApiIdMapping[rawKey] || regionalFormPokeApiIds[rawKey]) {
        return pokeApiIdMapping[rawKey] || regionalFormPokeApiIds[rawKey];
    }

    return null;
}

function getMegaPokeApiIdFallback(key) {
    if (key && pokeApiIdMapping[key]) return pokeApiIdMapping[key];
    const fallbacks = {
        // Gen 1
        "venusaur-mega": "10033",
        "charizard-mega-x": "10034",
        "charizard-mega-y": "10035",
        "blastoise-mega": "10036",
        "beedrill-mega": "10090",
        "pidgeot-mega": "10073",
        "raichu-mega-x": "10304",
        "raichu-mega-y": "10305",
        "alakazam-mega": "10037",
        "clefable-mega": "10278",
        "victreebel-mega": "10279",
        "slowbro-mega": "10071",
        "gengar-mega": "10038",
        "kangaskhan-mega": "10039",
        "starmie-mega": "10280",
        "pinsir-mega": "10040",
        "gyarados-mega": "10041",
        "aerodactyl-mega": "10042",
        "dragonite-mega": "10281",
        "mewtwo-mega-x": "10043",
        "mewtwo-mega-y": "10044",

        // Gen 2
        "ampharos-mega": "10045",
        "steelix-mega": "10072",
        "scizor-mega": "10046",
        "heracross-mega": "10047",
        "skarmory-mega": "10284",
        "houndoom-mega": "10048",
        "tyranitar-mega": "10049",

        // Gen 3
        "sceptile-mega": "10065",
        "blaziken-mega": "10050",
        "swampert-mega": "10064",
        "gardevoir-mega": "10051",
        "sableye-mega": "10066",
        "mawile-mega": "10052",
        "aggron-mega": "10053",
        "medicham-mega": "10054",
        "manectric-mega": "10055",
        "sharpedo-mega": "10070",
        "camerupt-mega": "10087",
        "altaria-mega": "10067",
        "banette-mega": "10056",
        "absol-mega": "10057",
        "glalie-mega": "10074",
        "salamence-mega": "10089",
        "metagross-mega": "10076",
        "latias-mega": "10062",
        "latios-mega": "10063",
        "kyogre-primal": "10077",
        "groudon-primal": "10078",
        "rayquaza-mega": "10079",

        // Gen 4
        "staraptor-mega": "10308",
        "lopunny-mega": "10088",
        "garchomp-mega": "10058",
        "lucario-mega": "10059",
        "abomasnow-mega": "10060",
        "gallade-mega": "10068",

        // Gen 5
        "audino-mega": "10069",
        "chandelure-mega": "10291",

        // Gen 6
        "chesnaught-mega": "10292",
        "delphox-mega": "10293",
        "greninja-mega": "10294",
        "malamar-mega": "10297",
        "diancie-mega": "10075",

        // Gen 8
        "falinks-mega": "10303"
    };
    return fallbacks[key] || null;
}

const specialFormsMap = {
    "dialga-origin": "10245",
    "palkia-origin": "10246",
    "giratina-origin": "10007",
    "giratina-altered": "487",
    "tornadus-therian": "10019",
    "tornadus-incarnate": "641",
    "thundurus-therian": "10020",
    "thundurus-incarnate": "642",
    "landorus-therian": "10021",
    "landorus-incarnate": "645",
    "enamorus-therian": "10249",
    "enamorus-incarnate": "905",
    "hoopa-unbound": "10086",
    "hoopa-confined": "720",
    "shaymin-sky": "10006",
    "shaymin-land": "492",
    "deoxys-attack": "10001",
    "deoxys-defense": "10002",
    "deoxys-speed": "10003",
    "castform-sunny": "10013",
    "castform-rainy": "10014",
    "castform-snowy": "10015",
    "cherrim-sunshine": "10016",
    "rotom-heat": "10008",
    "rotom-wash": "10009",
    "rotom-frost": "10010",
    "rotom-fan": "10011",
    "rotom-mow": "10012",
    "wormadam-sandy": "10004",
    "wormadam-trash": "10005",
    "meloetta-pirouette": "10018",
    "keldeo-resolute": "10024",
    "oricorio-pom-pom": "10123",
    "oricorio-pau": "10124",
    "oricorio-sensu": "10125",
    "lycanroc-midnight": "10126",
    "lycanroc-dusk": "10152",
    "toxtricity-low-key": "10184",
    "eiscue-noice": "10185",
    "morpeko-hangry": "10187",
    "urshifu-rapid-strike": "10191",
    "calyrex-ice": "10193",
    "calyrex-shadow": "10194",
    "gimmighoul-roaming": "10263",
    "dudunsparce-three-segment": "10255",
    "palafin-hero": "10256",
    "maushold-family-of-three": "10257",
    "tatsugiri-droopy": "10258",
    "tatsugiri-stretchy": "10259",
    "ursaluna-bloodmoon": "10272"
};

const POKE_SPRITE_BASE_URL = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork';
const POKE_SPRITE_BACKUP_URL = 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/pokemon/other/official-artwork';
const POKE_SPRITE_SHINY_BASE_URL = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/shiny';

// Cards use small WebP copies of the official artwork (public/official-artwork, made by scripts/make_artwork_thumbs.py)
// instead of the ~130 KB originals. Anything that isn't official artwork is returned unchanged.
function thumb(url) {
    const m = String(url || '').startsWith(`${POKE_SPRITE_BASE_URL}/`) && url.match(/\/official-artwork\/((?:shiny\/)?\d+)\.png$/);
    return m ? `/official-artwork/${m[1]}.webp` : url;
}
// No small copy (e.g. a brand new form): load the original. Runs before the image's own onerror fallback.
document.addEventListener('error', e => {
    const m = e.target && e.target.tagName === 'IMG' && (e.target.getAttribute('src') || '').match(/^\/official-artwork\/(.+)\.webp$/);
    if (!m) return;
    e.stopPropagation();
    e.target.src = `${POKE_SPRITE_BASE_URL}/${m[1]}.png`;
}, true);

// Hidden panes are not rendered: opening one renders it with the current data
const isPaneHidden = id => { const el = document.getElementById(id); return !el || el.classList.contains('hidden'); };

function getActivePokemonImageUrl(pokeOrId, isShiny = null) {
    if (!pokeOrId) return '';
    const poke = (typeof pokeOrId === 'object') ? pokeOrId : pokemonDatabase.find(p => String(p.id) === String(pokeOrId) || Number(p.id) === Number(pokeOrId));
    if (!poke) return '';
    const isShinyReq = (isShiny === true || (isShiny === null && currentDexType === 'shiny'));
    if (isShinyReq) {
        const pokeApiId = getRegionalFormPokeApiId(poke.name) || (Number(poke.id) === 999 ? 10263 : poke.id);
        return `${POKE_SPRITE_SHINY_BASE_URL}/${pokeApiId}.png`;
    }
    return poke.img || `${POKE_SPRITE_BASE_URL}/${poke.id}.png`;
}

function getPokemonImageUrl(name, matchedPoke, isShiny = null) {
    const isShinyReq = (isShiny === true || (isShiny === null && currentDexType === 'shiny'));
    const baseUrl = isShinyReq ? POKE_SPRITE_SHINY_BASE_URL : POKE_SPRITE_BASE_URL;
    if (!name) return matchedPoke ? (isShinyReq ? getActivePokemonImageUrl(matchedPoke) : matchedPoke.img) : '';
    // "Super Mega X" bosses use the regular Mega sprite
    name = name.replace(/^\s*super\s+mega\s+/i, 'Mega ');
    const nameLower = name.toLowerCase().trim();

    // Check special legend forms
    if (nameLower.includes('dawn wings') || nameLower.includes('dawn_wings')) return `${baseUrl}/10156.png`;
    if (nameLower.includes('dusk mane') || nameLower.includes('dusk_mane')) return `${baseUrl}/10155.png`;
    if (nameLower.includes('ultra necrozma')) return `${baseUrl}/10157.png`;
    if (nameLower.includes('black kyurem') || nameLower.includes('kyurem black')) return `${baseUrl}/10022.png`;
    if (nameLower.includes('white kyurem') || nameLower.includes('kyurem white')) return `${baseUrl}/10023.png`;
    if (nameLower.includes('crowned sword') || nameLower.includes('zacian crowned')) return `${baseUrl}/10188.png`;
    if (nameLower.includes('crowned shield') || nameLower.includes('zamazenta crowned')) return `${baseUrl}/10189.png`;
    if (nameLower.includes('bloodmoon') || nameLower.includes('ursaluna bloodmoon')) return `${baseUrl}/10272.png`;
    if (nameLower.includes('gimmighoul')) return `${baseUrl}/10263.png`;

    // Check if it's a regional form
    const rfId = getRegionalFormPokeApiId(name);
    if (rfId) {
        return `${baseUrl}/${rfId}.png`;
    }
    
    // Check if it's a Gigantamax form
    if (nameLower.startsWith('gigantamax ') || nameLower.includes('gigantamax') || nameLower.includes('gmax')) {
        const baseName = nameLower.replace(/^gigantamax\s+/i, '').replace(/_gigantamax/i, '').replace(/-gmax/i, '').trim();
        const gmaxIds = {
            "venusaur": "10195", "charizard": "10196", "blastoise": "10197", "butterfree": "10198",
            "pikachu": "10199", "meowth": "10200", "machamp": "10201", "gengar": "10202",
            "kingler": "10203", "lapras": "10204", "eevee": "10205", "snorlax": "10206",
            "garbodor": "10207", "melmetal": "10208", "rillaboom": "10209", "cinderace": "10210",
            "inteleon": "10211", "corviknight": "10212", "orbeetle": "10213", "drednaw": "10214",
            "coalossal": "10215", "flapple": "10216", "appletun": "10217", "sandaconda": "10218",
            "toxtricity": "10219", "centiskorch": "10220", "hatterene": "10221", "grimmsnarl": "10222",
            "alcremie": "10223", "copperajah": "10224", "duraludon": "10225", "urshifu": "10226"
        };
        if (gmaxIds[baseName]) {
            return `${baseUrl}/${gmaxIds[baseName]}.png`;
        }
    }

    // Check if it's a Mega evolution
    if (nameLower.startsWith('mega ')) {
        const baseName = nameLower.replace('mega ', '').trim();
        let key = `${baseName}-mega`;
        if (nameLower.endsWith(' x')) {
            key = `${baseName.replace(' x', '')}-mega-x`;
        } else if (nameLower.endsWith(' y')) {
            key = `${baseName.replace(' y', '')}-mega-y`;
        }
        const mappedId = pokeApiIdMapping[key] || getMegaPokeApiIdFallback(key);
        if (mappedId) {
            return `${baseUrl}/${mappedId}.png`;
        }
    }

    // Check if it's Primal evolution
    if (nameLower.startsWith('primal ')) {
        const baseName = nameLower.replace('primal ', '').trim();
        let key = `${baseName}-primal`;
        const mappedId = pokeApiIdMapping[key] || getMegaPokeApiIdFallback(key);
        if (mappedId) {
            return `${baseUrl}/${mappedId}.png`;
        }
    }
    
    // Check specific special forms map (Origin, Therian, Incarnate, etc.)
    const cleanForForm = nameLower.replace(/['’]/g, '').replace(/_/g, ' ');
    for (const [key, id] of Object.entries(specialFormsMap)) {
        const parts = key.split('-');
        const base = parts[0];
        const form = parts.slice(1).join('-');
        const formSpace = parts.slice(1).join(' ');
        if (cleanForForm.includes(base) && (cleanForForm.includes(form) || cleanForForm.includes(formSpace))) {
            return `${baseUrl}/${id}.png`;
        }
    }

    // Check if it has a specific form suffix in pokeApiIdMapping
    let formKey = nameLower;
    if (nameLower.includes('altered ')) {
        formKey = `${nameLower.replace('altered ', '')}-altered`;
    } else if (nameLower.includes('origin ')) {
        formKey = `${nameLower.replace('origin ', '')}-origin`;
    } else if (nameLower.includes('therian ')) {
        formKey = `${nameLower.replace('therian ', '')}-therian`;
    } else if (nameLower.includes('incarnate ')) {
        formKey = `${nameLower.replace('incarnate ', '')}-incarnate`;
    }
    
    if (formKey !== nameLower) {
        formKey = formKey.replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-');
        const mappedId = pokeApiIdMapping[formKey];
        if (mappedId) {
            return `${baseUrl}/${mappedId}.png`;
        }
    }

    if (matchedPoke) {
        return isShinyReq ? getActivePokemonImageUrl(matchedPoke) : matchedPoke.img;
    }
    
    return '';
}


function getRegionalFormKey(rf) {
    if (!rf || !rf.formId) return '';
    const formId = rf.formId.toUpperCase();
    
    // Check Paldean Tauros breeds
    if (formId.includes('AQUA')) return 'tauros-paldea-aqua-breed';
    if (formId.includes('BLAZE')) return 'tauros-paldea-blaze-breed';
    if (formId.includes('COMBAT')) return 'tauros-paldea-combat-breed';

    const parts = formId.split('_');
    if (parts.length < 2) return '';
    
    let species = parts[0].toLowerCase().replace(/['’]/g, '');
    let regionIndex = -1;
    parts.forEach((p, idx) => {
        if (['ALOLA', 'GALAR', 'HISUI', 'PALDEA', 'WHITE_STRIPED'].some(r => p.includes(r))) {
            if (regionIndex === -1) regionIndex = idx;
        }
    });
    
    if (regionIndex > 0) {
        species = parts.slice(0, regionIndex).join('-').toLowerCase().replace(/['’]/g, '');
    }
    species = species.replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-');

    const regionPart = parts.slice(1).join('_');
    
    let suffix = '';
    if (regionPart.includes('ALOLA')) {
        suffix = 'alola';
    } else if (regionPart.includes('GALAR')) {
        suffix = 'galar';
    } else if (regionPart.includes('HISUI')) {
        suffix = 'hisui';
    } else if (regionPart.includes('PALDEA')) {
        suffix = 'paldea';
    } else if (regionPart.includes('WHITE_STRIPED')) {
        suffix = 'white-striped';
    }
    
    if (suffix) {
        return `${species}-${suffix}`;
    }
    return '';
}

function getRegionalFormDisplayName(rf) {
    if (!rf || !rf.formId) return '';
    const formId = rf.formId.toUpperCase();
    const parts = formId.split('_');
    if (parts.length < 2) return rf.names.English;
    
    const regionPart = parts.slice(1).join('_');
    let prefix = '';
    if (regionPart.includes('ALOLA')) prefix = 'Alolan';
    else if (regionPart.includes('GALAR')) prefix = 'Galarian';
    else if (regionPart.includes('HISUI')) prefix = 'Hisuian';
    else if (regionPart.includes('PALDEA')) prefix = 'Paldean';
    else if (regionPart.includes('WHITE_STRIPED')) prefix = 'White-Striped';
    
    if (prefix) {
        if (rf.names.English.toLowerCase().startsWith(prefix.toLowerCase())) {
            return rf.names.English;
        }
        return `${prefix} ${rf.names.English}`;
    }
    return rf.names.English;
}
let caughtPokemon = new Set();
let transferredPokemon = new Set();

function isPokemonTransferred(poke, transferredSet = null) {
    if (!poke) return false;
    const strId = String(poke.id);
    const numId = Number(poke.id);
    const set = transferredSet || transferredPokemon;
    return set.has(strId) || (!isNaN(numId) && set.has(numId));
}

function isPokemonCaught(pokeOrId, dexType = currentDexType) {
    if (!pokeOrId) return false;
    const poke = (typeof pokeOrId === 'object') ? pokeOrId : pokemonDatabase.find(p => String(p.id) === String(pokeOrId) || Number(p.id) === Number(pokeOrId));
    const id = poke ? poke.id : pokeOrId;
    const strId = String(id);
    const numId = Number(id);
    const set = (dexType === 'normal') ? caughtPokemon : (caughtCategoryPokemon[dexType] || caughtPokemon);
    return set.has(strId) || (!isNaN(numId) && set.has(numId));
}

function isPokemonMissing(pokeOrId, dexType = currentDexType) {
    if (!pokeOrId) return false;
    const poke = (typeof pokeOrId === 'object') ? pokeOrId : pokemonDatabase.find(p => String(p.id) === String(pokeOrId) || Number(p.id) === Number(pokeOrId));
    if (!poke) return false;
    const isCaught = isPokemonCaught(poke, dexType);
    const isTransf = (dexType === 'normal') && isPokemonTransferred(poke);
    return !isCaught || isTransf;
}
let liveEggs = [];
let liveRaids = [];
let liveRaidCalendar = []; // Pokebattler rotations with start/end (events infographic)
let liveRaidSchedule = [];
let allRaidBosses = []; // every scraped raid boss; applyRaidClock() splits them into liveRaids / liveRaidSchedule

const raidTime = v => { if (!v) return null; const d = new Date(v); return isNaN(d.getTime()) ? null : d.getTime(); };
let raidClockTimer = null;
// Started and not ended -> liveRaids; not started yet -> liveRaidSchedule; ended -> dropped.
// Re-runs itself at the next start/end so the Raids tab updates without a reload.
function applyRaidClock(rerender = false) {
    const now = Date.now();
    liveRaids = allRaidBosses.filter(r => { const s = raidTime(r.startDate), e = raidTime(r.endDate); return (s == null || s <= now) && (e == null || e > now); });
    liveRaidSchedule = allRaidBosses.filter(r => { const s = raidTime(r.startDate), e = raidTime(r.endDate); return s != null && s > now && (e == null || e > now); });
    if (rerender && typeof renderActiveRotations === 'function') renderActiveRotations();
    clearTimeout(raidClockTimer);
    const next = allRaidBosses.flatMap(r => [raidTime(r.startDate), raidTime(r.endDate)]).filter(t => t && t > now).sort((a, b) => a - b)[0];
    if (next) raidClockTimer = setTimeout(() => applyRaidClock(true), Math.min(next - now + 1000, 2 ** 31 - 1));
}
// "Mon 16/11, 06:00" (English, 24h, this device's time zone)
const fmtRaidDate = t => new Date(t).toLocaleString('en-GB', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
// one line: start -> end
function raidDatesHtml(raid) {
    const s = raidTime(raid.startDate), e = raidTime(raid.endDate);
    if (s == null && e == null) return '';
    const start = s != null ? `<strong style="color:#86efac">${fmtRaidDate(s)}</strong>` : '';
    const end = e != null ? `<strong style="color:#fda4af">${fmtRaidDate(e)}</strong>` : '';
    // flex row so the arrow icon sits on the text's centre line (a "→" glyph rides low in most fonts)
    const arrow = start && end ? '<i class="fa-solid fa-arrow-right" style="font-size:0.6rem; opacity:0.7;"></i>' : '';
    return `<div class="rotation-cp-details raid-dates"><div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;"><i class="fa-regular fa-calendar" style="font-size:0.65rem; opacity:0.7;"></i>${start}${arrow}${end}</div></div>`;
}
let liveMaxBattles = [];
let liveResearch = [];
let liveRocket = null;
let rawRocketLineups = []; // as scraped, with quotes and photos (infographic)
let liveEvents = [];
let liveSpawns = [];
let rawPvpSeason = null; // GO Battle League season (pvp.json)
let pvpRankingsData = null; // PvPoke league rankings (pvpRankings.json)
let pveRankingsData = null; // raid attacker rankings per type, DialgaDex method (pveRankings.json)
let pvpFallbackRequested = false;
let currentSpawnFilter = 'all';
let currentSpawnSearch = '';
let currentEventTab = 'calendar';
let currentEventLocation = localStorage.getItem('pogo_events_scope') || 'all';
let calendarMonthOffset = 0;
let pokedexLimit = 60;
let currentRenderedIds = new Set();
const shinySparkleSvg = `
    <svg class="shiny-icon" viewBox="0 0 24 24" fill="currentColor" title="Shiny Available" style="position: absolute; top: 0.75rem; right: 0.75rem; width: 18px; height: 18px; color: #f5a623; filter: drop-shadow(0 0 4px rgba(245, 166, 35, 0.6)); z-index: 5;">
        <path d="M12 2l1.6 3.9 3.9 1.6-3.9 1.6-1.6 3.9-1.6-3.9-3.9-1.6 3.9-1.6zM6 14l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1zM18 13l0.8 2 2 0.8-2 0.8-0.8 2-0.8-2-2-0.8 2-0.8z"/>
    </svg>
`;
const shinyCategoryIconSvg = `<svg viewBox="0 0 24 24" fill="currentColor" style="width: 18px; height: 18px; color: #fbbf24; filter: drop-shadow(0 0 3px rgba(251, 191, 36, 0.6));"><path d="M12 2l1.6 3.9 3.9 1.6-3.9 1.6-1.6 3.9-1.6-3.9-3.9-1.6 3.9-1.6zM6 14l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1zM18 13l0.8 2 2 0.8-2 0.8-0.8 2-0.8-2-2-0.8 2-0.8z"/></svg>`;
let typesDatabase = [];
let buddyDistances = {};
let megaAttacksDatabase = {};
let userCandies = {};
let userMegaEnergy = {};
let userMegaLevel3 = new Set();
let userMegaLevel4 = new Set();
let userMegaFavorites = new Set();
let megaFavoritesOnly = false;
const ALL_POKEMON_TYPES = ['normal', 'fire', 'water', 'grass', 'electric', 'ice', 'fighting', 'poison', 'ground', 'flying', 'psychic', 'bug', 'rock', 'ghost', 'dragon', 'steel', 'dark', 'fairy'];
let completedBuddyQuests = new Set();
let currentBuddyWalkSubTab = 'candies'; // 'candies' | 'mega-energy'
let currentUser = null;
let currentTrainerUsername = null;
let userDocListenerUnsubscribe = null; // Firestore real-time listener cleanup handle
let currentGenFilter = 'all';
let currentDexType = 'normal'; // 'normal' | 'shiny' | 'lucky' | 'xxl' | 'xxs' | 'soon' | 'gmax' | 'mega' | 'shadow' | 'purified' | 'hundo'
const caughtCategoryPokemon = {
    shiny: new Set(),
    lucky: new Set(),
    xxl: new Set(),
    xxs: new Set(),
    soon: new Set(),
    gmax: new Set(),
    mega: new Set(),
    shadow: new Set(),
    purified: new Set(),
    hundo: new Set()
};

function getActiveCaughtSet() {
    if (currentDexType === 'normal') return caughtPokemon;
    return caughtCategoryPokemon[currentDexType] || caughtPokemon;
}

// Checks if a raid or max battle boss represents a Mega/Primal or Gigantamax form that is missing from the player's Mega/GMax Pokédex
function isMegaOrGmaxFormMissing(name, matchedPoke) {
    if (!name) return false;
    const nameLower = safeLower(name);
    const isMega = nameLower.startsWith('mega ') || nameLower.startsWith('primal ') || nameLower.includes(' mega ') || nameLower.includes(' primal ');
    const isGmax = nameLower.startsWith('gigantamax ') || nameLower.includes('gigantamax') || nameLower.includes('gmax');
    if (!isMega && !isGmax) return false;

    const basePoke = matchedPoke || findPokemonByName(
        nameLower.replace(/^mega\s+/i, '').replace(/^primal\s+/i, '').replace(/^gigantamax\s+/i, '').replace(/\s+mega(\s+[xy])?$/i, '').trim()
    );
    if (!basePoke) return false;

    const baseId = basePoke.id;
    if (isMega) {
        const megaSet = caughtCategoryPokemon.mega || new Set();
        // Check specific mega form IDs if known (e.g. 6_MEGA_X, 6_MEGA_Y)
        if (nameLower.endsWith(' x')) {
            const idX = `${baseId}_MEGA_X`;
            return !megaSet.has(idX);
        } else if (nameLower.endsWith(' y')) {
            const idY = `${baseId}_MEGA_Y`;
            return !megaSet.has(idY);
        }
        // General check: if base id or any form of base id is in mega set
        const hasAnyMegaCaught = megaSet.has(baseId) || megaSet.has(Number(baseId)) || megaSet.has(String(baseId)) ||
            Array.from(megaSet).some(id => String(id).startsWith(`${baseId}_MEGA`));
        return !hasAnyMegaCaught;
    }

    if (isGmax) {
        const gmaxSet = caughtCategoryPokemon.gmax || new Set();
        const hasGmaxCaught = gmaxSet.has(baseId) || gmaxSet.has(Number(baseId)) || gmaxSet.has(String(baseId));
        return !hasGmaxCaught;
    }

    return false;
}

let currentSearchQuery = '';
let currentCollectionFilter = 'all'; // 'all' | 'missing' | 'caught'
let currentSortOrder = 'num-asc'; // 'num-asc' | 'num-desc' | 'name-asc'
let currentHuntMethod = 'all'; // 'all' | 'evolve' | 'wild' | 'egg' | 'raid' | 'special'
let activeModalPokemonId = null;

// DOM Elements
const pokedexGrid = document.getElementById('pokedex-grid');
const emptyState = document.getElementById('empty-state');
const searchInput = document.getElementById('search-input');
const sortSelect = document.getElementById('sort-select');
const genTabsContainer = document.getElementById('gen-tabs');
const dexTypeTabsContainer = document.getElementById('dex-type-tabs');
const dexTypesScroll = document.getElementById('dex-types-scroll');
const collectionFilterButtons = document.querySelectorAll('.radio-filters .filter-btn');

// Bulk Action Buttons
const catchAllBtn = document.getElementById('catch-all-btn');
const resetAllBtn = document.getElementById('reset-all-btn');

// Stats Dashboard Elements
const caughtCountEl = document.getElementById('caught-count');
const totalCountEl = document.getElementById('total-count');
const progressBarFill = document.getElementById('progress-bar');
const progressPctEl = document.getElementById('progress-pct');

// Region Stats Badge Elements
const activeRegionNameEl = document.getElementById('active-region-name');
const activeRegionRatioEl = document.getElementById('active-region-ratio');

// Missing Pokémon Hunt List Elements
const huntGrid = document.getElementById('hunt-grid');
const emptyHuntState = document.getElementById('empty-hunt-state');
const huntTabsContainer = document.getElementById('hunt-tabs');
const huntTabsScroll = document.getElementById('hunt-tabs-scroll');
const genTabsScroll = document.getElementById('gen-tabs-scroll');
const allCaughtBanner = document.getElementById('all-caught-banner');

// Modal Elements
const detailModal = document.getElementById('detail-modal');
const modalCloseBtn = document.getElementById('modal-close-btn');

const modalHeaderBg = document.getElementById('modal-header-bg');
const modalPokeNum = document.getElementById('modal-pokemon-num');
const modalPokeName = document.getElementById('modal-pokemon-name');
const modalPokeTypes = document.getElementById('modal-pokemon-types');
const modalPokeImg = document.getElementById('modal-pokemon-img');
const modalPokeImgContainer = document.getElementById('modal-pokemon-img-container');
const modalShinyToggleBtn = document.getElementById('modal-shiny-toggle-btn');
let isModalShinyActive = false;
const modalTabButtons = document.querySelectorAll('.modal-tab-btn');
const modalPanes = document.querySelectorAll('.tab-pane');
const modalCatchToggle = document.getElementById('modal-catch-toggle');

// Helper to map Gen Number to Region Name
const regionNames = {
    1: "Kanto",
    2: "Johto",
    3: "Hoenn",
    4: "Sinnoh",
    5: "Unova",
    6: "Kalos",
    7: "Alola",
    8: "Galar",
    8.5: "Hisui",
    9: "Paldea",
    99: "Undiscovered"
};

const dexCategoryNames = {
    normal: "Pokémon",
    shiny: "Shiny",
    lucky: "Lucky",
    xxl: "XXL",
    xxs: "XXS",
    gmax: "G-Max",
    mega: "Mega",
    shadow: "Shadow",
    purified: "Purified",
    hundo: "100%"
};

// Global indicator DOM elements
const gridFilterIndicatorEl = document.getElementById('grid-filter-indicator');
const gridFilterLabelEl = document.getElementById('grid-filter-label');
const gridFilterCountBadgeEl = document.getElementById('grid-filter-count-badge');
const gridFilterClearBtnEl = document.getElementById('grid-filter-clear-btn');

// Scraped event (events.json / events_past.json) -> the shape the site uses
function toLiveEvent(ev, key) {
    return {
        key,
        title: ev.name || ev.title || '',
        category: ev.heading || ev.eventType || ev.category || 'Event',
        banner: (ev.image || ev.banner || '').replace(/\/cdn-cgi\/image\/[^\/]+\//, '/'),
        url: ev.link || ev.url || '',
        start: ev.start,
        end: ev.end,
        desc: ev.heading || ev.description || '',
        details: ev.extraData || null,
        bonus: ev.bonus || null
    };
}

function canPokemonBeShiny(poke) {
    if (!poke) return false;
    if (poke.shiny === true || poke.canBeShiny === true || poke.shiny_available === true) return true;
    if (rawPokedexData && rawPokedexData.length > 0) {
        const rawP = rawPokedexData.find(x => x.dexNr === Number(poke.id));
        if (rawP) {
            if (rawP.assets && rawP.assets.shinyImage) return true;
            if (rawP.assetForms && Array.isArray(rawP.assetForms) && rawP.assetForms.some(a => a && a.shinyImage)) return true;
            if (rawP.shinyReleased || rawP.canBeShiny) return true;
        }
    }
    return false;
}

function updateGlobalActiveFilterIndicator() {
    if (!gridFilterIndicatorEl || !gridFilterLabelEl) return;
    
    // Active category & region:
    const dexCatName = dexCategoryNames[currentDexType] || currentDexType;
    
    let genName = 'All Regions';
    if (currentGenFilter !== 'all') {
        const gNum = parseFloat(currentGenFilter);
        genName = regionNames[gNum] || `Gen ${gNum}`;
    }
    const isGenSpecial = (currentGenFilter !== 'all');
    
    // Always visible indicator between logo and stats panel
    gridFilterIndicatorEl.classList.remove('hidden');
    
    // Format: Category • Region (e.g. "Pokémon • All Regions", "Shiny • Kanto")
    const parts = [];
    parts.push(`<span style="color: #f1f5f9; font-weight: 600;">${dexCatName}</span>`);

    if (isGenSpecial) {
        parts.push(`<span style="color: #cbd5e1; font-weight: 500;">${genName}</span>`);
    } else {
        parts.push(`<span style="color: #94a3b8; font-weight: 500;">All Regions</span>`);
    }
    
    gridFilterLabelEl.innerHTML = parts.join(' <span style="opacity: 0.35; margin: 0 1px;">•</span> ');
    
    // Compute total count of pokemon matching this filter in grid
    const fullList = getBaseListForDexType(currentDexType);
    let matchedCount = fullList.length;
    if (currentGenFilter !== 'all') {
        const genNum = parseFloat(currentGenFilter);
        matchedCount = fullList.filter(p => p.gen === genNum).length;
    }
    if (gridFilterCountBadgeEl) {
        gridFilterCountBadgeEl.textContent = `${matchedCount} Pokémon`;
    }
}

function resetAllGridFilters() {
    currentDexType = 'normal';
    currentGenFilter = 'all';
    currentCollectionFilter = 'all';
    currentSearchQuery = '';
    
    if (searchInput) searchInput.value = '';
    
    if (dexTypeTabsContainer) {
        dexTypeTabsContainer.querySelectorAll('.dex-tab-btn').forEach(btn => {
            btn.classList.toggle('active', (btn.dataset.dextype || 'normal') === 'normal');
        });
    }
    
    if (genTabsContainer) {
        genTabsContainer.querySelectorAll('.tab-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.gen === 'all');
        });
    }
    
    if (collectionFilterButtons) {
        collectionFilterButtons.forEach(btn => {
            btn.classList.toggle('active', btn.dataset.filter === 'all');
        });
    }
    
    pokedexLimit = Infinity;
    renderPokedex(true);
    renderMissingSummary();
    renderCandiesPane();
    renderActiveRotations();
    renderMegaEnergyPane();
    renderToDoPane();
    updateDashboardStats();
    updateRegionStatsBadge();
    updateGlobalActiveFilterIndicator();
}

if (gridFilterClearBtnEl) {
    gridFilterClearBtnEl.addEventListener('click', (e) => {
        e.preventDefault();
        resetAllGridFilters();
    });
}


// Permanent lists of special Pokémon GO categories
const babyPokemonIds = new Set([
    172, 173, 174, 175, 236, 238, 239, 240, 298, 360, 406, 433, 438, 439, 440, 446, 458, 848
]);

const regionalPokemon = {
    83: "East Asia", // Farfetch'd
    115: "Australia", // Kangaskhan
    122: "Europe", // Mr. Mime
    128: "North America", // Tauros
    214: "Latin America, South Florida & Texas", // Heracross
    222: "Tropical coasts", // Corsola
    313: "Europe, Asia & Australia", // Volbeat
    314: "Americas & Africa", // Illumise
    324: "South Asia", // Torkoal
    335: "Americas & Africa", // Zangoose
    336: "Europe, Asia & Australia", // Seviper
    337: "Americas & Africa", // Lunatone
    338: "Europe, Asia & Australia", // Solrock
    357: "Africa & Middle East", // Tropius
    369: "New Zealand & surrounding islands", // Relicanth
    417: "Northern regions (Canada, Alaska, Russia)", // Pachirisu
    441: "Southern Hemisphere", // Chatot
    455: "Southeast United States", // Carnivine
    480: "Asia-Pacific", // Uxie
    481: "Europe, Middle East, India & Africa", // Mesprit
    482: "Americas & Greenland", // Azelf
    511: "Europe, Middle East, India & Africa", // Pansage
    513: "Americas & Greenland", // Pansear
    515: "Asia-Pacific", // Panpour
    538: "North America & South America", // Throh
    539: "Europe, Asia, Australia & Africa", // Sawk
    556: "Central & South America, Southern US", // Maractus
    561: "Egypt & Greece", // Sigilyph
    626: "New York & surrounding areas", // Bouffalant
    664: "France", // Klefki
    707: "France", // Klefki (often shared region)
    741: "Americas & Greenland / Southern Hemisphere", // Oricorio forms
    764: "Hawaii", // Comfey
    781: "Mexico", // Hawlucha
    919: "Europe & Africa" // Charcadet / regionals (etc)
};

// Item ID name formatter
function formatItemName(itemId) {
    if (!itemId) return '';
    let id = '';
    if (typeof itemId === 'string') {
        id = itemId;
    } else if (itemId && typeof itemId === 'object' && itemId.id) {
        id = itemId.id;
    } else {
        return '';
    }
    return id
        .replace('ITEM_', '')
        .split('_')
        .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
        .join(' ');
}

// Evolution Quest name formatter
function formatQuestName(quest) {
    if (!quest) return '';
    if (typeof quest === 'string') return quest;
    if (typeof quest === 'object') {
        if (quest.names && quest.names.English) return quest.names.English;
        if (quest.text) return quest.text;
        if (quest.id) {
            return quest.id
                .replace(/_EVOLUTION_QUEST$/, '')
                .replace(/QUEST_/, '')
                .split('_')
                .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
                .join(' ');
        }
    }
    return String(quest);
}

/**
 * Formats raw spawn/event names from the API (often ALL_CAPS or Title Case with form suffixes)
 * into readable display names.
 * Examples:
 *   "MEGA BLAZIKEN"       -> "Mega Blaziken"
 *   "GIRATINA ALTERED"   -> "Giratina (Altered)"
 *   "GIRATINA_ORIGIN"    -> "Giratina (Origin)"
 *   "Tapu Koko"           -> "Tapu Koko" (unchanged)
 */
function formatSpawnName(rawName) {
    if (!rawName) return '';
    // Replace underscores with spaces, then title-case each word
    let name = rawName.replace(/_/g, ' ').trim();

    // Known form suffixes that should appear in parentheses
    const formSuffixes = [
        'ALTERED', 'ORIGIN', 'ATTACK', 'DEFENSE', 'SPEED',
        'THERIAN', 'INCARNATE', 'LAND', 'SKY', 'ARIA', 'PIROUETTE',
        'BAILE', 'POM_POM', 'PA U', 'SENSU', 'MIDDAY', 'MIDNIGHT',
        'DUSK', 'DAWN WINGS', 'DUSK MANE', 'ULTRA', 'COMPLETE',
        'ORIGINAL', 'CROWNED', 'HANGRY', 'HERO', 'RAPID STRIKE',
        'SINGLE STRIKE', 'ICE RIDER', 'SHADOW RIDER', 'GLASTRIER',
        'SPECTRIER', 'ETERNAL', 'PRIMAL', 'ASH', 'GULPING', 'GORGING',
        'ICY SNOW', 'SANDY', 'TRASH', 'PLANT', 'SANDY CLOAK', 'TRASH CLOAK',
        'PLANT CLOAK', 'WEST', 'EAST', 'NORTH', 'SOUTH'
    ];

    // Check if the name ends with a form suffix (case-insensitive)
    const upperName = name.toUpperCase();
    let basePart = name;
    let formPart = '';
    for (const suffix of formSuffixes) {
        if (upperName.endsWith(' ' + suffix)) {
            basePart = name.slice(0, name.length - suffix.length - 1).trim();
            formPart = suffix.charAt(0).toUpperCase() + suffix.slice(1).toLowerCase();
            break;
        }
    }

    // Title-case the base part
    const titleCase = str => str.split(' ')
        .map(w => w ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : '')
        .join(' ');

    const displayBase = titleCase(basePart);
    return formPart ? `${displayBase} (${formPart})` : displayBase;
}

// Weather boost helper mapping
function getWeatherBoost(types) {
    if (types.includes("water") || types.includes("bug") || types.includes("electric")) return "Rainy";
    if (types.includes("grass") || types.includes("ground") || types.includes("fire")) return "Sunny";
    if (types.includes("steel") || types.includes("ice")) return "Snowy";
    if (types.includes("ghost") || types.includes("dark")) return "Foggy";
    if (types.includes("dragon") || types.includes("flying") || types.includes("psychic")) return "Windy";
    if (types.includes("normal") || types.includes("rock")) return "Partly Cloudy";
    if (types.includes("poison") || types.includes("fighting")) return "Cloudy";
    return "Partly Cloudy";
}

async function triggerBackgroundPokeApiFetch() {
    try {
        const pokeApiRes = await fetch('https://pokeapi.co/api/v2/pokemon?limit=100000');
        if (pokeApiRes && pokeApiRes.ok) {
            const pokeApiData = await pokeApiRes.json();
            const hadMegas = Object.keys(pokeApiIdMapping).filter(k => /-(mega|primal)/.test(k)).length;
            pokeApiData.results.forEach(item => {
                const name = item.name;
                const id = item.url.split('/').filter(Boolean).pop();
                pokeApiIdMapping[name] = id;
            });
            try { localStorage.setItem('pokeapi_id_mapping', JSON.stringify(pokeApiIdMapping)); } catch (e) { }
            // New Mega art ids (first visit, or a Mega PokeAPI just added): redraw the Mega Energy pane
            const nowMegas = Object.keys(pokeApiIdMapping).filter(k => /-(mega|primal)/.test(k)).length;
            if (nowMegas !== hadMegas && typeof currentBuddyWalkSubTab !== 'undefined' && currentBuddyWalkSubTab === 'mega-energy' && typeof renderMegaEnergyPane === 'function') {
                renderMegaEnergyPane();
            }
        }
    } catch (err) {
        console.warn("Failed to fetch PokeAPI in background:", err);
    }
}

function findPokemonByName(name) {
    if (!name) return null;
    const nameLower = name.toLowerCase().trim();
    
    // 1. Direct match
    let found = pokemonDatabase.find(p => p.name && p.name.toLowerCase() === nameLower);
    if (found) return found;

    // 1b. Punctuation-insensitive match ("Ho Oh" -> "Ho-Oh", "Mr Mime" -> "Mr. Mime")
    const squash = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '');
    const nameSquashed = squash(nameLower);
    found = pokemonDatabase.find(p => p.name && squash(p.name) === nameSquashed);
    if (found) return found;

    // 2. Clean name match (e.g. remove trailing numbers, text in parenthesis, Shadow/Regional prefixes)
    let cleanName = nameLower
        .replace(/^shadow\s+/g, '') // strip "Shadow " prefix
        .replace(/^(alolan|galarian|hisuian|paldean|white-striped)\s+/g, '') // strip regional prefixes
        .replace(/\s+\d+\b/g, '') // remove trailing numbers like " 2", " 3"
        .replace(/\s*\(.*\)/g, '') // remove parentheses like "(Form 2)", "(Mega Y)"
        .trim();
        
    found = pokemonDatabase.find(p => p.name && p.name.toLowerCase() === cleanName);
    if (found) return found;
    
    // 3. Prefix match: check if name starts with any pokemon name (e.g. "Spinda Pattern 3" starts with "Spinda")
    const sortedDb = [...pokemonDatabase].sort((a, b) => b.name.length - a.name.length);
    found = sortedDb.find(p => p.name && nameLower.replace(/^shadow\s+/g, '').startsWith(p.name.toLowerCase()));
    if (found) return found;

    // 4. Word boundary substring match (e.g. "World Championships 2026 Pikachu" contains "Pikachu")
    found = sortedDb.find(p => {
        if (!p.name || p.name.length < 3) return false;
        const pName = p.name.toLowerCase();
        const regex = new RegExp(`\\b${pName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
        return regex.test(nameLower);
    });
    if (found) return found;

    return null;
}

function buildPokebattlerRaidUrl(bossName, tier = null) {
    if (!bossName) return 'https://www.pokebattler.com/raids';
    const n = bossName.trim();
    const nl = n.toLowerCase();
    const isShadow = nl.includes('shadow') || (tier && safeLower(tier).includes('shadow'));

    let suffix = null;
    const mSuf1 = nl.match(/\bmega\s+([xy])\s+(.*)/i);
    let workNl = nl;
    if (mSuf1) {
        suffix = mSuf1[1].toUpperCase();
        workNl = `mega ${mSuf1[2]} ${suffix}`;
    } else {
        const mSuf2 = nl.match(/\b(?:mega\s+)?(.*?)(?:_|\s+)mega(?:_|\s+)?([xy])\b/i);
        if (mSuf2) {
            suffix = mSuf2[2].toUpperCase();
            workNl = `mega ${mSuf2[1]} ${suffix}`;
        } else {
            const mSuf3 = nl.match(/\bmega\s+(.*?)\s+([xy])\b/i);
            if (mSuf3) {
                suffix = mSuf3[2].toUpperCase();
                workNl = `mega ${mSuf3[1]} ${suffix}`;
            }
        }
    }

    const isMega = workNl.includes('mega') || (tier && safeLower(tier).includes('mega'));

    let region = null;
    if (workNl.includes('alola') || workNl.includes('alolan')) region = 'ALOLA';
    else if (workNl.includes('galar') || workNl.includes('galarian')) region = 'GALAR';
    else if (workNl.includes('hisui') || workNl.includes('hisuian')) region = 'HISUI';
    else if (workNl.includes('paldea') || workNl.includes('paldean')) region = 'PALDEA';

    let form = null;
    if (workNl.includes('hero')) form = 'HERO';
    else if (workNl.includes('incarnate')) form = 'INCARNATE';
    else if (workNl.includes('therian')) form = 'THERIAN';
    else if (workNl.includes('origin')) form = 'ORIGIN';
    else if (workNl.includes('altered')) form = 'ALTERED';

    let base = workNl
        .replace(/\b(shadow|mega|[xy]|alola|alolan|galar|galarian|hisui|hisuian|paldea|paldean|hero|incarnate|therian|origin|altered|forme|form)\b/gi, '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');

    let slug = base;
    if (isMega && suffix) {
        slug = `${base}_MEGA_${suffix}`;
    } else if (isMega) {
        slug = `${base}_MEGA`;
    } else if (region && isShadow) {
        slug = `${base}_${region}_SHADOW_FORM`;
    } else if (region) {
        slug = `${base}_${region}_FORM`;
    } else if (form && isShadow) {
        slug = `${base}_${form}_SHADOW_FORM`;
    } else if (form) {
        slug = `${base}_${form}_FORM`;
    } else if (isShadow) {
        slug = `${base}_SHADOW_FORM`;
    }

    return `https://www.pokebattler.com/raids/${slug}`;
}

function buildPokebattlerMaxUrl(bossName) {
    if (!bossName) return 'https://www.pokebattler.com/max';
    const isGmax = /gigantamax/i.test(bossName);
    const clean = bossName.replace(/^Dynamax\s+/i, '').replace(/^Gigantamax\s+/i, '').replace(/_GIGANTAMAX/i, '').replace(/_DYNAMAX/i, '').trim().toUpperCase().replace(/\s+/g, '_');
    if (isGmax) {
        return `https://www.pokebattler.com/max/${clean}_GIGANTAMAX`;
    }
    return `https://www.pokebattler.com/max/DYNAMAX_${clean}`;
}

function normalizeRocketLineups(rawRocket) {
    if (!rawRocket) return {};
    if (!Array.isArray(rawRocket)) {
        return typeof rawRocket === 'object' ? rawRocket : {};
    }
    const map = {};
    rawRocket.forEach(lineup => {
        let name = lineup.name || '';
        name = name.replace(/^Team GO Rocket (Leader|Boss)\s+/i, '').trim();

        const ensureArray = (val) => Array.isArray(val) ? val : (val ? [val] : []);

        let first = ensureArray(lineup.firstPokemon);
        let second = ensureArray(lineup.secondPokemon);
        let third = ensureArray(lineup.thirdPokemon);

        const slotList = lineup.lineups || lineup.slots;
        let encounterSlotsFromRoot = new Set();

        if (slotList && Array.isArray(slotList)) {
            slotList.forEach(s => {
                const sNum = s.slot || s.slotNum;
                const pList = s.pokemons || s.pokemon || [];
                const isEnc = Boolean(s.encounter || s.is_encounter || s.isEncounter);
                if (isEnc) encounterSlotsFromRoot.add(sNum);

                if (sNum === 1) first = ensureArray(pList);
                if (sNum === 2) second = ensureArray(pList);
                if (sNum === 3) third = ensureArray(pList);
            });
        }

        const slots = [1, 2, 3].map(slotNum => {
            const pokeArray = slotNum === 1 ? first : (slotNum === 2 ? second : third);
            const safeArray = ensureArray(pokeArray);
            const isSlotEnc = encounterSlotsFromRoot.has(slotNum) || safeArray.some(p => p && (p.isEncounter === true || p.is_encounter === true || p.encounter === true));

            return {
                slot: slotNum,
                is_encounter: isSlotEnc,
                pokemons: safeArray.map(p => {
                    const obj = typeof p === 'object' ? { ...p } : { name: p };
                    obj.isEncounter = isSlotEnc || obj.isEncounter === true || obj.is_encounter === true || obj.encounter === true;
                    return obj;
                })
            };
        });

        map[name] = slots;
    });
    return map;
}

// Lightweight IndexedDB helper for fast offline/local caching of Pokedex & Scraped Data
const POGO_CACHE_DB = 'pogo_cache_db';
const POGO_CACHE_STORE = 'pogo_cache_store';

function openPogoCacheDB() {
    return new Promise((resolve, reject) => {
        if (!('indexedDB' in window)) {
            return reject(new Error('IndexedDB not supported'));
        }
        const req = indexedDB.open(POGO_CACHE_DB, 1);
        req.onupgradeneeded = () => {
            if (!req.result.objectStoreNames.contains(POGO_CACHE_STORE)) {
                req.result.createObjectStore(POGO_CACHE_STORE);
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

async function getPogoLocalCache(key) {
    try {
        const iDB = await openPogoCacheDB();
        return new Promise((resolve) => {
            const tx = iDB.transaction(POGO_CACHE_STORE, 'readonly');
            const req = tx.objectStore(POGO_CACHE_STORE).get(key);
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => resolve(null);
        });
    } catch (e) {
        return null;
    }
}

async function setPogoLocalCache(key, value) {
    try {
        const iDB = await openPogoCacheDB();
        return new Promise((resolve) => {
            const tx = iDB.transaction(POGO_CACHE_STORE, 'readwrite');
            tx.objectStore(POGO_CACHE_STORE).put(value, key);
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => resolve(false);
        });
    } catch (e) {
        return false;
    }
}

async function fetchCdnFile(fileName, query) {
    const rawGithubUrl = `https://raw.githubusercontent.com/TSGouveia/san-pogodex/data/files/${fileName}${query}`;
    const jsdelivrUrl = `https://cdn.jsdelivr.net/gh/TSGouveia/san-pogodex@data/files/${fileName}${query}`;
    
    // Always fetch directly from raw.githubusercontent first to ensure instant, un-cached fresh data
    try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 4000);
        const res = await fetch(rawGithubUrl, { signal: controller.signal, cache: 'no-store' });
        clearTimeout(timeoutId);
        if (res && res.ok) {
            return await res.json();
        }
    } catch (e) {
        // Fallback to jsDelivr below
    }

    // Fallback to jsDelivr
    try {
        const res2 = await fetch(jsdelivrUrl);
        if (res2 && res2.ok) {
            return await res2.json();
        }
    } catch (err) {
        console.warn(`Erro ao carregar ficheiro ${fileName}:`, err);
    }
    return null;
}

async function loadScrapedDataFromCdn() {
    // 1. Check local IndexedDB cache first
    const cachedData = await getPogoLocalCache('scraped_data_cache');

    try {
        // 2. Fetch metadata.json to check updatedAt timestamp
        let latestUpdatedAt = null;
        try {
            const meta = await fetchCdnFile('metadata.json', `?t=${Date.now()}`);
            if (meta && meta.updatedAt) {
                latestUpdatedAt = meta.updatedAt;
            }
        } catch (e) {
            console.warn("Could not fetch metadata.json timestamp:", e);
        }

        // 3. If cache is valid and up to date, reuse it!
        if (cachedData && cachedData.updatedAt && cachedData.pokedex && cachedData.pokedex.length > 0 && cachedData.rocketLineups && cachedData.partyChallenges && cachedData.megaAttacks && Object.keys(cachedData.megaAttacks).length > 0) {
            // raw.githubusercontent keeps serving the previous files for a few minutes after the scraper pushes,
            // so a cache saved right after an update may hold stale files: only trust it once it was fetched
            // 10+ minutes after that update
            const updMs = Date.parse(cachedData.updatedAt);
            const settled = !cachedData.fetchedAt || isNaN(updMs) ? false : cachedData.fetchedAt - updMs > 10 * 60 * 1000;
            if (latestUpdatedAt && latestUpdatedAt === cachedData.updatedAt && settled) {
                console.log("Serving cached Pokémon data from browser IndexedDB storage (instant & 0 network requests).");
                return cachedData;
            }
        }

        // 4. Load static JSON files with automatic fallback
        const modules = ['events', 'raids', 'maxBattles', 'research', 'eggs', 'rocketLineups', 'promoCodes', 'partyChallenges', 'buddyDistances', 'types', 'spawns', 'pokedex', 'megaAttacks', 'pvp', 'pvpRankings', 'pveRankings'];
        const cacheBustQuery = latestUpdatedAt ? `?v=${encodeURIComponent(latestUpdatedAt)}` : `?t=${Date.now()}`;
        const fetchPromises = modules.map(m => fetchCdnFile(`${m}.min.json`, cacheBustQuery));

        const results = await Promise.all(fetchPromises);
        const parsed = {};
        modules.forEach((mod, idx) => {
            parsed[mod] = results[idx];
        });
        parsed.updatedAt = latestUpdatedAt || new Date().toISOString();
        parsed.fetchedAt = Date.now();

        // 5. Save freshly fetched data to local cache
        if (parsed.pokedex && parsed.pokedex.length > 0) {
            await setPogoLocalCache('scraped_data_cache', parsed);
        }

        return parsed;
    } catch (err) {
        if (cachedData && cachedData.pokedex && cachedData.pokedex.length > 0) {
            console.warn("Network error loading static data, serving from local cache:", err);
            return cachedData;
        }
        console.warn("Could not fetch scraped static data from CDN:", err);
        return null;
    }
}

let cachedLastUpdatedFormattedDate = '';

function displayLastUpdatedTime(isoString) {
    try {
        if (isoString) {
            const date = new Date(isoString);
            if (!isNaN(date.getTime())) {
                const options = {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit'
                };
                cachedLastUpdatedFormattedDate = date.toLocaleDateString('en-US', options);
            }
        }

        if (!cachedLastUpdatedFormattedDate) return;

        const badgeEls = document.querySelectorAll('.last-updated-badge');
        const textEls = document.querySelectorAll('.last-updated-text');

        badgeEls.forEach(el => el.style.display = 'inline-flex');
        textEls.forEach(el => el.textContent = `Last Updated: ${cachedLastUpdatedFormattedDate}`);
    } catch (e) {
        console.warn("Could not display last updated date:", e);
    }
}

async function loadPokedex() {
    const loaderOverlay = document.getElementById('loader-overlay');
    const errorOverlay = document.getElementById('error-overlay');
    
    // Show loading spinner
    loaderOverlay.classList.remove('fade-out', 'hidden');
    errorOverlay.classList.add('hidden');
    
    try {
        let rawEggs = {};
        let rawRaids = {};
        let rawResearch = {};
        let rawEvents = {};

        // Fetch scraped data directly from GitHub CDN (data branch)
        const dbScrapedData = await loadScrapedDataFromCdn();

        const isNonEmpty = (val) => {
            if (!val) return false;
            if (Array.isArray(val)) return val.length > 0;
            if (typeof val === 'object') return Object.keys(val).length > 0;
            return true;
        };

        let data = null;

        let rawSpawns = null;

        if (!dbScrapedData) {
            if (window.sendNtfyNotification) window.sendNtfyNotification("Erro crítico: Falha ao carregar dados do CDN");
            throw new Error("Could not connect to CDN data storage.");
        }

        if (isNonEmpty(dbScrapedData.eggs)) { rawEggs = dbScrapedData.eggs; }
        if (isNonEmpty(dbScrapedData.raids)) rawRaids = dbScrapedData.raids;
        if (isNonEmpty(dbScrapedData.research)) rawResearch = dbScrapedData.research;
        if (isNonEmpty(dbScrapedData.rocketLineups)) { rawRocketLineups = dbScrapedData.rocketLineups; liveRocket = normalizeRocketLineups(dbScrapedData.rocketLineups); }
        if (isNonEmpty(dbScrapedData.promoCodes)) { rawPromoCodes = dbScrapedData.promoCodes; updatePromoCodesBadge(); }
        if (isNonEmpty(dbScrapedData.events)) rawEvents = dbScrapedData.events;
        if (isNonEmpty(dbScrapedData.partyChallenges)) { partyRewardsData = dbScrapedData.partyChallenges; }
        if (isNonEmpty(dbScrapedData.buddyDistances)) buddyDistances = dbScrapedData.buddyDistances;
        if (isNonEmpty(dbScrapedData.megaAttacks)) megaAttacksDatabase = dbScrapedData.megaAttacks;
        if (isNonEmpty(dbScrapedData.pvp)) rawPvpSeason = dbScrapedData.pvp;
        if (isNonEmpty(dbScrapedData.pvpRankings)) pvpRankingsData = dbScrapedData.pvpRankings;
        if (isNonEmpty(dbScrapedData.pveRankings)) pveRankingsData = dbScrapedData.pveRankings;
        if (isNonEmpty(dbScrapedData.types)) typesDatabase = dbScrapedData.types;
        if (isNonEmpty(dbScrapedData.spawns)) rawSpawns = dbScrapedData.spawns;
        if (isNonEmpty(dbScrapedData.pokedex)) {
            data = dbScrapedData.pokedex;
            rawPokedexData = data;
        }
        if (dbScrapedData.updatedAt) displayLastUpdatedTime(dbScrapedData.updatedAt);

        if (!data) {
            if (window.sendNtfyNotification) window.sendNtfyNotification("Erro crítico: Dados da Pokédex em falta no CDN");
            throw new Error("Pokédex data is missing or empty in CDN storage.");
        }
        
        const processed = [];
        const seenDexNrs = new Set();
        
        // Pass 1: Parse primary base forms
        data.forEach(p => {
            if (p.id === p.formId && !seenDexNrs.has(p.dexNr)) {
                seenDexNrs.add(p.dexNr);
                processed.push(formatPokemon(p));
            }
        });
        
        // Pass 2: Grab base forms normal forms
        data.forEach(p => {
            if (!seenDexNrs.has(p.dexNr)) {
                const hasNoFormSuffix = !p.formId.includes('_');
                if (hasNoFormSuffix || p.formId.endsWith('_NORMAL')) {
                    seenDexNrs.add(p.dexNr);
                    processed.push(formatPokemon(p));
                }
            }
        });

        // Pass 3: Fallback for any other missing entries
        data.forEach(p => {
            if (!seenDexNrs.has(p.dexNr)) {
                seenDexNrs.add(p.dexNr);
                processed.push(formatPokemon(p));
            }
        });



        processed.sort((a, b) => Number(a.id) - Number(b.id));
        pokemonDatabase = processed;

        const basculin = processed.find(p => p.id === "550");
        if (basculin) {
            if (!basculin.rawEvolutions) {
                basculin.rawEvolutions = [];
            }
            if (!basculin.rawEvolutions.some(e => e.id === "BASCULEGION")) {
                basculin.rawEvolutions.push({
                    id: "BASCULEGION",
                    formId: "BASCULEGION",
                    candies: 50
                });
            }
        }

        // 1. Parse Egg Pool from ScrapedDuck (flat array or grouped eggType format)
        liveEggs = [];
        if (Array.isArray(rawEggs)) {
            rawEggs.forEach(eggGroupOrItem => {
                const groupType = eggGroupOrItem.eggType || eggGroupOrItem.egg_type || "";
                const pokemonList = Array.isArray(eggGroupOrItem.pokemon) ? eggGroupOrItem.pokemon : [eggGroupOrItem];
                
                pokemonList.forEach(egg => {
                    const matchedPoke = findPokemonByName(egg.name);
                    const dexNr = matchedPoke ? matchedPoke.id : null;
                    if (dexNr) {
                        const rawTypeStr = (egg.eggType || groupType || '').toLowerCase();
                        let eggT = "5km";
                        if (rawTypeStr.includes("12")) eggT = "12km";
                        else if (rawTypeStr.includes("10")) {
                            eggT = (rawTypeStr.includes("sync") || egg.isAdventureSync) ? "adventure10km" : "10km";
                        }
                        else if (rawTypeStr.includes("7")) {
                            eggT = (rawTypeStr.includes("route") || egg.isGiftExchange) ? "route" : "7km";
                        }
                        else if (rawTypeStr.includes("5")) {
                            eggT = (rawTypeStr.includes("sync") || egg.isAdventureSync) ? "adventure5km" : "5km";
                        }
                        else if (rawTypeStr.includes("2")) eggT = "2km";
                        else if (rawTypeStr.includes("1")) eggT = "1km";

                        let cpObj = egg.combatPower || null;
                        if (!cpObj && (egg.max_cp || egg.maxCp || egg.cp)) {
                            const cpVal = egg.max_cp || egg.maxCp || egg.cp;
                            cpObj = { normal: { max: cpVal, min: egg.min_cp || egg.minCp } };
                        }
                        liveEggs.push({
                            dex: Number(dexNr),
                            name: egg.name,
                            eggT: eggT,
                            shiny: egg.shiny || egg.canBeShiny || false,
                            cp: cpObj,
                            rarity: egg.rarityTier || egg.rarity || null
                        });
                    }
                });
            });
        }


        // 2. Parse Raid Bosses from ScrapedDuck array or object with {current, schedule} or pokemon-go-api
        liveRaids = [];
        liveRaidSchedule = [];
        let rawRaidList = [];
        let rawScheduleList = [];

        if (rawRaids && typeof rawRaids === 'object' && !Array.isArray(rawRaids) && (rawRaids.current || rawRaids.schedule)) {
            rawRaidList = Array.isArray(rawRaids.current) ? rawRaids.current : [];
            rawScheduleList = Array.isArray(rawRaids.schedule) ? rawRaids.schedule : [];
            liveRaidCalendar = Array.isArray(rawRaids.calendar) ? rawRaids.calendar : [];
        } else if (Array.isArray(rawRaids)) {
            rawRaidList = rawRaids;
        }

        const parseSingleRaidBoss = (boss, defaultTier = '5-Star Raids') => {
            let tier = boss.tier || defaultTier;
            const isShadow = safeLower(boss.name).includes('shadow') || safeLower(tier).includes('shadow');
            if (isShadow && !tier.startsWith('Shadow')) {
                tier = 'Shadow ' + tier;
            }

            let cleanName = (boss.name || '')
                .replace(/\bAlola\b/gi, 'Alolan')
                .replace(/\bHisui\b/gi, 'Hisuian')
                .replace(/\bGalar\b/gi, 'Galarian')
                .replace(/\bPaldea\b/gi, 'Paldean')
                .replace(/^Mega\s+([XY])\s+(.+)$/i, 'Mega $2 $1')
                .replace(/\bShadow\b/gi, '')
                .replace(/\s+/g, ' ')
                .trim();

            const matchedPoke = findPokemonByName(cleanName) || findPokemonByName(boss.name);
            const estValue = (boss.estimator != null) ? Number(boss.estimator) : ((boss.estimatedPlayers != null) ? Number(boss.estimatedPlayers) : null);

            return {
                idName: matchedPoke ? matchedPoke.idName : cleanName,
                // Pokédex spelling when only the punctuation differs ("Ho Oh" -> "Ho-Oh", "Type Null" -> "Type: Null")
                name: matchedPoke && IG_SQUASH(matchedPoke.name) === IG_SQUASH(cleanName) ? matchedPoke.name : cleanName,
                tier: tier,
                image: boss.image || '',
                cp: boss.combatPower || null,
                shiny: boss.canBeShiny || false,
                types: boss.types || [],
                weatherBoosts: boss.boostedWeather || [],
                trainersText: boss.trainersText || null,
                estimatedPlayers: estValue,
                estimator: estValue,
                estimators: boss.estimators || null,
                verdict: boss.verdict || null,
                trainersNeeded: boss.trainersNeeded || null,
                trainerBoxes: boss.trainerBoxes || null,
                pokebattlerUrl: boss.pokebattlerUrl || buildPokebattlerRaidUrl(cleanName, tier),
                startDate: boss.startDate || null,
                endDate: boss.endDate || null,
                rawDate: boss.rawDate || null,
                guideUrl: boss.guideUrl || null,
                isFromSchedule: boss.isFromSchedule || false,
                counters: {},
                battleResult: null
            };
        };

        if (rawRaidList.length > 0) {
            rawRaidList.forEach(boss => {
                liveRaids.push(parseSingleRaidBoss(boss));
            });
        }

        if (rawScheduleList.length > 0) {
            rawScheduleList.forEach(boss => {
                liveRaidSchedule.push(parseSingleRaidBoss(boss));
            });
        }
        // Current vs upcoming is decided by this device's clock (Pokebattler start/end dates), not by the scraper
        allRaidBosses = [...liveRaids, ...liveRaidSchedule];
        applyRaidClock();

        // Parse Max Battles from Firestore
        liveMaxBattles = [];
        let rawMaxBattles = dbScrapedData.maxBattles || [];
        if (Array.isArray(rawMaxBattles)) {
            rawMaxBattles.forEach(boss => {
                let displayName = boss.name || '';
                // Fix potential "Dynamax Cinderace_Gigantamax" legacy scraped naming
                if (/gigantamax/i.test(displayName)) {
                    let cleaned = displayName.replace(/^Dynamax\s+/i, '').replace(/_Gigantamax/i, '').replace(/_GIGANTAMAX/i, '').replace(/^Gigantamax\s+/i, '').trim();
                    displayName = `Gigantamax ${cleaned}`;
                }
                const baseName = displayName.replace(/^Dynamax\s+/i, '').replace(/^Gigantamax\s+/i, '').trim();
                const matchedPoke = findPokemonByName(baseName);
                liveMaxBattles.push({
                    idName: matchedPoke ? matchedPoke.idName : displayName,
                    name: displayName,
                    tier: boss.tier || 'Max Battles',
                    image: boss.image || '',
                    cp: boss.combatPower || null,
                    shiny: boss.canBeShiny || false,
                    types: boss.types || [],
                    weatherBoosts: boss.boostedWeather || [],
                    pokebattlerUrl: boss.pokebattlerUrl || buildPokebattlerMaxUrl(displayName)
                });
            });
        } else if (rawRaids && rawRaids.currentList) {
            const tierMapping = {
                'super_mega': 'Super Mega Raids',
                'mega': 'Mega Raids',
                'lvl5': '5-Star Raids',
                'shadow_lvl5': 'Shadow 5-Star Raids',
                'lvl3': '3-Star Raids',
                'shadow_lvl3': 'Shadow 3-Star Raids',
                'lvl1': '1-Star Raids',
                'shadow_lvl1': 'Shadow 1-Star Raids'
            };
            for (const [key, list] of Object.entries(rawRaids.currentList)) {
                if (Array.isArray(list)) {
                    list.forEach(boss => {
                        const englishName = boss.names && boss.names.English ? boss.names.English : boss.id;
                        let rawFinalName = englishName;
                        const isShadow = (boss.level && boss.level.startsWith('shadow_')) || safeLower(englishName).includes('shadow') || safeLower(key).includes('shadow');
                        let tier = tierMapping[key] || key;
                        if (isShadow && !tier.startsWith('Shadow')) {
                            tier = 'Shadow ' + tier;
                        }

                        let cleanName = rawFinalName
                            .replace(/\bAlola\b/gi, 'Alolan')
                            .replace(/\bHisui\b/gi, 'Hisuian')
                            .replace(/\bGalar\b/gi, 'Galarian')
                            .replace(/\bPaldea\b/gi, 'Paldean')
                            .replace(/\bShadow\b/gi, '')
                            .replace(/\s+/g, ' ')
                            .trim();

                        const matchedPoke = findPokemonByName(cleanName) || findPokemonByName(rawFinalName);
                        
                        const normalMax = boss.cpRange && boss.cpRange[1] ? boss.cpRange[1] : null;
                        const boostedMax = boss.cpRangeBoost && boss.cpRangeBoost[1] ? boss.cpRangeBoost[1] : null;
                        
                        liveRaids.push({
                            idName: matchedPoke ? matchedPoke.idName : cleanName,
                            name: cleanName,
                            tier: tier,
                            image: boss.assets ? (boss.assets.image || '') : '',
                            cp: {
                                normal: normalMax ? { max: normalMax } : null,
                                boosted: boostedMax ? { max: boostedMax } : null
                            },
                            shiny: boss.shiny || false,
                            types: boss.types || [],
                            weatherBoosts: boss.weather || [],
                            counters: boss.counter || {},
                            battleResult: boss.battleResult || null
                        });
                    });
                }
            }
        }

        // 3. Parse Field Research from ScrapedDuck
        liveResearch = [];
        if (Array.isArray(rawResearch)) {
            rawResearch.forEach(t => {
                const taskText = (t.task || t.text || t.title || '').replace(/<[^>]+>/g, '').trim();
                const categoryText = (t.category || t.category_name || '').replace(/<[^>]+>/g, '').trim() || 'Field Research';
                if (t.rewards && Array.isArray(t.rewards)) {
                    const rewardList = [];
                    t.rewards.forEach(r => {
                        const pokeName = r.name || r.pokemon || '';
                        const matchedPoke = findPokemonByName(pokeName);
                        const dex = matchedPoke ? matchedPoke.id : (r.dex || null);
                        rewardList.push({
                            type: 'encounter',
                            name: pokeName,
                            dex: dex,
                            image: r.image || r.img || null,
                            shiny: r.canBeShiny || r.shiny || false,
                            min_cp: r.min_cp || (r.combatPower ? r.combatPower.min : null),
                            max_cp: r.max_cp || (r.combatPower ? r.combatPower.max : null),
                            cp: r.combatPower ? { max: r.combatPower.max, min: r.combatPower.min } : (r.cp ? { max: r.cp } : null)
                        });
                    });
                    if (rewardList.length > 0) {
                        liveResearch.push({ category: categoryText, text: taskText, rewards: rewardList });
                    }
                } else if (t.reward || t.name) {
                    const pokeName = (t.reward || t.name || '').replace(/<[^>]+>/g, '').trim();
                    const matchedPoke = findPokemonByName(pokeName);
                    const dex = matchedPoke ? matchedPoke.id : null;
                    liveResearch.push({
                        category: categoryText,
                        text: taskText,
                        rewards: [{
                            type: 'encounter',
                            name: pokeName,
                            dex: dex,
                            image: t.img || t.image || null,
                            shiny: t.shiny || t.canBeShiny || false,
                            cp: t.cp || null
                        }]
                    });
                }
            });
        }

        // 4. Parse Events from ScrapedDuck (flat array format with deduplication)
        liveEvents = [];
        const seenEventKeys = new Set();
        if (Array.isArray(rawEvents)) {
            rawEvents.forEach(ev => {
                const eventKey = ev.eventID || ev.link || ev.url || ev.title || ev.name;
                if (!eventKey || seenEventKeys.has(eventKey)) return;
                seenEventKeys.add(eventKey);

                const isStartTba = isTbaDate(ev.start);
                const isEndTba = isTbaDate(ev.end);
                // If both start and end dates are TBA, do not include the event
                if (isStartTba && isEndTba) return;

                liveEvents.push(toLiveEvent(ev, eventKey));
            });
        }
        liveEvents.sort((a, b) => {
            const da = a.start ? new Date(a.start).getTime() : 0;
            const db = b.start ? new Date(b.start).getTime() : 0;
            if (isNaN(da)) return 1;
            if (isNaN(db)) return -1;
            return da - db;
        });
        // Keep the pristine scraped list; rumors (Firestore) are layered on top of it
        scrapedEvents = liveEvents;
        applyEventRumors();

        // 5. Parse Wild Spawns strictly from Firestore database
        liveSpawns = [];
        if (rawSpawns) {
            let items = [];
            if (Array.isArray(rawSpawns.result)) {
                items = rawSpawns.result;
            } else if (Array.isArray(rawSpawns)) {
                items = rawSpawns;
            }

            items.forEach(item => {
                if (typeof item === 'object' && item !== null && !Array.isArray(item)) {
                    const dexNr = item.dexNr;
                    const internalFormId = item.internalFormId;
                    const spawnRate = parseFloat(item.spawnRate) || 0;
                    const canBeShiny = Boolean(item.canBeShiny);
                    
                    const matchedPoke = pokemonDatabase.find(p => Number(p.id) === Number(dexNr));
                    liveSpawns.push({
                        dexNr: dexNr,
                        internalFormId: internalFormId,
                        spawnRate: spawnRate,
                        shiny: canBeShiny,
                        pokemon: matchedPoke || null,
                        // Forms with other types (Galarian Darumaka) are separate entries with their own name / types / art
                        name: item.name || (matchedPoke ? matchedPoke.name : `Pokémon #${dexNr}`),
                        types: Array.isArray(item.types) ? item.types : (matchedPoke ? matchedPoke.types : null),
                        formImg: item.types ? (item.asset_url || null) : null,
                        key: item.types ? `${dexNr}-${item.types.join('-')}` : String(dexNr)
                    });
                } else if (Array.isArray(item) && item.length >= 4) {
                    const dexNr = item[0];
                    const internalFormId = item[1];
                    const spawnRate = parseFloat(item[2]) || 0;
                    const canBeShiny = Boolean(item[3]);
                    
                    const matchedPoke = pokemonDatabase.find(p => Number(p.id) === Number(dexNr));
                    liveSpawns.push({
                        dexNr: dexNr,
                        internalFormId: internalFormId,
                        spawnRate: spawnRate,
                        shiny: canBeShiny,
                        pokemon: matchedPoke || null,
                        name: matchedPoke ? matchedPoke.name : `Pokémon #${dexNr}`,
                        types: matchedPoke ? matchedPoke.types : null,
                        formImg: null,
                        key: String(dexNr)
                    });
                }
            });
            liveSpawns.sort((a, b) => b.spawnRate - a.spawnRate);
        }

        filterObtainingMethods();
        migrateCaughtState();
        buildStaticEvolutionMaps();
        cleanTransferredWhenEvolutionCaught();
        
        generateGenTabs();
        renderPokedex(true);
        renderMissingSummary();
        updateDashboardStats();
        updateRegionStatsBadge();
        renderWildSpawns();
        renderActiveRotations();
        window.sandexReady = true;
        igNative('ready');
        // ?poster=week / ?poster=month opens the events infographic straight away (SanHub links here)
        const posterMode = new URLSearchParams(window.location.search).get('poster');
        if (posterMode === 'week' || posterMode === 'month') {
            history.replaceState(null, '', window.location.pathname);
            window.openEventsInfographic(posterMode, 0);
        }
        
        // Double requestAnimationFrame (standard technique to guarantee DOM is rendered & painted)
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                // Introduce a tiny delay so GPU finishes painting completely
                setTimeout(() => {
                    loaderOverlay.classList.add('fade-out');
                    setTimeout(() => {
                        loaderOverlay.classList.add('hidden');
                        
                        // Once loader is completely gone, render the rest of the Pokedex smoothly without clearing existing items
                        if (window.SanDexNative) return; // nobody sees the grid there
                        pokedexLimit = Infinity;
                        renderPokedex(false);
                    }, 550);
                    
                    syncUpcomingReleaseDates();

                    // Fetch heavy PokeAPI mappings in the background during idle time
                    triggerBackgroundPokeApiFetch();
                }, 150);
            });
        });
        errorOverlay.classList.add('hidden');
    } catch (e) {
        console.error("API loading failed:", e);
        const errorMsgEl = document.getElementById('error-overlay-msg') || document.createElement('p');
        errorMsgEl.id = 'error-overlay-msg';
        errorMsgEl.style.color = '#ef4444';
        errorMsgEl.style.marginTop = '1rem';
        errorMsgEl.innerHTML = `<strong>Error details:</strong> ${e.message}<br><pre style="text-align:left; font-size:0.75rem; max-height:200px; overflow:auto; background:rgba(0,0,0,0.3); padding:10px; border-radius:6px; border:1px solid rgba(255,255,255,0.05);">${e.stack}</pre>`;
        const errOverlay = document.getElementById('error-overlay');
        if (errOverlay && !document.getElementById('error-overlay-msg')) {
            errOverlay.appendChild(errorMsgEl);
        }

        pokemonDatabase = [];
        
        // Show error overlay, hide loader overlay
        loaderOverlay.classList.add('hidden');
        errorOverlay.classList.remove('hidden');
        
        // Update stats to 0 since nothing is loaded
        updateDashboardStats();
        updateRegionStatsBadge();
    }
}

function isReleasingSoon(p, nowMs = Date.now()) {
    if (p.releasingSoon) return true;
    if (!p.releaseDate) return false;
    const t = new Date(p.releaseDate).getTime();
    return !isNaN(t) && t > nowMs;
}

function syncUpcomingReleaseDates() {
    if (!pokemonDatabase || pokemonDatabase.length === 0 || !liveEvents) return;
    const now = new Date();

    pokemonDatabase.forEach(poke => {
        const pokeNameLower = poke.name.toLowerCase();

        // 1. If poke has a releaseDate from data
        if (poke.releaseDate) {
            const relDate = new Date(poke.releaseDate);
            if (!isNaN(relDate.getTime())) {
                poke.releasingSoon = relDate > now;
            }
        }

        // 2. Cross-reference with upcoming liveEvents ONLY if the Pokémon is currently unreleased
        if (poke.unreleased) {
            const upcomingEvent = liveEvents.find(ev => {
                if (ev.rumorTag) return false;
                if (!ev.start) return false;
                const startDate = new Date(ev.start);
                if (isNaN(startDate.getTime()) || startDate <= now) return false;

                const title = (ev.title || '').toLowerCase();
                const desc = (ev.desc || '').toLowerCase();
                return title.includes(pokeNameLower) || desc.includes(pokeNameLower);
            });

            if (upcomingEvent) {
                try {
                    const d = new Date(upcomingEvent.start);
                    poke.releaseDate = isNaN(d.getTime()) ? upcomingEvent.start : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
                } catch(e) {
                    poke.releaseDate = upcomingEvent.start;
                }
                poke.releasingSoon = true;
            }
        }
    });
}

function calculateClientSideCombatPower(stats) {
    if (!stats) return null;
    const atk = stats.attack || stats.atk || 100;
    const def = stats.defense || stats.def || 100;
    const sta = stats.stamina || stats.sta || 100;

    const calcCp = (aIv, dIv, sIv, cpm) => {
        return Math.max(10, Math.floor(((atk + aIv) * Math.sqrt(def + dIv) * Math.sqrt(sta + sIv) * (cpm ** 2)) / 10));
    };

    const cpm50 = 0.84030000;
    const cpm25 = 0.66793400;
    const cpm20 = 0.59740001;
    const cpm15 = 0.51739399;

    return {
        maxL50: calcCp(15, 15, 15, cpm50),
        researchL15: { min: calcCp(10, 10, 10, cpm15), max: calcCp(15, 15, 15, cpm15) },
        eggsL20: { min: calcCp(10, 10, 10, cpm20), max: calcCp(15, 15, 15, cpm20) },
        raidsL20: { min: calcCp(10, 10, 10, cpm20), max: calcCp(15, 15, 15, cpm20) },
        raidsWbL25: { min: calcCp(10, 10, 10, cpm25), max: calcCp(15, 15, 15, cpm25) }
    };
}

function formatPokemon(p) {
    const idStr = String(p.dexNr).padStart(3, '0');
    const types = [
        p.primaryType ? p.primaryType.names.English.toLowerCase() : 'normal',
        p.secondaryType ? p.secondaryType.names.English.toLowerCase() : null
    ].filter(Boolean);

    const obtaining = generateObtainingMethods(p, types);

    let gen = p.generation || 1;
    if (p.dexNr >= 899 && p.dexNr <= 905) {
        gen = 8.5;
    }
    // Meltan and Melmetal override
    else if (p.dexNr === 808 || p.dexNr === 809) {
        gen = 99;
    }

    const allEvos = [...(p.evolutions || [])];
    if (p.regionForms) {
        Object.values(p.regionForms).forEach(rf => {
            if (rf && Array.isArray(rf.evolutions)) {
                rf.evolutions.forEach(e => {
                    if (!allEvos.some(existing => (existing.formId && e.formId && existing.formId === e.formId) || (existing.id === e.id))) {
                        allEvos.push(e);
                    }
                });
            }
        });
    }

    return {
        id: String(p.dexNr),
        idName: p.formId || p.id,
        num: idStr,
        name: p.names.English,
        gen: gen,
        types: types,
        img: `${POKE_SPRITE_BASE_URL}/${p.dexNr === 999 ? 10263 : p.dexNr}.png`,
        stats: {
            atk: p.stats ? p.stats.attack : 100,
            def: p.stats ? p.stats.defense : 100,
            sta: p.stats ? p.stats.stamina : 100
        },
        obtaining: obtaining,
        rawEvolutions: allEvos,
        unreleased: Boolean(p.unreleased),
        releaseDate: p.releaseDate || null,
        mega: Boolean(p.hasMegaEvolution || (p.megaEvolutions && (Array.isArray(p.megaEvolutions) ? p.megaEvolutions.length > 0 : Object.keys(p.megaEvolutions).length > 0)) || (p.assetForms && p.assetForms.some(f => f.form === "MEGA"))),
        gmax: Boolean(p.hasGigantamaxEvolution || (p.assetForms && p.assetForms.some(f => f.form === "GIGANTAMAX"))),
        shadowAvailable: p.shadowAvailable,
        combatPower: p.combatPower || calculateClientSideCombatPower(p.stats),
        quickMoves: p.quickMoves || {},
        cinematicMoves: p.cinematicMoves || {}
    };
}

// Procedural, highly-accurate obtaining parser reflecting real Pokemon GO mechanics
function generateObtainingMethods(p, types) {
    const list = [];
    const isLegendary = p.pokemonClass === "POKEMON_CLASS_LEGENDARY";
    const isMythic = p.pokemonClass === "POKEMON_CLASS_MYTHIC";
    const isBaby = babyPokemonIds.has(p.dexNr);
    const isRegional = regionalPokemon[p.dexNr];

    // Release Date / Upcoming Announcement info
    if (p.releaseDate) {
        const isFuture = new Date(p.releaseDate) > new Date();
        if (isFuture) {
            list.push({
                method: "Upcoming Debut ⏳",
                desc: `This Pokémon will be released on ${p.releaseDate}!`
            });
        }
    }

    // Meltan / Melmetal specific overrides
    if (p.dexNr === 808) {
        list.push({ method: "Mystery Box", desc: "Obtained by transferring a Pokémon to Pokémon HOME or Pokémon Let's Go Pikachu/Eevee to open the Mystery Box, spawning Meltan for 60 minutes." });
        return list;
    } else if (p.dexNr === 809) {
        list.push({ method: "Evolution", desc: "Evolves exclusively from Meltan by collecting 400 Meltan Candies." });
        return list;
    }

    // 1. Check live egg hatches pool from API
    const eggMatches = liveEggs.filter(e => e.dex === p.dexNr);
    eggMatches.forEach(egg => {
        list.push({ 
            method: "Eggs", 
            desc: `Hatchable from a ${egg.eggT || 'standard'} Egg. (Max Hatch CP: ${egg.cp && egg.cp.max ? egg.cp.max : 'N/A'})` 
        });
    });

    // 2. Check live raid bosses pool from API
    const raidMatches = liveRaids.filter(r => r.idName && p.id && r.idName.toLowerCase() === p.id.toLowerCase());
    raidMatches.forEach(raid => {
        list.push({ 
            method: "Raids", 
            desc: `Currently available as a boss in ${raid.tier || 'Raid Battles'}.` 
        });
    });

    // 3. Check live field research reward encounters from API
    const researchTasks = [];
    liveResearch.forEach(task => {
        if (task.rewards) {
            task.rewards.forEach(reward => {
                if (reward.type === 'encounter' && reward.dex === p.dexNr) {
                    researchTasks.push(task.text);
                }
            });
        }
    });
    if (researchTasks.length > 0) {
        list.push({
            method: "Field Research",
            desc: `Obtain as a reward encounter by completing the task: "${researchTasks[0]}"`
        });
    }

    // 4. Regional Lock info
    if (isRegional) {
        list.push({ 
            method: "Regional Lock", 
            desc: `Geographically restricted. Only spawns in the wild within: ${isRegional}.` 
        });
    }
    return list;
}

// Helper to get all Pokemon in the database relevant to a dex type (across all regions)
function getBaseListForDexType(dexType = currentDexType) {
    if (!pokemonDatabase || pokemonDatabase.length === 0) return [];
    let result = [...pokemonDatabase];

    if (dexType === 'gmax') {
        result = result.filter(p => p.gmax || (p.obtaining && p.obtaining.some(o => o.method.toLowerCase().includes('gmax') || o.method.toLowerCase().includes('gigantamax'))));
    } else if (dexType === 'mega') {
        result = result.filter(p => p.mega || (p.obtaining && p.obtaining.some(o => o.method.toLowerCase().includes('mega') || o.method.toLowerCase().includes('primal'))));
        
        const expandedResult = [];
        result.forEach(p => {
            const rawP = rawPokedexData ? rawPokedexData.find(x => x.dexNr === Number(p.id)) : null;
            const rawMegas = (rawP && rawP.megaEvolutions && typeof rawP.megaEvolutions === 'object' && !Array.isArray(rawP.megaEvolutions))
                ? rawP.megaEvolutions
                : null;
            const megaKeys = rawMegas ? Object.keys(rawMegas) : [];

            if (megaKeys.length > 0) {
                megaKeys.forEach(mKey => {
                    const megaData = rawMegas[mKey] || {};
                    const sufMatch = mKey.match(/_([A-Z])$/i);
                    const suffix = sufMatch ? sufMatch[1].toUpperCase() : '';
                    const isPrimal = mKey.includes('PRIMAL');
                    const defaultName = isPrimal
                        ? `Primal ${p.name}`
                        : `Mega ${p.name}${megaKeys.length > 1 && suffix ? ' ' + suffix : ''}`;
                    const mName = (megaData.names && megaData.names.English) || defaultName;
                    const formTypes = [
                        megaData.primaryType && megaData.primaryType.names ? megaData.primaryType.names.English.toLowerCase() : null,
                        megaData.secondaryType && megaData.secondaryType.names ? megaData.secondaryType.names.English.toLowerCase() : null
                    ].filter(Boolean);

                    // Form state ID matches across dex grid and Mega Energy Tracker
                    const formId = suffix ? `${p.id}_MEGA_${suffix}` : String(p.id);

                    expandedResult.push({
                        ...p,
                        id: formId,
                        baseId: p.id,
                        megaForm: suffix || (isPrimal ? 'PRIMAL' : 'MEGA'),
                        displayName: mName,
                        types: formTypes.length > 0 ? formTypes : p.types,
                        stats: megaData.stats ? {
                            atk: megaData.stats.attack || p.stats.atk,
                            def: megaData.stats.defense || p.stats.def,
                            sta: megaData.stats.stamina || p.stats.sta
                        } : p.stats,
                        megaData: megaData,
                        isPrimal: isPrimal
                    });
                });
            } else if (['Charizard', 'Mewtwo', 'Raichu'].includes(p.name)) {
                // Safe fallback in case rawPokedexData is not loaded yet
                expandedResult.push({
                    ...p,
                    id: `${p.id}_MEGA_X`,
                    baseId: p.id,
                    megaForm: 'X',
                    displayName: `Mega ${p.name} X`
                });
                expandedResult.push({
                    ...p,
                    id: `${p.id}_MEGA_Y`,
                    baseId: p.id,
                    megaForm: 'Y',
                    displayName: `Mega ${p.name} Y`
                });
            } else {
                expandedResult.push({
                    ...p,
                    displayName: p.name.toLowerCase().includes('kyogre') || p.name.toLowerCase().includes('groudon') ? `Primal ${p.name}` : `Mega ${p.name}`
                });
            }
        });
        result = expandedResult;
    }
    // shadow / purified: only species with an obtainable Shadow form (scraper flag);
    // older data without the flag keeps the whole dex
    if ((dexType === 'shadow' || dexType === 'purified') && result.some(p => p.shadowAvailable !== undefined)) {
        result = result.filter(p => p.shadowAvailable);
    }

    return result;
}

// Generate simple region tabs with caught stats (optimized in-place update)
function generateGenTabs() {
    if (!pokemonDatabase || pokemonDatabase.length === 0 || !genTabsContainer) return;
    const gens = Array.from(new Set(pokemonDatabase.map(p => p.gen))).sort((a, b) => a - b);
    const activeSet = getActiveCaughtSet();
    const fullList = getBaseListForDexType(currentDexType);
    
    // In-place update if buttons already exist to prevent layout recalculations & DOM tearing
    const existingButtons = genTabsContainer.querySelectorAll('.tab-btn');
    if (existingButtons.length > 0) {
        existingButtons.forEach(btn => {
            const g = btn.dataset.gen;
            const countSpan = btn.querySelector('.tab-count');
            if (!countSpan) return;
            if (g === 'all') {
                const allTotal = fullList.length;
                const allCaught = fullList.filter(p => activeSet.has(p.id) || activeSet.has(Number(p.id))).length;
                countSpan.textContent = `${allCaught}/${allTotal}`;
            } else {
                const genNum = parseFloat(g);
                const genList = fullList.filter(p => p.gen === genNum);
                const caught = genList.filter(p => activeSet.has(p.id) || activeSet.has(Number(p.id))).length;
                countSpan.textContent = `${caught}/${genList.length}`;
            }
        });
        return;
    }

    genTabsContainer.innerHTML = '';
    
    // All Regions count
    const allTotal = fullList.length;
    const allCaught = fullList.filter(p => activeSet.has(p.id) || activeSet.has(Number(p.id))).length;
    
    const allBtn = document.createElement('button');
    allBtn.className = `tab-btn ${currentGenFilter === 'all' ? 'active' : ''}`;
    allBtn.dataset.gen = 'all';
    allBtn.innerHTML = `<span class="tab-label">All Regions</span><span class="tab-count">${allCaught}/${allTotal}</span>`;
    genTabsContainer.appendChild(allBtn);
    
    gens.forEach(g => {
        const genNum = parseFloat(g);
        const genList = fullList.filter(p => p.gen === genNum);
        const total = genList.length;
        const caught = genList.filter(p => activeSet.has(p.id) || activeSet.has(Number(p.id))).length;
        
        const btn = document.createElement('button');
        btn.className = `tab-btn ${String(currentGenFilter) === String(g) ? 'active' : ''}`;
        btn.dataset.gen = g;
        const name = regionNames[g] || `Gen ${g}`;
        btn.innerHTML = `<span class="tab-label">${name}</span><span class="tab-count">${caught}/${total}</span>`;
        genTabsContainer.appendChild(btn);
    });
}

function updateRegionStatsBadge() {
    // Keep tab statistics synchronized whenever badge updates
    generateGenTabs();
    
    let total = 0;
    let caught = 0;
    let name = "All Regions";
    const activeSet = getActiveCaughtSet();
    const fullList = getBaseListForDexType(currentDexType);
    
    if (currentGenFilter === 'all') {
        total = fullList.length;
        caught = fullList.filter(p => activeSet.has(p.id) || activeSet.has(Number(p.id))).length;
    } else {
        const genNum = parseFloat(currentGenFilter);
        const genList = fullList.filter(p => p.gen === genNum);
        total = genList.length;
        caught = genList.filter(p => activeSet.has(p.id) || activeSet.has(Number(p.id))).length;
        name = regionNames[genNum] || `Gen ${genNum}`;
    }
    
    const pct = total > 0 ? Math.round((caught / total) * 100) : 0;
    
    if (activeRegionNameEl) activeRegionNameEl.textContent = name;
    if (activeRegionRatioEl) activeRegionRatioEl.textContent = `${caught} / ${total} (${pct}%)`;
}

// ==========================================================================
// STATE MANAGEMENT & LOCAL STORAGE
// ==========================================================================
function loadCaughtState() {
    try {
        const stored = localStorage.getItem('pogo_caught_pokemon');
        if (stored) {
            const parsed = JSON.parse(stored);
            caughtPokemon = new Set(parsed);
        }
    } catch (e) {
        console.error("Failed to load caught state:", e);
        caughtPokemon = new Set();
    }

    // Load category dex caught states
    ['shiny', 'lucky', 'xxl', 'xxs', 'soon', 'gmax', 'mega', 'shadow', 'purified', 'hundo'].forEach(cat => {
        try {
            const key = `pogo_caught_${cat}`;
            const st = localStorage.getItem(key);
            if (st) {
                const parsed = JSON.parse(st);
                caughtCategoryPokemon[cat] = new Set(parsed);
            }
        } catch (e) {
            caughtCategoryPokemon[cat] = new Set();
        }
    });
}

function loadTransferredState() {
    try {
        const stored = localStorage.getItem('pogo_transferred_pokemon');
        if (stored) {
            const parsed = JSON.parse(stored);
            transferredPokemon = new Set(parsed);
        }
    } catch (e) {
        console.error("Failed to load transferred state:", e);
        transferredPokemon = new Set();
    }
}

function saveTransferredState() {
    localStorage.setItem('pogo_transferred_pokemon', JSON.stringify(Array.from(transferredPokemon).map(x => (isNaN(Number(x)) ? x : Number(x)))));
    if (currentUser) {
        saveUserDataToFirestoreDebounced();
    }
}

function getEvolutionAncestors(poke) {
    const ancestors = [];
    if (!poke) return ancestors;
    let curr = poke;
    const visited = new Set([String(curr.id)]);
    while (true) {
        const parentInfo = getEvolutionParentInfo(curr);
        if (parentInfo && parentInfo.parent && parentInfo.parent.id && !visited.has(String(parentInfo.parent.id))) {
            visited.add(String(parentInfo.parent.id));
            ancestors.push(parentInfo.parent);
            curr = parentInfo.parent;
        } else {
            break;
        }
    }
    return ancestors;
}

function cleanTransferredWhenEvolutionCaught(changedIds = null) {
    if (!pokemonDatabase || pokemonDatabase.length === 0 || transferredPokemon.size === 0) return false;
    let changed = false;
    
    if (changedIds && changedIds.length > 0) {
        changedIds.forEach(id => {
            const poke = pokemonDatabase.find(p => String(p.id) === String(id) || Number(p.id) === Number(id));
            if (!poke) return;
            const ancestors = getEvolutionAncestors(poke);
            ancestors.forEach(anc => {
                const ancStr = String(anc.id);
                const ancNum = Number(anc.id);
                if (transferredPokemon.has(ancStr)) {
                    transferredPokemon.delete(ancStr);
                    changed = true;
                }
                if (!isNaN(ancNum) && transferredPokemon.has(ancNum)) {
                    transferredPokemon.delete(ancNum);
                    changed = true;
                }
            });
        });
    } else {
        pokemonDatabase.forEach(poke => {
            const isCaught = caughtPokemon.has(poke.id) || caughtPokemon.has(Number(poke.id)) || caughtPokemon.has(String(poke.id));
            if (isCaught) {
                const ancestors = getEvolutionAncestors(poke);
                ancestors.forEach(anc => {
                    const ancStr = String(anc.id);
                    const ancNum = Number(anc.id);
                    if (transferredPokemon.has(ancStr)) {
                        transferredPokemon.delete(ancStr);
                        changed = true;
                    }
                    if (!isNaN(ancNum) && transferredPokemon.has(ancNum)) {
                        transferredPokemon.delete(ancNum);
                        changed = true;
                    }
                });
            }
        });
    }

    if (changed) {
        saveTransferredState();
    }
    return changed;
}

function migrateCaughtState() {
    if (!pokemonDatabase || pokemonDatabase.length === 0) return;
    
    const migrated = new Set();
    caughtPokemon.forEach(item => {
        const num = Number(item);
        if (!isNaN(num)) {
            migrated.add(num);
        } else if (typeof item === 'string') {
            const found = pokemonDatabase.find(p => 
                (p.idName && p.idName.toLowerCase() === item.toLowerCase()) || 
                (p.name && p.name.toLowerCase() === item.toLowerCase())
            );
            if (found) {
                migrated.add(found.id);
            }
        }
    });
    
    caughtPokemon = migrated;
    localStorage.setItem('pogo_caught_pokemon', JSON.stringify(Array.from(caughtPokemon)));
}

function filterObtainingMethods() {
    if (!pokemonDatabase || pokemonDatabase.length === 0) return;
    
    pokemonDatabase.forEach(poke => {
        const chain = findEvolutionChain(poke);
        const indexInChain = chain.findIndex(p => p.id === poke.id);
        if (indexInChain > 0) {
            // Remove "Eggs" or "Egg Hatch Only" from evolved stages' methods
            poke.obtaining = (poke.obtaining || []).filter(o => 
                o.method && !o.method.toLowerCase().includes("egg")
            );
        }
    });
}

function saveCaughtState() {
    if (friendViewModeActive) return;
    if (currentDexType === 'normal') {
        localStorage.setItem('pogo_caught_pokemon', JSON.stringify(Array.from(caughtPokemon)));
    } else {
        const set = caughtCategoryPokemon[currentDexType];
        if (set) {
            localStorage.setItem(`pogo_caught_${currentDexType}`, JSON.stringify(Array.from(set)));
        }
    }
    updateDashboardStats();
    updateRegionStatsBadge();
    if (currentUser) {
        saveUserDataToFirestoreDebounced();
    }
}

function syncPokemonCaughtStateUI(id, isNowCaught = null) {
    const strId = String(id);
    const numId = Number(id);
    const activeSet = getActiveCaughtSet();
    const isCaught = activeSet.has(strId) || (!isNaN(numId) && activeSet.has(numId));

    // 1. Update the Pokedex Grid Card if it exists
    const pokedexCard = pokedexGrid.querySelector(`.pokemon-card[data-id="${id}"]`);
    if (pokedexCard) {
        if (currentCollectionFilter === 'caught' && !isCaught) {
            pokedexCard.remove();
            if (pokedexGrid.querySelectorAll('.pokemon-card').length === 0) {
                emptyState.classList.remove('hidden');
                pokedexGrid.classList.add('hidden');
            }
        } else if (currentCollectionFilter === 'missing' && isCaught) {
            pokedexCard.remove();
            if (pokedexGrid.querySelectorAll('.pokemon-card').length === 0) {
                emptyState.classList.remove('hidden');
                pokedexGrid.classList.add('hidden');
            }
        } else {
            const pokeObj = pokemonDatabase.find(p => String(p.id) === strId || Number(p.id) === numId);
            const isTransf = (currentDexType === 'normal' && pokeObj) ? isPokemonTransferred(pokeObj) : false;
            const readyToEvolve = (currentDexType === 'normal' && pokeObj) ? isReadyToEvolve(pokeObj) : false;
            const candyNeeded = (currentDexType === 'normal' && pokeObj) ? needsCandies(pokeObj) : false;
            
            let cardClass = 'pokemon-card ';
            if (currentDexType !== 'normal') {
                cardClass += `theme-${currentDexType} `;
            }
            if (isCaught) {
                cardClass += isTransf ? 'caught transferred' : 'caught';
            } else {
                cardClass += 'missing';
                if (isTransf) cardClass += ' transferred-missing';
                else if (readyToEvolve) cardClass += ' ready-to-evolve';
                else if (candyNeeded) cardClass += ' needs-candy-missing';
            }
            if (pokeObj && pokeObj.unreleased) cardClass += ' unreleased';
            pokedexCard.className = cardClass;

            // Update evolve / candy indicator dots
            const cardTopDiv = pokedexCard.querySelector('.card-top > div');
            if (cardTopDiv && pokeObj) {
                cardTopDiv.querySelectorAll('.evolve-indicator-dot, .candy-indicator-dot').forEach(el => el.remove());
                if (!pokeObj.unreleased) {
                    if (readyToEvolve) {
                        const dot = document.createElement('span');
                        dot.className = 'evolve-indicator-dot';
                        dot.style.cssText = 'width: 7px; height: 7px; background-color: #34d399; border-radius: 50%; display: inline-block;';
                        dot.title = 'Ready to Evolve (Almost Unlocked!)';
                        cardTopDiv.appendChild(dot);
                    } else if (candyNeeded) {
                        const dot = document.createElement('span');
                        dot.className = 'candy-indicator-dot';
                        dot.style.cssText = 'width: 7px; height: 7px; background-color: #f5a623; border-radius: 50%; display: inline-block;';
                        dot.title = 'Needs Candies to Evolve!';
                        cardTopDiv.appendChild(dot);
                    }
                }
            }
            
            // Add instant responsive animation classes for UI/UX
            if (isNowCaught !== null && !isNowCaught) {
                const animClass = 'remove-card-fade';
                pokedexCard.classList.add(animClass);
                setTimeout(() => {
                    pokedexCard.classList.remove(animClass);
                }, 420);
            } else if (isNowCaught !== null && isNowCaught) {
                const animClass = 'card-catch-pop';
                pokedexCard.classList.add(animClass);
                setTimeout(() => {
                    pokedexCard.classList.remove(animClass);
                }, 350);
            }
            
            const svgBall = pokedexCard.querySelector('.pokeball-svg');
            if (svgBall) {
                svgBall.innerHTML = `
                    <circle cx="50" cy="50" r="44" fill="${isCaught ? '#ef4444' : 'transparent'}" stroke="${isCaught ? '#ffffff' : 'currentColor'}" stroke-width="8"/>
                    <path d="M6 50 H94" stroke="${isCaught ? '#ffffff' : 'currentColor'}" stroke-width="8"/>
                    <circle cx="50" cy="50" r="18" fill="${isCaught ? '#ffffff' : '#111b2e'}" stroke="${isCaught ? '#ffffff' : 'currentColor'}" stroke-width="8"/>
                    <circle cx="50" cy="50" r="8" fill="${isCaught ? '#ef4444' : '#64748b'}"/>
                `;
            }
            
            const catchBtn = pokedexCard.querySelector('.catch-indicator-btn');
            if (catchBtn) {
                catchBtn.title = isCaught ? 'Remove from Collection' : 'Mark as Caught';
            }
        }
    }

    // 2. Update the Hunt Grid Card if it exists
    if (huntGrid) {
        const huntCard = huntGrid.querySelector(`.pokemon-card[data-id="${id}"]`);
        const pokeObj = pokemonDatabase.find(p => String(p.id) === strId || Number(p.id) === numId);
        const isTransf = pokeObj ? isPokemonTransferred(pokeObj) : false;

        if (isCaught && !isTransf) {
            if (huntCard) {
                huntCard.remove();
                if (huntGrid.querySelectorAll('.pokemon-card').length === 0) {
                    huntGrid.classList.add('hidden');
                    emptyHuntState.classList.remove('hidden');
                }
            }
        } else {
            if (!huntCard) {
                renderMissingSummary();
            } else {
                huntCard.className = `pokemon-card missing ${isTransf ? 'transferred-missing' : ''}`;
            }
        }
    }
}

function toggleCaughtState(id, eventSource = null) {
    if (friendViewModeActive) {
        alert("You are viewing a friend's PokéDex in Read-Only mode.");
        return;
    }
    const strId = String(id);
    const numId = Number(id);
    const activeSet = getActiveCaughtSet();
    const isNowCaught = !(activeSet.has(strId) || (!isNaN(numId) && activeSet.has(numId)));
    
    const affectedTransferredAncestors = [];

    if (activeSet.has(strId) || (!isNaN(numId) && activeSet.has(numId))) {
        activeSet.delete(strId);
        if (!isNaN(numId)) activeSet.delete(numId);
        if (currentDexType === 'normal') {
            transferredPokemon.delete(strId);
            if (!isNaN(numId)) transferredPokemon.delete(numId);
        }
    } else {
        activeSet.add(strId);
        if (currentDexType === 'normal') {
            transferredPokemon.delete(strId);
            if (!isNaN(numId)) transferredPokemon.delete(numId);
            
            // If this Pokemon is an evolution, any transferred ancestors should no longer be transferred
            const poke = pokemonDatabase.find(p => String(p.id) === strId || Number(p.id) === numId);
            if (poke) {
                const ancestors = getEvolutionAncestors(poke);
                ancestors.forEach(anc => {
                    const ancStr = String(anc.id);
                    const ancNum = Number(anc.id);
                    if (transferredPokemon.has(ancStr) || (!isNaN(ancNum) && transferredPokemon.has(ancNum))) {
                        transferredPokemon.delete(ancStr);
                        if (!isNaN(ancNum)) transferredPokemon.delete(ancNum);
                        affectedTransferredAncestors.push(anc.id);
                    }
                });
            }
        }

        if (eventSource) {
            triggerPremiumParticleBurst(eventSource, true);
        }
    }
    saveCaughtState();
    if (currentDexType === 'normal') saveTransferredState();
    syncPokemonCaughtStateUI(id, isNowCaught);

    // Refresh all members of this evolution family on the Pokédex grid in-place
    const targetPoke = pokemonDatabase.find(p => String(p.id) === strId || Number(p.id) === numId);
    if (targetPoke) {
        const familyChain = findEvolutionChain(targetPoke);
        if (familyChain && familyChain.length > 0) {
            familyChain.forEach(member => {
                if (String(member.id) !== strId && Number(member.id) !== numId) {
                    const mCaught = caughtPokemon.has(String(member.id)) || caughtPokemon.has(Number(member.id));
                    syncPokemonCaughtStateUI(member.id, mCaught);
                }
            });
        }
    }

    if (affectedTransferredAncestors.length > 0) {
        affectedTransferredAncestors.forEach(ancId => {
            const ancIsCaught = caughtPokemon.has(String(ancId)) || caughtPokemon.has(Number(ancId));
            syncPokemonCaughtStateUI(ancId, ancIsCaught);
        });
    }

    // Keep modal sync updated if currently open
    if (typeof activeModalPokemonId !== 'undefined' && activeModalPokemonId !== null && 
        (String(activeModalPokemonId) === strId || Number(activeModalPokemonId) === numId) && 
        typeof updateModalCatchBtn === 'function') {
        updateModalCatchBtn(activeModalPokemonId);
    }

    // Only update auxiliary panes if they are currently visible to avoid UI freezing
    const isVisible = (paneId) => {
        const el = document.getElementById(paneId);
        return el && !el.classList.contains('hidden');
    };

    if (isVisible('hunt-grid') && typeof renderMissingSummary === 'function') {
        renderMissingSummary();
    }
    if (isVisible('candies-pane') && typeof renderCandiesPane === 'function') {
        renderCandiesPane();
    }
    if (isVisible('todo-pane') && typeof renderToDoPane === 'function') {
        renderToDoPane();
    }
}

// Particle Burst System (WOW Celebration or Fade effect)
function triggerPremiumParticleBurst(element, isCaught) {
    if (!isCaught) return; // No particles on removal

    const rect = element.getBoundingClientRect();
    const x = rect.left + rect.width / 2 + window.scrollX;
    const y = rect.top + rect.height / 2 + window.scrollY;
    
    const colors = ['#fcd34d', '#f5a623', '#10b981', '#3b82f6', '#ec4899', '#a78bfa', '#ef4444', '#ffffff']; 
    const particleCount = 24; // Festive confetti count
    
    for (let i = 0; i < particleCount; i++) {
        const particle = document.createElement('div');
        particle.className = 'particle-burst';
        
        // Full radial explosion
        const angle = Math.random() * Math.PI * 2;
        const velocity = 35 + Math.random() * 65;
        
        let tx = Math.cos(angle) * velocity;
        let ty = Math.sin(angle) * velocity;
        
        const size = 6 + Math.random() * 8;
        const color = colors[Math.floor(Math.random() * colors.length)];
        
        // Star shapes or glowing circles
        if (Math.random() > 0.6) {
            particle.style.clipPath = 'polygon(50% 0%, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%)';
        } else {
            particle.style.borderRadius = '50%';
        }
        
        particle.style.width = `${size}px`;
        particle.style.height = `${size}px`;
        particle.style.background = color;
        particle.style.boxShadow = `0 0 8px ${color}, 0 0 2px #fff`;
        particle.style.left = `${x}px`;
        particle.style.top = `${y}px`;
        
        particle.style.setProperty('--tx', `${tx}px`);
        particle.style.setProperty('--ty', `${ty}px`);
        
        document.body.appendChild(particle);
        
        setTimeout(() => {
            particle.remove();
        }, 800);
    }
}

function updateDashboardStats() {
    const fullList = getBaseListForDexType(currentDexType);
    const activeSet = getActiveCaughtSet();
    const total = fullList.length;
    const caught = fullList.filter(p => activeSet.has(p.id) || activeSet.has(Number(p.id))).length;
    const pct = total > 0 ? Math.round((caught / total) * 100) : 0;
    
    if (caughtCountEl) caughtCountEl.textContent = caught;
    if (totalCountEl) totalCountEl.textContent = total;
    if (progressBarFill) progressBarFill.style.width = `${pct}%`;
    if (progressPctEl) progressPctEl.textContent = `${pct}% Completed`;
    
    // Update Grid Metrics Summary Bar
    const gridCaught = document.getElementById('grid-stat-caught');
    const gridReady = document.getElementById('grid-stat-ready');
    const gridCandy = document.getElementById('grid-stat-candy');
    const gridTransferred = document.getElementById('grid-stat-transferred');
    const gridUnreleased = document.getElementById('grid-stat-unreleased');
    const gridPct = document.getElementById('grid-stat-pct');

    if (gridCaught) {
        const list = getFilteredAndSortedPokemon();
        const filteredTotal = list.length;
        const filteredCaught = list.filter(p => activeSet.has(p.id) || activeSet.has(Number(p.id))).length;
        const filteredPct = filteredTotal > 0 ? Math.round((filteredCaught / filteredTotal) * 100) : 0;

        gridCaught.textContent = `${filteredCaught} / ${filteredTotal}`;
        if (gridPct) gridPct.textContent = `${filteredPct}% Completed`;
        
        let readyCount = 0;
        let candyCount = 0;
        let transfCount = 0;
        let unrelCount = 0;

        list.forEach(p => {
            if (p.unreleased) unrelCount++;
            if (currentDexType === 'normal') {
                if (isPokemonTransferred(p)) transfCount++;
                else if (isReadyToEvolve(p)) readyCount++;
                else if (needsCandies(p)) candyCount++;
            }
        });

        if (gridReady) gridReady.textContent = readyCount;
        if (gridCandy) gridCandy.textContent = candyCount;
        if (gridTransferred) gridTransferred.textContent = transfCount;
        if (gridUnreleased) gridUnreleased.textContent = unrelCount;
    }

    // Only update auxiliary panes if they are currently visible to avoid blocking the main UI thread
    const isVisible = (id) => {
        const el = document.getElementById(id);
        return el && !el.classList.contains('hidden');
    };

    if (isVisible('todo-pane') && typeof renderToDoPane === 'function') {
        renderToDoPane();
    }
    if (isVisible('candies-pane')) {
        if (typeof currentBuddyWalkSubTab !== 'undefined' && currentBuddyWalkSubTab === 'mega-energy' && typeof renderMegaEnergyPane === 'function') {
            renderMegaEnergyPane();
        } else if (typeof renderCandiesPane === 'function') {
            renderCandiesPane();
        }
    }
    if (isVisible('stats-pane') && typeof renderStatsPane === 'function') {
        renderStatsPane();
    }
    if (isVisible('attackers-pane') && typeof renderAttackersPane === 'function') {
        renderAttackersPane();
    }
    if (typeof updateGlobalActiveFilterIndicator === 'function') {
        updateGlobalActiveFilterIndicator();
    }
}

// ==========================================================================
// EVENT LISTENERS & FILTERING
// ==========================================================================
function switchToPane(paneId) {
    const viewButtons = document.querySelectorAll('.view-switch-container .view-btn');
    viewButtons.forEach(btn => {
        if (btn.dataset.view === paneId) {
            btn.classList.add('active');
            btn.click();
        }
    });
}

function setupEventListeners() {
    const viewButtons = document.querySelectorAll('.view-switch-container .view-btn');
    const viewPanes = document.querySelectorAll('.view-pane');
    
    viewButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            const targetPaneId = btn.dataset.view;
            const activePane = Array.from(viewPanes).find(pane => !pane.classList.contains('hidden'));
            
            // If we click the already active tab, do nothing
            if (activePane && activePane.id === targetPaneId) return;

            viewButtons.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            document.body.dataset.view = targetPaneId;

            viewPanes.forEach(pane => {
                if (pane.id === targetPaneId) {
                    pane.classList.remove('hidden');
                    pane.classList.add('pane-active-fade');
                } else {
                    pane.classList.add('hidden');
                    pane.classList.remove('pane-active-fade');
                }
            });
            
            const searchWrapper = document.querySelector('.search-wrapper');
            const radioFilters = document.querySelector('.radio-filters');
            const bulkActions = document.querySelector('.bulk-actions');
            const sortWrapper = document.querySelector('.sort-wrapper');
            const regionStatsBadge = document.getElementById('region-stats-badge');
            const toggleUnreleasedBtn = document.getElementById('toggle-unreleased-btn');

            const setVisible = (el, visible) => {
                if (!el) return;
                if (visible) el.classList.remove('hidden');
                else el.classList.add('hidden');
            };
            
            if (targetPaneId === 'rotations-pane') {
                setVisible(searchWrapper, false);
                setVisible(radioFilters, false);
                setVisible(bulkActions, false);
                setVisible(sortWrapper, false);
                setVisible(regionStatsBadge, false);
                setVisible(toggleUnreleasedBtn, false);
                setVisible(dexTypesScroll, false);
                setVisible(genTabsScroll, false);
                setVisible(huntTabsScroll, false);
                
                // Show the active rotations category section
                const activeSubnavBtn = document.querySelector('#rotations-subnav .subnav-btn.active') || document.querySelector('#rotations-subnav .subnav-btn');
                if (activeSubnavBtn) {
                    activeSubnavBtn.click();
                } else {
                    renderActiveRotations();
                }
            } else if (targetPaneId === 'candies-pane') {
                setVisible(searchWrapper, false);
                setVisible(radioFilters, false);
                setVisible(bulkActions, false);
                setVisible(sortWrapper, false);
                setVisible(regionStatsBadge, false);
                setVisible(toggleUnreleasedBtn, false);
                setVisible(dexTypesScroll, false);
                setVisible(genTabsScroll, false);
                setVisible(huntTabsScroll, false);
                if (currentBuddyWalkSubTab === 'mega-energy') {
                    renderMegaEnergyPane();
                } else {
                    renderCandiesPane();
                }
            } else if (targetPaneId === 'todo-pane') {
                setVisible(searchWrapper, false);
                setVisible(radioFilters, false);
                setVisible(bulkActions, false);
                setVisible(sortWrapper, false);
                setVisible(regionStatsBadge, false);
                setVisible(toggleUnreleasedBtn, false);
                setVisible(dexTypesScroll, false);
                setVisible(genTabsScroll, false);
                setVisible(huntTabsScroll, false);
                renderToDoPane();
            } else if (targetPaneId === 'stats-pane') {
                setVisible(searchWrapper, false);
                setVisible(radioFilters, false);
                setVisible(bulkActions, false);
                setVisible(sortWrapper, false);
                setVisible(regionStatsBadge, false);
                setVisible(toggleUnreleasedBtn, false);
                setVisible(dexTypesScroll, false);
                setVisible(genTabsScroll, false);
                setVisible(huntTabsScroll, false);
                renderStatsPane();
            } else if (targetPaneId === 'friends-pane') {
                setVisible(searchWrapper, false);
                setVisible(radioFilters, false);
                setVisible(bulkActions, false);
                setVisible(sortWrapper, false);
                setVisible(regionStatsBadge, false);
                setVisible(toggleUnreleasedBtn, false);
                setVisible(dexTypesScroll, false);
                setVisible(genTabsScroll, false);
                setVisible(huntTabsScroll, false);
                renderFriendsPane();
            } else if (targetPaneId === 'attackers-pane') {
                setVisible(searchWrapper, true);
                setVisible(radioFilters, false);
                setVisible(bulkActions, false);
                setVisible(sortWrapper, false);
                setVisible(regionStatsBadge, false);
                setVisible(toggleUnreleasedBtn, false);
                setVisible(dexTypesScroll, false);
                setVisible(genTabsScroll, false);
                setVisible(huntTabsScroll, false);
                renderAttackersPane();
            } else {
                setVisible(searchWrapper, true);
                setVisible(radioFilters, true);
                setVisible(bulkActions, true);
                setVisible(sortWrapper, true);
                setVisible(regionStatsBadge, true);
                setVisible(toggleUnreleasedBtn, true);
                setVisible(dexTypesScroll, true);
                setVisible(genTabsScroll, true);
                setVisible(huntTabsScroll, false);
            }
        });
    });

    // Hunt Method Tabs Action
    if (huntTabsContainer) {
        huntTabsContainer.addEventListener('click', (e) => {
            const targetBtn = e.target.closest('.tab-btn');
            if (!targetBtn) return;
            
            huntTabsContainer.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
            targetBtn.classList.add('active');
            
            currentHuntMethod = targetBtn.dataset.method;
            renderMissingSummary();
        });
    }

    // Candies Sort Action
    const candiesSortSelect = document.getElementById('candies-sort');
    if (candiesSortSelect) {
        candiesSortSelect.addEventListener('change', () => {
            renderCandiesPane();
        });
    }

    // Rotations Subnav Tabs Action
    const rotationsSubnav = document.getElementById('rotations-subnav');
    if (rotationsSubnav) {
        rotationsSubnav.addEventListener('click', (e) => {
            const targetBtn = e.target.closest('.subnav-btn');
            if (!targetBtn) return;
            
            rotationsSubnav.querySelectorAll('.subnav-btn').forEach(btn => btn.classList.remove('active'));
            targetBtn.classList.add('active');
            // On phones the subnav scrolls sideways: keep the open tab in view (also when a jump opened it)
            const navBox = rotationsSubnav.getBoundingClientRect(), btnBox = targetBtn.getBoundingClientRect();
            rotationsSubnav.scrollBy({ left: btnBox.left + btnBox.width / 2 - (navBox.left + navBox.width / 2), behavior: 'smooth' });
            
            const targetSectionId = targetBtn.dataset.target;
            const sections = document.querySelectorAll('#rotations-pane .rotation-section');
            sections.forEach(sec => {
                if (sec.id === targetSectionId) {
                    sec.classList.remove('hidden');
                } else {
                    sec.classList.add('hidden');
                }
            });

            if (targetSectionId === 'rotations-spawns-section') {
                renderWildSpawns();
            } else if (targetSectionId === 'rotations-events-section') {
                renderEventsPane();
            } else if (targetSectionId === 'rotations-promocodes-section') {
                renderPromoCodes();
            } else if (targetSectionId === 'rotations-pvp-section') {
                renderPvpSeason();
            } else {
                renderActiveRotations();
            }
        });
    }



    let searchDebounceTimeout = null;
    searchInput.addEventListener('input', (e) => {
        currentSearchQuery = e.target.value.toLowerCase().trim();
        clearTimeout(searchDebounceTimeout);
        searchDebounceTimeout = setTimeout(() => {
            pokedexLimit = Infinity; // Immediately load all search results
            renderPokedex(true);
            renderMissingSummary();
            renderCandiesPane();
        }, 120);
    });

    sortSelect.addEventListener('change', (e) => {
        currentSortOrder = e.target.value;
        pokedexLimit = Infinity;
        renderPokedex(true);
    });

    if (dexTypeTabsContainer) {
        dexTypeTabsContainer.addEventListener('click', (e) => {
            const targetBtn = e.target.closest('.dex-tab-btn');
            if (!targetBtn) return;
            
            dexTypeTabsContainer.querySelectorAll('.dex-tab-btn').forEach(btn => btn.classList.remove('active'));
            targetBtn.classList.add('active');
            
            currentDexType = targetBtn.dataset.dextype || 'normal';
            pokedexLimit = Infinity;
            renderPokedex(true);
            renderMissingSummary();
            renderCandiesPane();
            renderActiveRotations();
            renderToDoPane();
            updateDashboardStats();
            updateRegionStatsBadge();
        });
    }

    genTabsContainer.addEventListener('click', (e) => {
        const targetBtn = e.target.closest('.tab-btn');
        if (!targetBtn || targetBtn.dataset.gen === undefined) return;
        
        currentGenFilter = targetBtn.dataset.gen;
        genTabsContainer.querySelectorAll('.tab-btn').forEach(btn => {
            btn.classList.toggle('active', String(btn.dataset.gen) === String(currentGenFilter));
        });
        
        pokedexLimit = Infinity; // Load full region immediately
        renderPokedex(true);
        renderMissingSummary();
        updateRegionStatsBadge();
        updateDashboardStats();
    });

    collectionFilterButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            collectionFilterButtons.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            currentCollectionFilter = btn.dataset.filter;
            pokedexLimit = Infinity; // Load full filtered list immediately
            renderPokedex(true);
        });
    });

    const toggleUnreleasedBtn = document.getElementById('toggle-unreleased-btn');
    if (toggleUnreleasedBtn) {
        toggleUnreleasedBtn.classList.toggle('active', !hideUnreleased);
        toggleUnreleasedBtn.title = hideUnreleased ? "Click to show unreleased Pokémon" : "Click to hide unreleased Pokémon";

        toggleUnreleasedBtn.addEventListener('click', () => {
            hideUnreleased = !hideUnreleased;
            toggleUnreleasedBtn.classList.toggle('active', !hideUnreleased);
            toggleUnreleasedBtn.title = hideUnreleased ? "Click to show unreleased Pokémon" : "Click to hide unreleased Pokémon";
            pokedexLimit = Infinity;
            renderPokedex(true);
            updateDashboardStats();
            updateRegionStatsBadge();
            renderMissingSummary();
        });
    }

    // "Import from recording": reads a Pokédex screen recording on the device (dexImport.js)
    let importIndex = null;	// dex number -> base-form entry
    initDexImport(document.getElementById('import-recording-btn'), {
        getPokemon: n => {
            if (!importIndex || importIndex.size === 0) {
                importIndex = new Map();
                pokemonDatabase.forEach(p => { if (!importIndex.has(Number(p.id))) importIndex.set(Number(p.id), p); });
            }
            return importIndex.get(Number(n)) || null;
        },
        currentType: () => currentDexType,
        isCaught: (n, type = 'normal') => {
            const set = type === 'normal' ? caughtPokemon : caughtCategoryPokemon[type];
            return !!set && (set.has(n) || set.has(String(n)));
        },
        canEdit: () => {
            if (friendViewModeActive) { alert("You are viewing a friend's PokéDex in Read-Only mode."); return false; }
            if (!pokemonDatabase.length) { alert('The Pokédex is still loading, try again in a moment.'); return false; }
            importIndex = null;
            return true;
        },
        apply: ({ add, remove, type = 'normal' }) => {
            const set = type === 'normal' ? caughtPokemon : caughtCategoryPokemon[type];
            if (!set) return;
            add.forEach(n => set.add(String(n)));
            remove.forEach(n => { set.delete(n); set.delete(String(n)); });
            if (type === 'normal') {
                cleanTransferredWhenEvolutionCaught(add.map(String));
                localStorage.setItem('pogo_caught_pokemon', JSON.stringify(Array.from(caughtPokemon)));
            } else {
                localStorage.setItem(`pogo_caught_${type}`, JSON.stringify(Array.from(set)));
            }
            updateDashboardStats();
            updateRegionStatsBadge();
            if (currentUser) saveUserDataToFirestoreDebounced();
            renderPokedex(true);
            renderMissingSummary();
            renderCandiesPane();
        },
    });

    catchAllBtn.addEventListener('click', () => {
        if (friendViewModeActive) return;
        const visible = getFilteredAndSortedPokemon();
        if (visible.length === 0) return;
        
        const activeSet = getActiveCaughtSet();
        visible.forEach(p => activeSet.add(p.id));
        if (currentDexType === 'normal') {
            cleanTransferredWhenEvolutionCaught(visible.map(p => p.id));
        }
        saveCaughtState();
        renderPokedex(true);
        renderMissingSummary();
        renderCandiesPane();
    });

    resetAllBtn.addEventListener('click', () => {
        if (friendViewModeActive) return;
        // Reset ignores the collection filter so it always acts on current gen/search subset
        const prevFilter = currentCollectionFilter;
        const savedFilter = currentCollectionFilter;
        currentCollectionFilter = 'all'; // temporarily lift filter
        const visible = getFilteredAndSortedPokemon();
        currentCollectionFilter = savedFilter; // restore

        if (visible.length === 0) return;

        if (!confirm(`Reset caught status for ${visible.length} Pokémon in current view?`)) return;

        const activeSet = getActiveCaughtSet();
        visible.forEach(p => {
            activeSet.delete(p.id);
            activeSet.delete(Number(p.id));
            activeSet.delete(String(p.id));
        });
        saveCaughtState();
        renderPokedex(true);
        renderMissingSummary();
    });

    modalCloseBtn.addEventListener('click', closeModal);
    
    detailModal.addEventListener('click', (e) => {
        if (e.target === detailModal) {
            closeModal();
        }
    });

    modalTabButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            modalTabButtons.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            
            const targetId = btn.dataset.target;
            modalPanes.forEach(pane => {
                if (pane.id === targetId) {
                    pane.classList.add('active');
                } else {
                    pane.classList.remove('active');
                }
            });
        });
    });

    modalCatchToggle.addEventListener('click', () => {
        if (activeModalPokemonId !== null) {
            toggleCaughtState(activeModalPokemonId, modalCatchToggle);
            updateModalCatchBtn(activeModalPokemonId);
        }
    });

    if (modalPokeImgContainer) {
        modalPokeImgContainer.addEventListener('click', () => {
            if (!modalPokeImg) return;
            isModalShinyActive = !isModalShinyActive;
            updateModalPokemonImageDisplay();
        });
    }

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !detailModal.classList.contains('hidden')) {
            closeModal();
        }
    });

    const retryApiBtn = document.getElementById('retry-api-btn');
    if (retryApiBtn) {
        retryApiBtn.addEventListener('click', loadPokedex);
    }

}

function getFilteredAndSortedPokemon() {
    let result = getBaseListForDexType(currentDexType);

    if (currentGenFilter !== 'all') {
        const genNum = parseFloat(currentGenFilter);
        result = result.filter(p => p.gen === genNum);
    }

    if (hideUnreleased) {
        result = result.filter(p => !p.unreleased);
    }

    const activeSet = getActiveCaughtSet();

    if (currentCollectionFilter === 'caught') {
        result = result.filter(p => (activeSet.has(p.id) || activeSet.has(Number(p.id))) && (currentDexType !== 'normal' || !isPokemonTransferred(p)));
    } else if (currentCollectionFilter === 'missing') {
        if (currentDexType === 'normal') {
            result = result.filter(p => isPokemonMissing(p));
        } else {
            result = result.filter(p => !activeSet.has(p.id) && !activeSet.has(Number(p.id)));
        }
    }

    if (currentSearchQuery) {
        const queryClean = currentSearchQuery.toLowerCase().replace(/['’]/g, '');
        result = result.filter(p => {
            const pNameClean = p.name.toLowerCase().replace(/['’]/g, '');
            const matchesName = pNameClean.includes(queryClean);
            const matchesNum = p.num.includes(queryClean);
            const matchesTypes = p.types.some(t => t.includes(queryClean));
            let matchesForms = false;
            if (rawPokedexData) {
                const rawP = rawPokedexData.find(x => x.dexNr === Number(p.id));
                if (rawP && rawP.regionForms) {
                    matchesForms = Object.values(rawP.regionForms).some(rf => {
                        const rfName = getRegionalFormDisplayName(rf) || (rf.names && rf.names.English) || '';
                        return rfName.toLowerCase().replace(/['’]/g, '').includes(queryClean);
                    });
                }
            }
            return matchesName || matchesNum || matchesTypes || matchesForms;
        });
    }

    if (currentSortOrder === 'num-asc') {
        result.sort((a, b) => {
            const numA = parseInt(a.num, 10);
            const numB = parseInt(b.num, 10);
            if (numA !== numB) return numA - numB;
            return a.id.localeCompare(b.id);
        });
    } else if (currentSortOrder === 'num-desc') {
        result.sort((a, b) => {
            const numA = parseInt(a.num, 10);
            const numB = parseInt(b.num, 10);
            if (numA !== numB) return numB - numA;
            return b.id.localeCompare(a.id);
        });
    } else if (currentSortOrder === 'name-asc') {
        result.sort((a, b) => a.name.localeCompare(b.name));
    }

    return result;
}

// Render Pokedex Grid Cards
function renderPokedex(forceClear = false) {
    if (pokedexGrid) pokedexGrid.dataset.dex = currentDexType;	// shadow / purified mark behind the sprites (styles.css)
    const list = getFilteredAndSortedPokemon();

    if (forceClear) {
        pokedexGrid.innerHTML = '';
        currentRenderedIds.clear();
    }

    if (list.length === 0) {
        pokedexGrid.innerHTML = '';
        currentRenderedIds.clear();
        
        const emptyTitle = emptyState.querySelector('h3');
        const emptyDesc = emptyState.querySelector('p');
        if (emptyTitle && emptyDesc) {
            if (['gmax', 'mega'].includes(currentDexType)) {
                const catNames = { gmax: 'Gigantamax', mega: 'Mega / Primal' };
                emptyTitle.textContent = `No ${catNames[currentDexType]} Pokémon available yet`;
                emptyDesc.textContent = `Pokémon GO hasn't released any ${catNames[currentDexType]} form matching your filters. Check back soon for future events!`;
            } else {
                emptyTitle.textContent = 'No Pokémon found';
                emptyDesc.textContent = 'Try adjusting your search query or filter selection.';
            }
        }

        emptyState.classList.remove('hidden');
        pokedexGrid.classList.add('hidden');
        return;
    }

    emptyState.classList.add('hidden');
    pokedexGrid.classList.remove('hidden');

    // Slice list to limit elements rendered initially to avoid layout/painting freezes
    const listToRender = list.slice(0, pokedexLimit);

    listToRender.forEach((poke, index) => {
        // Skip rendering if already in DOM to prevent pixel flickering/cache reloads
        if (currentRenderedIds.has(poke.id)) return;
        currentRenderedIds.add(poke.id);

        const activeSet = getActiveCaughtSet();
        const isCaught = activeSet.has(poke.id) || activeSet.has(Number(poke.id));
        const isTransf = (currentDexType === 'normal') ? isPokemonTransferred(poke) : false;
        const readyToEvolve = (currentDexType === 'normal') ? isReadyToEvolve(poke) : false;
        const candyNeeded = (currentDexType === 'normal') ? needsCandies(poke) : false;
        
        let cardClass = 'pokemon-card ';
        if (currentDexType !== 'normal') {
            cardClass += `theme-${currentDexType} `;
        }
        if (isCaught) {
            cardClass += isTransf ? 'caught transferred' : 'caught';
        } else {
            cardClass += 'missing';
            if (isTransf) cardClass += ' transferred-missing';
            else if (readyToEvolve) cardClass += ' ready-to-evolve';
            else if (candyNeeded) cardClass += ' needs-candy-missing';
        }

        if (poke.releasingSoon) {
            cardClass += ' releasing-soon';
        } else if (poke.unreleased) {
            cardClass += ' unreleased';
        }

        const typeBadges = poke.types.map(t => `<span class="type-badge type-${t}">${t}</span>`).join('');

        let imgSrc = poke.img;
        let subTitleText = '';

        if (currentDexType === 'shiny') {
            const pokeApiId = getRegionalFormPokeApiId(poke.name) || (Number(poke.id) === 999 ? 10263 : poke.id);
            imgSrc = `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/shiny/${pokeApiId}.png`;
        } else if (currentDexType === 'mega') {
            const formLookupName = poke.displayName || (poke.isPrimal ? `Primal ${poke.name}` : (poke.megaForm && poke.megaForm !== 'MEGA' ? `Mega ${poke.name} ${poke.megaForm}` : `Mega ${poke.name}`));
            const megaSpriteUrl = getPokemonImageUrl(formLookupName, poke);
            if (megaSpriteUrl) {
                imgSrc = megaSpriteUrl;
            } else if (poke.megaData && poke.megaData.assets && poke.megaData.assets.image) {
                imgSrc = poke.megaData.assets.image;
            }
        } else if (currentDexType === 'gmax') {
            const gmaxSpriteUrl = getPokemonImageUrl(`Gigantamax ${poke.name}`, poke);
            if (gmaxSpriteUrl) imgSrc = gmaxSpriteUrl;
        } else if (currentSearchQuery && rawPokedexData) {
            const queryClean = currentSearchQuery.toLowerCase().replace(/['’]/g, '');
            const rawP = rawPokedexData.find(x => x.dexNr === Number(poke.id));
            if (rawP && rawP.regionForms) {
                for (const rf of Object.values(rawP.regionForms)) {
                    const rfName = getRegionalFormDisplayName(rf) || (rf.names && rf.names.English) || '';
                    if (rfName.toLowerCase().replace(/['’]/g, '').includes(queryClean) && !poke.name.toLowerCase().replace(/['’]/g, '').includes(queryClean)) {
                        const rfId = getRegionalFormPokeApiId(rfName) || getRegionalFormPokeApiId(rf.formId);
                        if (rfId) {
                            imgSrc = (currentDexType === 'shiny')
                                ? `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/shiny/${rfId}.png`
                                : `${POKE_SPRITE_BASE_URL}/${rfId}.png`;
                            subTitleText = rfName;
                            break;
                        }
                    }
                }
            }
        }

        const card = document.createElement('div');
        card.className = cardClass;
        card.dataset.id = poke.id;
        
        // Stagger entrance animation delay for first 40 elements to keep load light
        if (index < 40) {
            card.style.animationDelay = `${index * 15}ms`;
        } else {
            card.style.animationDelay = '0ms';
        }

        const cardTitle = (currentDexType === 'mega' && poke.displayName) ? poke.displayName : poke.name;

        card.innerHTML = `
            <svg class="card-watermark" viewBox="0 0 100 100">
                <circle cx="50" cy="50" r="46" fill="none" stroke="currentColor" stroke-width="4"/>
                <path d="M4 50 H96" stroke="currentColor" stroke-width="4"/>
                <circle cx="50" cy="50" r="16" fill="none" stroke="currentColor" stroke-width="4"/>
            </svg>
            
            <div class="card-top">
                <div style="display: flex; align-items: center; gap: 4px;">
                    <span class="poke-number">#${poke.num}</span>
                    ${readyToEvolve && !poke.unreleased ? `<span class="evolve-indicator-dot" style="width: 7px; height: 7px; background-color: #34d399; border-radius: 50%; display: inline-block;" title="Ready to Evolve (Almost Unlocked!)"></span>` : ''}
                    ${candyNeeded && !poke.unreleased ? `<span class="candy-indicator-dot" style="width: 7px; height: 7px; background-color: #f5a623; border-radius: 50%; display: inline-block;" title="Needs Candies to Evolve!"></span>` : ''}
                    ${poke.releasingSoon ? `<span class="releasing-soon-badge-tag" style="color: #ff8c66; font-size: 0.75rem; opacity: 0.9; margin-left: 2px;" title="Releasing Soon: ${poke.releaseDate}"><i class="fa-solid fa-hourglass-half"></i></span>` : (poke.unreleased ? `<span class="unreleased-badge-tag" title="Unreleased in Pokémon GO"><i class="fa-solid fa-lock"></i></span>` : '')}
                </div>
                <button class="catch-indicator-btn" aria-label="Toggle catch status" title="${isCaught ? 'Remove from Collection' : 'Mark as Caught'}">
                    <svg viewBox="0 0 100 100" class="pokeball-svg" style="width: 22px; height: 22px;">
                        <circle cx="50" cy="50" r="44" fill="${isCaught ? '#ef4444' : 'transparent'}" stroke="${isCaught ? '#ffffff' : 'currentColor'}" stroke-width="8"/>
                        <path d="M6 50 H94" stroke="${isCaught ? '#ffffff' : 'currentColor'}" stroke-width="8"/>
                        <circle cx="50" cy="50" r="18" fill="${isCaught ? '#ffffff' : '#111b2e'}" stroke="${isCaught ? '#ffffff' : 'currentColor'}" stroke-width="8"/>
                        <circle cx="50" cy="50" r="8" fill="${isCaught ? '#ef4444' : '#64748b'}"/>
                    </svg>
                </button>
            </div>
            
            <div class="card-img-wrapper">
                <img src="${thumb(imgSrc)}" alt="${cardTitle}" loading="lazy" onerror="if(this.src !== '${poke.img}') { this.src='${poke.img}'; }">
            </div>
            
            <h3 class="poke-name">${cardTitle}</h3>
            ${subTitleText}
            
            <div class="types-container">
                ${typeBadges}
            </div>
        `;

        card.addEventListener('click', (e) => {
            const catchBtn = card.querySelector('.catch-indicator-btn');
            if (catchBtn.contains(e.target) || e.target === catchBtn) {
                e.stopPropagation();
                toggleCaughtState(poke.id, catchBtn);
                return;
            }
            openModal(poke.id);
        });

        // Glow Tracking Effect (No 3D Tilt rotation)
        card.addEventListener('mousemove', (e) => {
            const rect = card.getBoundingClientRect();
            const x = e.clientX - rect.left;
            const y = e.clientY - rect.top;
            card.style.setProperty('--x', `${x}px`);
            card.style.setProperty('--y', `${y}px`);
        });

        card.addEventListener('mouseleave', () => {
            // Reset coordinates on leave if needed
        });

        pokedexGrid.appendChild(card);
    });
}

// Helper to classify Pokemon into all applicable obtain methods
function getObtainingCategories(poke) {
    const cats = [];
    const idName = poke.idName || "";
    const obtaining = poke.obtaining || [];
    
    const isLegendary = idName.includes("LEGENDARY") || obtaining.some(o => o.method && o.method.toLowerCase().includes("raid"));
    const isMythic = obtaining.some(o => o.method && (o.method.toLowerCase().includes("research") || o.method.toLowerCase().includes("special") || o.method.toLowerCase().includes("quest")));
    const isBaby = babyPokemonIds.has(poke.id);
    
    // 1. Evolve
    const chain = findEvolutionChain(poke);
    const indexInChain = chain.findIndex(p => p.id === poke.id);
    if (indexInChain > 0) {
        cats.push('evolve');
    }
    
    // 2. Raid
    if (isLegendary || obtaining.some(o => o.method && o.method.toLowerCase().includes("raid"))) {
        cats.push('raid');
    }
    
    // 3. Egg
    if (isBaby || obtaining.some(o => o.method && (o.method.toLowerCase().includes("egg") || o.method.toLowerCase().includes("hatch")))) {
        cats.push('egg');
    }
    
    // 4. Special
    if (isMythic) {
        cats.push('special');
    }
    
    // 5. Wild
    if (obtaining.some(o => o.method && (o.method.toLowerCase().includes("wild") || o.method.toLowerCase().includes("regional")))) {
        cats.push('wild');
    }
    
    // 6. Unavailable
    if (obtaining.some(o => o.method === "Unavailable")) {
        cats.push('unavailable');
    }
    
    return cats;
}

function compileCardObtainingPreview(poke) {
    const parentInfo = getEvolutionParentInfo(poke);
    if (parentInfo) {
        let itemStr = parentInfo.item ? ` + ${formatItemName(parentInfo.item)}` : '';
        return `Evolve from ${parentInfo.name} (${parentInfo.candies} Candies${itemStr})`;
    }
    
    const obtaining = poke.obtaining || [];
    if (obtaining.length > 0) {
        if (obtaining[0].method === "Unavailable") {
            return "Currently Unavailable";
        }
        return `${obtaining[0].method}: ${obtaining[0].desc.split('.')[0]}`;
    }
    
    return "";
}

// Render the Hunt List/Missing Pokémon grid filtered by the active method tab
function renderMissingSummary() {
    if (!huntGrid) return;
    
    huntGrid.innerHTML = '';
    
    // 1. Get all missing Pokémon (including transferred ones)
    const activeDexList = getBaseListForDexType(currentDexType);
    let missingList = activeDexList.filter(p => {
        if (hideUnreleased && p.unreleased) return false;
        return isPokemonMissing(p);
    });
    
    // 2. Filter by search query
    if (currentSearchQuery) {
        missingList = missingList.filter(p => {
            const matchesName = (p.name || "").toLowerCase().includes(currentSearchQuery);
            const matchesNum = (p.num || "").includes(currentSearchQuery);
            const matchesTypes = (p.types || []).some(t => t.includes(currentSearchQuery));
            return matchesName || matchesNum || matchesTypes;
        });
    }
    
    // 3. Filter by selected Hunt Method tab
    if (currentHuntMethod === 'all') {
        missingList = missingList.filter(p => {
            const cats = getObtainingCategories(p);
            const isLive = liveEggs.some(e => String(e.dex) === String(p.id)) || 
                           liveRaids.some(r => r.name.toLowerCase() === p.name.toLowerCase() || r.name.toLowerCase().replace(/^shadow\s+/g, '') === p.name.toLowerCase());
            return isLive || !cats.includes('unavailable');
        });
    } else if (currentHuntMethod === 'egg') {
        missingList = missingList.filter(p => liveEggs.some(e => String(e.dex) === String(p.id)));
    } else if (currentHuntMethod === 'raid') {
        missingList = missingList.filter(p => liveRaids.some(r => r.name.toLowerCase() === p.name.toLowerCase() || r.name.toLowerCase().replace(/^shadow\s+/g, '') === p.name.toLowerCase()));
    } else {
        missingList = missingList.filter(p => getObtainingCategories(p).includes(currentHuntMethod));
    }
    
    // 4. Sort according to selection
    if (currentSortOrder === 'num-asc') {
        missingList.sort((a, b) => a.id - b.id);
    } else if (currentSortOrder === 'num-desc') {
        missingList.sort((a, b) => b.id - a.id);
    } else if (currentSortOrder === 'name-asc') {
        missingList.sort((a, b) => a.name.localeCompare(b.name));
    }
    
    // 5. Handle empty state
    if (missingList.length === 0) {
        huntGrid.classList.add('hidden');
        emptyHuntState.classList.remove('hidden');
        return;
    }
    
    huntGrid.classList.remove('hidden');
    emptyHuntState.classList.add('hidden');
    
    // 6. Render missing cards
    missingList.forEach(poke => {
        const typeBadges = (poke.types || []).map(t => `<span class="type-badge type-${t}">${t}</span>`).join('');
        let previewText = compileCardObtainingPreview(poke);
        if (currentHuntMethod === 'egg') {
            const matchedEgg = liveEggs.find(e => String(e.dex) === String(poke.id));
            if (matchedEgg) {
                let eggLabel = matchedEgg.eggT.replace('km', ' km Egg');
                if (eggLabel.includes('adventure')) eggLabel = eggLabel.replace('adventure', 'Adventure Sync ');
                previewText = `Available in: ${eggLabel}`;
            }
        } else if (currentHuntMethod === 'raid') {
            const matchedRaid = liveRaids.find(r => r.name.toLowerCase() === poke.name.toLowerCase() || r.name.toLowerCase().replace(/^shadow\s+/g, '') === poke.name.toLowerCase());
            if (matchedRaid) {
                previewText = `Available in: ${matchedRaid.tier}`;
            }
        } else if (currentHuntMethod === 'wild') {
            const matchedSpawn = liveSpawns.find(s => Number(s.dexNr) === Number(poke.id) || (s.name && s.name.toLowerCase() === poke.name.toLowerCase()));
            if (matchedSpawn && matchedSpawn.spawnRate >= 0.5) {
                previewText = `Active Spawn: ${matchedSpawn.spawnRate}%`;
            }
        }

        const isTransf = isPokemonTransferred(poke);
        if (isTransf) {
            previewText = `<span style="color: #60a5fa; font-weight: 700; display: inline-flex; align-items: center; gap: 4px; font-size: 0.72rem;"><i class="fa-solid fa-arrows-spin"></i> Transferred (Need for Evolution)</span>`;
        }

        const card = document.createElement('div');
        card.className = `pokemon-card missing ${isTransf ? 'transferred-missing' : ''}`;
        card.dataset.id = poke.id;
        
        card.innerHTML = `
            <svg class="card-watermark" viewBox="0 0 100 100">
                <circle cx="50" cy="50" r="46" fill="none" stroke="currentColor" stroke-width="4"/>
                <path d="M4 50 H96" stroke="currentColor" stroke-width="4"/>
                <circle cx="50" cy="50" r="16" fill="none" stroke="currentColor" stroke-width="4"/>
            </svg>
            
            <div class="card-top">
                <div style="display: flex; align-items: center; gap: 4px;">
                    <span class="poke-number">#${poke.num}</span>
                    ${isTransf ? `
                        <span style="background: rgba(59, 130, 246, 0.2); color: #60a5fa; border: 1px solid rgba(59, 130, 246, 0.4); font-size: 0.6rem; font-weight: 800; padding: 2px 5px; border-radius: 4px; display: inline-flex; align-items: center; gap: 3px;">
                            <i class="fa-solid fa-arrows-spin"></i> TRANSFERRED
                        </span>
                    ` : ''}
                </div>
                <button class="catch-indicator-btn" aria-label="Mark as Caught" title="Mark as Caught">
                    <svg viewBox="0 0 100 100" class="pokeball-svg" style="width: 22px; height: 22px;">
                        <circle cx="50" cy="50" r="44" fill="transparent" stroke="currentColor" stroke-width="8"/>
                        <path d="M6 50 H94" stroke="currentColor" stroke-width="8"/>
                        <circle cx="50" cy="50" r="18" fill="#111b2e" stroke="currentColor" stroke-width="8"/>
                        <circle cx="50" cy="50" r="8" fill="#64748b"/>
                    </svg>
                </button>
            </div>
            
            <div class="card-img-wrapper">
                <img src="${getActivePokemonImageUrl(poke)}" alt="${poke.name}" loading="lazy">
            </div>
            
            <h3 class="poke-name">${poke.name}</h3>
            
            <div class="types-container">
                ${typeBadges}
            </div>
            
            ${previewText ? `
            <div class="card-obtain-preview">
                ${previewText}
            </div>
            ` : ''}
        `;

        card.addEventListener('click', (e) => {
            const catchBtn = card.querySelector('.catch-indicator-btn');
            if (catchBtn.contains(e.target) || e.target === catchBtn) {
                e.stopPropagation();
                toggleCaughtState(poke.id);
                return;
            }
            openModal(poke.id);
        });

        huntGrid.appendChild(card);
    });
}


// Trace evolution tree dynamically to compile exact evolution requirements
function compileObtainingDetails(poke) {
    const lines = [];

    const parentInfo = getEvolutionParentInfo(poke);
    if (parentInfo) {
        const candy = parentInfo.candies;
        let req = `Evolves from ${parentInfo.name} with ${candy} Candies`;
        
        if (parentInfo.item) {
            req += ` + ${formatItemName(parentInfo.item)}`;
        }
        if (parentInfo.quests && parentInfo.quests.length > 0) {
            req += ` after completing Buddy quest: "${formatQuestName(parentInfo.quests[0])}"`;
        }
        
        lines.push(`
            <div style="margin-bottom: 0.15rem;">
                <span class="table-obtain-desc" style="font-weight: 700; color: var(--accent-color);">Evolution:</span>
                <span class="table-obtain-desc">${req}.</span>
            </div>
        `);
    }

    // Add standard obtaining methods
    const obtaining = poke.obtaining || [];
    obtaining.forEach(o => {
        lines.push(`
            <div style="margin-bottom: 0.15rem;">
                <span class="table-obtain-desc" style="font-weight: 700; color: var(--text-primary);">${o.method}:</span>
                <span class="table-obtain-desc">${o.desc}</span>
            </div>
        `);
    });

    return lines.join('');
}



// ==========================================================================
// DETAILS MODAL IMPLEMENTATION
// ==========================================================================
// Infographic button sits on the same line as the type badges (re-added whenever the types are redrawn)
const MODAL_INFOGRAPHIC_BTN = `<button type="button" class="modal-infographic-btn" onclick="event.stopPropagation(); window.openPokemonInfographic()" title="Generate an infographic image of this Pokémon"><i class="fa-solid fa-image"></i> Infographic</button>`;

function regionalFormPoke(basePoke, rf, name, types, img) {
    return {
        ...basePoke, name, types, img,
        stats: {
            atk: rf.stats ? rf.stats.attack : basePoke.stats.atk,
            def: rf.stats ? rf.stats.defense : basePoke.stats.def,
            sta: rf.stats ? rf.stats.stamina : basePoke.stats.sta
        },
        combatPower: rf.combatPower || calculateClientSideCombatPower(rf.stats || basePoke.stats),
        quickMoves: rf.quickMoves || basePoke.quickMoves,
        cinematicMoves: rf.cinematicMoves || basePoke.cinematicMoves
    };
}

function applyModalPokemonForm(basePoke, rf) {
    if (!basePoke) return;

    if (!rf) {
        modalPokeName.textContent = basePoke.name;
        const normalImg = basePoke.img;
        const shinyImg = `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/shiny/${Number(basePoke.id) === 999 ? 10263 : basePoke.id}.png`;

        if (modalPokeImg) {
            modalPokeImg.dataset.normal = normalImg;
            modalPokeImg.dataset.shiny = shinyImg;
            modalPokeImg.dataset.artworkId = String(basePoke.id);
            modalPokeImg.alt = basePoke.name;
        }
        updateModalPokemonImageDisplay(String(basePoke.id));

        const primaryType = basePoke.types[0] || 'normal';
        modalHeaderBg.style.background = `linear-gradient(135deg, var(--type-${primaryType}) 0%, var(--bg-secondary) 100%)`;
        modalPokeTypes.innerHTML = basePoke.types.map(t => `<span class="type-badge type-${t}">${t}</span>`).join('') + MODAL_INFOGRAPHIC_BTN;

        activeModalFormPoke = basePoke;
        loadCpsTab(basePoke);
        loadStatsTab(basePoke);
        loadMovesTab(basePoke);
        loadTypeMatchupsTab(basePoke);
        loadPvpTab(basePoke);
        return;
    }

    const displayName = getRegionalFormDisplayName(rf) || (rf.names && rf.names.English) || basePoke.name;
    const rKey = getRegionalFormKey(rf);
    const rfId = (rKey ? (pokeApiIdMapping[rKey] || regionalFormPokeApiIds[rKey]) : null) || getRegionalFormPokeApiId(displayName) || getRegionalFormPokeApiId(rf.formId);

    const normalImg = rfId ? `${POKE_SPRITE_BASE_URL}/${rfId}.png` : basePoke.img;
    const shinyImg = rfId ? `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/shiny/${rfId}.png` : normalImg;

    modalPokeName.textContent = displayName;
    if (modalPokeImg) {
        modalPokeImg.dataset.normal = normalImg;
        modalPokeImg.dataset.shiny = shinyImg;
        modalPokeImg.dataset.artworkId = String(rfId || basePoke.id);
        modalPokeImg.alt = displayName;
    }
    updateModalPokemonImageDisplay(String(rfId || basePoke.id));

    const formTypes = [
        rf.primaryType ? rf.primaryType.names.English.toLowerCase() : 'normal',
        rf.secondaryType ? rf.secondaryType.names.English.toLowerCase() : null
    ].filter(Boolean);

    const primaryType = formTypes[0] || 'normal';
    modalHeaderBg.style.background = `linear-gradient(135deg, var(--type-${primaryType}) 0%, var(--bg-secondary) 100%)`;
    modalPokeTypes.innerHTML = formTypes.map(t => `<span class="type-badge type-${t}">${t}</span>`).join('') + MODAL_INFOGRAPHIC_BTN;

    const formPoke = regionalFormPoke(basePoke, rf, displayName, formTypes, normalImg);

    activeModalFormPoke = formPoke;
    loadCpsTab(formPoke);
    loadStatsTab(formPoke);
    loadMovesTab(formPoke);
    loadTypeMatchupsTab(formPoke);
    loadPvpTab(formPoke);
}

function openModal(id) {
    const poke = pokemonDatabase.find(p => p.id === id);
    if (!poke) return;

    activeModalPokemonId = id;
    isModalShinyActive = (currentDexType === 'shiny');
    
    modalPokeNum.textContent = `#${poke.num}`;

    // Initialize regional/special form switcher chips in modal header
    const modalFormsContainer = document.getElementById('modal-pokemon-forms');
    if (modalFormsContainer) {
        modalFormsContainer.innerHTML = '';
        modalFormsContainer.style.display = 'none';

        const rawP = rawPokedexData ? rawPokedexData.find(x => x.dexNr === Number(poke.id)) : null;
        if (rawP && rawP.regionForms && Object.keys(rawP.regionForms).length > 0) {
            const formKeys = Object.keys(rawP.regionForms);
            if (formKeys.length > 0) {
                modalFormsContainer.style.display = 'flex';

                const stdChip = document.createElement('button');
                stdChip.className = 'modal-form-chip active';
                stdChip.textContent = 'Standard';
                stdChip.addEventListener('click', () => {
                    modalFormsContainer.querySelectorAll('.modal-form-chip').forEach(c => c.classList.remove('active'));
                    stdChip.classList.add('active');
                    applyModalPokemonForm(poke, null);
                });
                modalFormsContainer.appendChild(stdChip);

                formKeys.forEach(fk => {
                    const rf = rawP.regionForms[fk];
                    if (!rf) return;
                    const rfName = getRegionalFormDisplayName(rf) || (rf.names && rf.names.English) || fk;
                    let label = rfName.replace(poke.name, '').trim();
                    if (!label) label = rfName;

                    const chip = document.createElement('button');
                    chip.className = 'modal-form-chip';
                    chip.textContent = label;
                    chip.addEventListener('click', () => {
                        modalFormsContainer.querySelectorAll('.modal-form-chip').forEach(c => c.classList.remove('active'));
                        chip.classList.add('active');
                        applyModalPokemonForm(poke, rf);
                    });
                    modalFormsContainer.appendChild(chip);
                });
            }
        }
    }

    applyModalPokemonForm(poke, null);

    loadObtainingTab(poke);
    loadEvolutionTab(poke);
    updateModalCatchBtn(id);

    modalTabButtons.forEach(btn => btn.classList.remove('active'));
    const cpsBtn = document.querySelector('.modal-nav .modal-tab-btn[data-target="cps-tab"]');
    if (cpsBtn) cpsBtn.classList.add('active');
    else if (modalTabButtons[0]) modalTabButtons[0].classList.add('active');

    modalPanes.forEach(pane => pane.classList.remove('active'));
    const cpsPane = document.getElementById('cps-tab');
    if (cpsPane) cpsPane.classList.add('active');

    detailModal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
}

function loadCpsTab(poke) {
    const container = document.getElementById('cps-benchmarks-grid');
    if (!container) return;
    container.innerHTML = '';

    const cps = poke.combatPower || calculateClientSideCombatPower(poke.stats);
    if (!cps) {
        container.innerHTML = `<p style="color: var(--text-secondary); grid-column: 1 / -1; text-align: center;">CP benchmark data unavailable.</p>`;
        return;
    }

    const maxCard = {
        title: "Max CP (Level 50)",
        icon: "fa-solid fa-crown",
        color: "#f5a623",
        bg: "linear-gradient(135deg, rgba(245, 166, 35, 0.15) 0%, rgba(18, 30, 54, 0.8) 100%)",
        border: "rgba(245, 166, 35, 0.4)",
        desc: "100% IV (15/15/15) at max Level 50",
        val: `${cps.maxL50 || '---'} CP`
    };

    const gridCards = [
        {
            title: "Research / Special (LV 15)",
            icon: "fa-solid fa-scroll",
            color: "#60a5fa",
            bg: "rgba(96, 165, 250, 0.08)",
            border: "rgba(96, 165, 250, 0.25)",
            desc: "10/10/10 min - 15/15/15 max",
            val: cps.researchL15 ? `${cps.researchL15.min} - ${cps.researchL15.max} CP` : '---'
        },
        {
            title: "Eggs Hatch (LV 20)",
            icon: "fa-solid fa-egg",
            color: "#34d399",
            bg: "rgba(52, 211, 153, 0.08)",
            border: "rgba(52, 211, 153, 0.25)",
            desc: "10/10/10 min - 15/15/15 max",
            val: cps.eggsL20 ? `${cps.eggsL20.min} - ${cps.eggsL20.max} CP` : '---'
        },
        {
            title: "Raids Encounter (LV 20)",
            icon: "fa-solid fa-hand-fist",
            color: "#a78bfa",
            bg: "rgba(167, 139, 250, 0.08)",
            border: "rgba(167, 139, 250, 0.25)",
            desc: "10/10/10 min - 15/15/15 max",
            val: cps.raidsL20 ? `${cps.raidsL20.min} - ${cps.raidsL20.max} CP` : '---'
        },
        {
            title: "Raids Boosted (LV 25)",
            icon: "fa-solid fa-cloud-sun",
            color: "#f87171",
            bg: "rgba(248, 113, 113, 0.08)",
            border: "rgba(248, 113, 113, 0.25)",
            desc: "10/10/10 min - 15/15/15 max",
            val: cps.raidsWbL25 ? `${cps.raidsWbL25.min} - ${cps.raidsWbL25.max} CP` : '---'
        }
    ];

    // Max CP Hero Card (Spans full top row)
    const maxDiv = document.createElement('div');
    maxDiv.className = 'cp-hero-card';
    maxDiv.style.gridColumn = '1 / -1';
    maxDiv.style.background = maxCard.bg;
    maxDiv.style.border = `1px solid ${maxCard.border}`;
    maxDiv.style.borderRadius = '14px';
    maxDiv.style.padding = '1rem 1.25rem';
    maxDiv.style.display = 'flex';
    maxDiv.style.alignItems = 'center';
    maxDiv.style.justifyContent = 'space-between';
    maxDiv.style.gap = '1rem';

    maxDiv.innerHTML = `
        <div style="display: flex; align-items: center; gap: 0.85rem;">
            <div style="width: 44px; height: 44px; background: rgba(245, 166, 35, 0.2); border-radius: 12px; display: flex; align-items: center; justify-content: center; color: ${maxCard.color}; font-size: 1.25rem; flex-shrink: 0;">
                <i class="${maxCard.icon}"></i>
            </div>
            <div>
                <div style="color: ${maxCard.color}; font-weight: 800; font-size: 0.95rem;">${maxCard.title}</div>
                <div style="font-size: 0.78rem; color: #94a3b8; margin-top: 2px;">${maxCard.desc}</div>
            </div>
        </div>
        <div style="font-size: 1.6rem; font-weight: 800; color: #ffffff; letter-spacing: -0.5px; text-shadow: 0 0 12px rgba(245, 166, 35, 0.3);">
            ${maxCard.val}
        </div>
    `;
    container.appendChild(maxDiv);

    // 2x2 Grid for standard benchmarks (Horizontal card layouts)
    gridCards.forEach(card => {
        const div = document.createElement('div');
        div.className = 'cp-sub-card';
        div.style.background = card.bg;
        div.style.border = `1px solid ${card.border}`;
        div.style.borderRadius = '12px';
        div.style.padding = '0.9rem 1.1rem';
        div.style.display = 'flex';
        div.style.alignItems = 'center';
        div.style.justifyContent = 'space-between';
        div.style.gap = '0.75rem';

        div.innerHTML = `
            <div style="display: flex; align-items: center; gap: 0.65rem; min-width: 0;">
                <div style="width: 36px; height: 36px; background: rgba(255, 255, 255, 0.05); border-radius: 10px; display: flex; align-items: center; justify-content: center; color: ${card.color}; font-size: 1rem; flex-shrink: 0;">
                    <i class="${card.icon}"></i>
                </div>
                <div style="min-width: 0;">
                    <div style="color: ${card.color}; font-weight: 700; font-size: 0.85rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${card.title}</div>
                    <div style="font-size: 0.72rem; color: #94a3b8; margin-top: 1px;">${card.desc}</div>
                </div>
            </div>
            <div style="font-size: 1.1rem; font-weight: 800; color: #ffffff; letter-spacing: -0.3px; flex-shrink: 0;">
                ${card.val}
            </div>
        `;
        container.appendChild(div);
    });
}

function closeModal() {
    detailModal.classList.add('hidden');
    document.body.style.overflow = '';
    activeModalPokemonId = null;
}

// "lvl5" -> "Tier 5", "shadow_lvl3" -> "Shadow Tier 3", "Mega Raids" -> "Mega Raid"; other tiers are kept
function getRaidTierLabel(tier) {
    const t = String(tier || 'Raid');
    if (/super mega/i.test(t)) return 'Super Mega Raid';
    if (/mega/i.test(t)) return 'Mega Raid';
    const label = t.replace(/^shadow[_\s]*/i, '').replace(/^lvl/i, 'Tier ');
    return /shadow/i.test(t) ? `Shadow ${label}` : label;
}

function jumpToRotationTarget(targetId) {
    setTimeout(() => {
        const element = document.querySelector(`[data-scroll-target="${targetId}"]`);
        if (element) {
            element.classList.remove('spawn-animation');
            // Lay out every card first: off-screen ones only have an estimated height, so the scroll would miss
            document.body.classList.add('jumping-to-card');
            element.scrollIntoView({ behavior: 'smooth', block: 'center' });
            element.classList.add('jump-highlight');
            setTimeout(() => {
                document.body.classList.remove('jumping-to-card');
                element.classList.remove('jump-highlight');
            }, 2500);
        }
    }, 180);
}

function loadObtainingTab(poke) {
    // Whole-name match: "Mega Mewtwo X" is Mewtwo, not Mew
    const isThisPokemon = name => { const found = findPokemonByName(name); return Boolean(found) && String(found.id) === String(poke.id); };

    const container = document.getElementById('obtaining-methods');
    container.innerHTML = '';

    const isFutureRelease = poke.releaseDate && (new Date(poke.releaseDate) > new Date() || Boolean(poke.releasingSoon));

    if (isFutureRelease) {
        const releaseCard = document.createElement('div');
        releaseCard.className = 'obtain-card';
        releaseCard.style.border = '1px solid rgba(249, 115, 22, 0.5)';
        releaseCard.style.background = 'linear-gradient(135deg, rgba(249, 115, 22, 0.2) 0%, rgba(255, 107, 74, 0.1) 50%, var(--bg-tertiary) 100%)';
        releaseCard.style.boxShadow = '0 4px 18px rgba(249, 115, 22, 0.2)';
        releaseCard.style.gridColumn = '1 / -1';
        releaseCard.innerHTML = `
            <div class="obtain-icon-box" style="color: #ff8c66; background: rgba(249, 115, 22, 0.25); border: 1px solid rgba(249, 115, 22, 0.45); box-shadow: 0 0 12px rgba(249, 115, 22, 0.25);">
                <i class="fa-solid fa-hourglass-half"></i>
            </div>
            <div class="obtain-card-content">
                <h4 style="color: #ff8c66; display: flex; align-items: center; gap: 6px; font-weight: 800; letter-spacing: 0.2px;">
                    Upcoming Debut ⏳
                </h4>
                <p style="color: var(--text-primary); margin-top: 4px; font-size: 0.92rem;">This Pokémon will be released on <strong style="color: #ffedd5; background: rgba(249, 115, 22, 0.25); padding: 2px 8px; border-radius: 6px; border: 1px solid rgba(249, 115, 22, 0.4);">${poke.releaseDate}</strong>!</p>
            </div>
        `;
        container.appendChild(releaseCard);
    }

    if (poke.unreleased && !isFutureRelease) {
        const unreleasedCard = document.createElement('div');
        unreleasedCard.className = 'obtain-card unreleased-notice-card';
        unreleasedCard.style.border = '1px solid rgba(239, 68, 68, 0.4)';
        unreleasedCard.style.background = 'linear-gradient(135deg, rgba(239, 68, 68, 0.12), var(--bg-tertiary))';
        unreleasedCard.style.gridColumn = '1 / -1';
        unreleasedCard.innerHTML = `
            <div class="obtain-icon-box" style="color: #ef4444; background: rgba(239, 68, 68, 0.2);">
                <i class="fa-solid fa-lock"></i>
            </div>
            <div class="obtain-card-content">
                <h4 style="color: #f87171; display: flex; align-items: center; gap: 6px;">
                    Unreleased in Pokémon GO
                </h4>
                <p style="color: #fca5a5;">This Pokémon has not been released in Pokémon GO yet. Stay tuned for upcoming events and debuts!</p>
            </div>
        `;
        container.appendChild(unreleasedCard);
    }

    const getIcon = (method) => {
        const m = method.toLowerCase();
        if (m.includes('wild') || m.includes('spawn')) return 'fa-solid fa-tree';
        if (m.includes('egg') || m.includes('hatch')) return 'fa-solid fa-egg';
        if (m.includes('raid')) return 'fa-solid fa-hand-fist';
        if (m.includes('research') || m.includes('quest') || m.includes('special')) return 'fa-solid fa-scroll';
        if (m.includes('evol')) return 'fa-solid fa-dna';
        return 'fa-solid fa-compass';
    };

    const parentInfo = getEvolutionParentInfo(poke);
    
    if (parentInfo) {
        const candy = parentInfo.candies;
        let req = `Evolves from ${parentInfo.name} with ${candy} Candies`;
        if (parentInfo.item) req += ` + ${formatItemName(parentInfo.item)}`;
        if (parentInfo.quests && parentInfo.quests.length > 0) req += ` after completing Buddy quest: "${formatQuestName(parentInfo.quests[0])}"`;

        const evoCard = document.createElement('div');
        evoCard.className = 'obtain-card';
        evoCard.innerHTML = `
            <div class="obtain-icon-box">
                <i class="fa-solid fa-dna"></i>
            </div>
            <div class="obtain-card-content">
                <h4>Evolution</h4>
                <p>${req}.</p>
            </div>
        `;
        container.appendChild(evoCard);
    }

    // 1. Dynamic Active Rotation Check: Raids
    const activeRaid = liveRaids.find(r => 
        (r.name && r.name.toLowerCase() === poke.name.toLowerCase()) || 
        isThisPokemon(r.name)
    );
    if (activeRaid) {
        const raidCard = document.createElement('div');
        raidCard.className = 'obtain-card active-rotation-link';
        raidCard.style.cursor = 'pointer';
        raidCard.style.border = '1px solid rgba(167, 139, 250, 0.4)';
        raidCard.style.background = 'linear-gradient(135deg, rgba(167, 139, 250, 0.08), var(--bg-tertiary))';
        
        const tierLabel = getRaidTierLabel(activeRaid.tier);
        
        let estBadge = '';
        
        raidCard.innerHTML = `
            <div class="obtain-icon-box" style="color: #a78bfa; background: rgba(167, 139, 250, 0.15);">
                <i class="fa-solid fa-hand-fist"></i>
            </div>
            <div class="obtain-card-content" style="flex-grow: 1;">
                <h4 style="color: #a78bfa; display: flex; align-items: center; gap: 6px;">
                    Active Raid Boss <span style="font-size: 0.65rem; background: #a78bfa; color: #1e1b4b; padding: 2px 6px; border-radius: 4px; font-weight: 800;">ACTIVE</span>
                </h4>
                <p>Currently appearing in <strong>${tierLabel}</strong>${estBadge}! Click to view details, CP values, and counters.</p>
            </div>
            <div style="align-self: center; padding-right: 0.5rem; color: #a78bfa; opacity: 0.8;">
                <i class="fa-solid fa-chevron-right"></i>
            </div>
        `;
        raidCard.addEventListener('click', () => {
            closeModal();
            const rotationsTabBtn = document.querySelector('.view-switch-container .view-btn[data-view="rotations-pane"]');
            if (rotationsTabBtn) rotationsTabBtn.click();
            const raidsSubnavBtn = document.querySelector('.subnav-btn[data-target="rotations-raids-section"]');
            if (raidsSubnavBtn) raidsSubnavBtn.click();
            const targetKey = `raid-${safeLower(activeRaid.name).replace(/\s+/g, '-')}-${(activeRaid.tier || '').toLowerCase().replace(/[^a-z0-9]/g, '')}`;
            jumpToRotationTarget(targetKey);
        });
        container.appendChild(raidCard);
    }

    // 1.5 Dynamic Active Rotation Check: Max Battles
    const activeMaxBattle = liveMaxBattles.find(m => 
        isThisPokemon(m.name) ||
        (m.idName && poke.idName && m.idName.toLowerCase() === poke.idName.toLowerCase())
    );
    if (activeMaxBattle) {
        const maxCard = document.createElement('div');
        maxCard.className = 'obtain-card active-rotation-link';
        maxCard.style.cursor = 'pointer';
        maxCard.style.border = '1px solid rgba(245, 166, 35, 0.4)';
        maxCard.style.background = 'linear-gradient(135deg, rgba(245, 166, 35, 0.08), var(--bg-tertiary))';
        
        maxCard.innerHTML = `
            <div class="obtain-icon-box" style="color: #f5a623; background: rgba(245, 166, 35, 0.15);">
                <i class="fa-solid fa-bolt"></i>
            </div>
            <div class="obtain-card-content" style="flex-grow: 1;">
                <h4 style="color: #f5a623; display: flex; align-items: center; gap: 6px;">
                    Active Max Battle <span style="font-size: 0.65rem; background: #f5a623; color: #451a03; padding: 2px 6px; border-radius: 4px; font-weight: 800;">ACTIVE</span>
                </h4>
                <p>Currently appearing in <strong>${activeMaxBattle.tier || 'Max Battles'}</strong>! Click to view details.</p>
            </div>
            <div style="align-self: center; padding-right: 0.5rem; color: #f5a623; opacity: 0.8;">
                <i class="fa-solid fa-chevron-right"></i>
            </div>
        `;
        maxCard.addEventListener('click', () => {
            closeModal();
            const rotationsTabBtn = document.querySelector('.view-switch-container .view-btn[data-view="rotations-pane"]');
            if (rotationsTabBtn) rotationsTabBtn.click();
            const maxSubnavBtn = document.querySelector('.subnav-btn[data-target="rotations-maxbattles-section"]');
            if (maxSubnavBtn) maxSubnavBtn.click();
            const targetKey = `maxbattle-${safeLower(activeMaxBattle.name).replace(/\s+/g, '-')}-${safeLower(activeMaxBattle.tier || 'max battles').replace(/[^a-z0-9]/g, '')}`;
            jumpToRotationTarget(targetKey);
        });
        container.appendChild(maxCard);
    }

    // 2. Dynamic Active Rotation Check: Eggs
    const activeEgg = liveEggs.find(e => 
        (e.name && e.name.toLowerCase() === poke.name.toLowerCase())
    );
    if (activeEgg) {
        const eggCard = document.createElement('div');
        eggCard.className = 'obtain-card active-rotation-link';
        eggCard.style.cursor = 'pointer';
        eggCard.style.border = '1px solid rgba(52, 211, 153, 0.4)';
        eggCard.style.background = 'linear-gradient(135deg, rgba(52, 211, 153, 0.08), var(--bg-tertiary))';
        
        let eggDist = activeEgg.eggT || 'Egg';
        if (eggDist.endsWith('km')) {
            eggDist = eggDist.replace('km', ' km');
        } else if (eggDist.toLowerCase().includes('adventure')) {
            eggDist = eggDist.replace('adventure', 'Adventure Sync ').replace('km', ' km');
        }
        
        eggCard.innerHTML = `
            <div class="obtain-icon-box" style="color: #34d399; background: rgba(52, 211, 153, 0.15);">
                <i class="fa-solid fa-egg"></i>
            </div>
            <div class="obtain-card-content" style="flex-grow: 1;">
                <h4 style="color: #34d399; display: flex; align-items: center; gap: 6px;">
                    Active Egg Hatch <span style="font-size: 0.65rem; background: #34d399; color: #064e3b; padding: 2px 6px; border-radius: 4px; font-weight: 800;">ACTIVE</span>
                </h4>
                <p>Currently hatching from <strong>${eggDist}</strong> eggs! Click to view egg pool.</p>
            </div>
            <div style="align-self: center; padding-right: 0.5rem; color: #34d399; opacity: 0.8;">
                <i class="fa-solid fa-chevron-right"></i>
            </div>
        `;
        eggCard.addEventListener('click', () => {
            closeModal();
            const rotationsTabBtn = document.querySelector('.view-switch-container .view-btn[data-view="rotations-pane"]');
            if (rotationsTabBtn) rotationsTabBtn.click();
            const eggsSubnavBtn = document.querySelector('.subnav-btn[data-target="rotations-eggs-section"]');
            if (eggsSubnavBtn) eggsSubnavBtn.click();
            const targetKey = `egg-${poke.name.toLowerCase().replace(/\s+/g, '-')}-${(activeEgg.eggT || '').toLowerCase().replace(/[^a-z0-9]/g, '')}`;
            jumpToRotationTarget(targetKey);
        });
        container.appendChild(eggCard);
    }

    // 3. Dynamic Active Rotation Check: Quests
    let activeQuests = [];
    if (liveResearch) {
        liveResearch.forEach(task => {
            if (task.rewards) {
                task.rewards.forEach(reward => {
                    const rewardNameLower = (reward.name || '').toLowerCase();
                    const pokeNameLower = (poke.name || '').toLowerCase();
                    const nameMatches = isThisPokemon(rewardNameLower);
                    const dexMatches = reward.dex && String(reward.dex) === String(poke.id);
                    if (reward.type === 'encounter' && (nameMatches || dexMatches)) {
                        activeQuests.push(task.text);
                    }
                });
            }
        });
    }
    activeQuests.forEach(questText => {
        const questCard = document.createElement('div');
        questCard.className = 'obtain-card active-rotation-link';
        questCard.style.cursor = 'pointer';
        questCard.style.border = '1px solid rgba(96, 165, 250, 0.4)';
        questCard.style.background = 'linear-gradient(135deg, rgba(96, 165, 250, 0.08), var(--bg-tertiary))';
        questCard.innerHTML = `
            <div class="obtain-icon-box" style="color: #60a5fa; background: rgba(96, 165, 250, 0.15);">
                <i class="fa-solid fa-scroll"></i>
            </div>
            <div class="obtain-card-content" style="flex-grow: 1;">
                <h4 style="color: #60a5fa; display: flex; align-items: center; gap: 6px;">
                    Active Field Research <span style="font-size: 0.65rem; background: #60a5fa; color: #1e3a8a; padding: 2px 6px; border-radius: 4px; font-weight: 800;">ACTIVE</span>
                </h4>
                <p>Appearing as a reward encounter for the task: <strong>"${questText}"</strong>. Click to view all active quests.</p>
            </div>
            <div style="align-self: center; padding-right: 0.5rem; color: #60a5fa; opacity: 0.8;">
                <i class="fa-solid fa-chevron-right"></i>
            </div>
        `;
        questCard.addEventListener('click', () => {
            closeModal();
            const rotationsTabBtn = document.querySelector('.view-switch-container .view-btn[data-view="rotations-pane"]');
            if (rotationsTabBtn) rotationsTabBtn.click();
            const questsSubnavBtn = document.querySelector('.subnav-btn[data-target="rotations-quests-section"]');
            if (questsSubnavBtn) questsSubnavBtn.click();
            const targetKey = `quest-${poke.name.toLowerCase().replace(/\s+/g, '-')}-${questText.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
            jumpToRotationTarget(targetKey);
        });
        container.appendChild(questCard);
    });

    // 4. Dynamic Active Rotation Check: Team GO Rocket (Only show if catchable/encounter)
    let activeRockets = [];
    if (liveRocket) {
        Object.entries(liveRocket).forEach(([charName, charData]) => {
            if (Array.isArray(charData)) {
                charData.forEach(slot => {
                    if (slot.is_encounter && slot.pokemons) {
                        slot.pokemons.forEach(p => {
                            if (p.name && p.name.toLowerCase() === poke.name.toLowerCase()) {
                                activeRockets.push({
                                    character: charName,
                                    slot: slot.slot
                                });
                            }
                        });
                    }
                });
            }
        });
    }
    activeRockets.forEach(rocket => {
        const rocketCard = document.createElement('div');
        rocketCard.className = 'obtain-card active-rotation-link';
        rocketCard.style.cursor = 'pointer';
        rocketCard.style.border = '1px solid rgba(248, 113, 113, 0.4)';
        rocketCard.style.background = 'linear-gradient(135deg, rgba(248, 113, 113, 0.08), var(--bg-tertiary))';
        rocketCard.innerHTML = `
            <div class="obtain-icon-box" style="color: #f87171; background: rgba(248, 113, 113, 0.15);">
                <i class="fa-solid fa-user-ninja"></i>
            </div>
            <div class="obtain-card-content" style="flex-grow: 1;">
                <h4 style="color: #f87171; display: flex; align-items: center; gap: 6px;">
                    Active Team GO Rocket <span style="font-size: 0.65rem; background: #f87171; color: #7f1d1d; padding: 2px 6px; border-radius: 4px; font-weight: 800;">ACTIVE</span>
                </h4>
                <p>Appears as a reward encounter after defeating <strong>${rocket.character}</strong> (Slot ${rocket.slot}). Click to view Rocket matchups.</p>
            </div>
            <div style="align-self: center; padding-right: 0.5rem; color: #f87171; opacity: 0.8;">
                <i class="fa-solid fa-chevron-right"></i>
            </div>
        `;
        rocketCard.addEventListener('click', () => {
            closeModal();
            const rotationsTabBtn = document.querySelector('.view-switch-container .view-btn[data-view="rotations-pane"]');
            if (rotationsTabBtn) rotationsTabBtn.click();
            const rocketSubnavBtn = document.querySelector('.subnav-btn[data-target="rotations-rocket-section"]');
            if (rocketSubnavBtn) rocketSubnavBtn.click();
            jumpToRotationTarget(`rocket-${rocket.character.toLowerCase().replace(/\s+/g, '-')}`);
        });
        container.appendChild(rocketCard);
    });

    // 5. Dynamic Active Rotation Check: Party Challenges
    const activeParties = partyRewardsData.filter(p => 
        (p.name && p.name.toLowerCase() === poke.name.toLowerCase()) || 
        (p.dex && p.dex == poke.id)
    );
    activeParties.forEach(party => {
        const partyCard = document.createElement('div');
        partyCard.className = 'obtain-card active-rotation-link';
        partyCard.style.cursor = 'pointer';
        partyCard.style.border = '1px solid rgba(59, 130, 246, 0.4)';
        partyCard.style.background = 'linear-gradient(135deg, rgba(59, 130, 246, 0.08), var(--bg-tertiary))';
        partyCard.innerHTML = `
            <div class="obtain-icon-box" style="color: #60a5fa; background: rgba(59, 130, 246, 0.15);">
                <i class="fa-solid fa-users"></i>
            </div>
            <div class="obtain-card-content" style="flex-grow: 1;">
                <h4 style="color: #60a5fa; display: flex; align-items: center; gap: 6px;">
                    Active Party Play Reward <span style="font-size: 0.65rem; background: #60a5fa; color: #1e3a8a; padding: 2px 6px; border-radius: 4px; font-weight: 800;">ACTIVE</span>
                </h4>
                <p>Appearing as a reward encounter for the party challenge: <strong>"${party.task}"</strong>. Click to view all party rewards.</p>
            </div>
            <div style="align-self: center; padding-right: 0.5rem; color: #60a5fa; opacity: 0.8;">
                <i class="fa-solid fa-chevron-right"></i>
            </div>
        `;
        partyCard.addEventListener('click', () => {
            closeModal();
            const rotationsTabBtn = document.querySelector('.view-switch-container .view-btn[data-view="rotations-pane"]');
            if (rotationsTabBtn) rotationsTabBtn.click();
            const partySubnavBtn = document.querySelector('.subnav-btn[data-target="rotations-party-section"]');
            if (partySubnavBtn) partySubnavBtn.click();
            const targetKey = `party-${poke.name.toLowerCase().replace(/\s+/g, '-')}-${party.task.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
            jumpToRotationTarget(targetKey);
        });
        container.appendChild(partyCard);
    });

    // 5.5 Dynamic Active Rotation Check: GO Battle League reward encounters
    const activePvpTiers = [];
    const pvpSeasonEnd = rawPvpSeason && rawPvpSeason.end ? new Date(`${rawPvpSeason.end}T20:00:00Z`) : null;
    if (rawPvpSeason && Array.isArray(rawPvpSeason.encounters) && (!pvpSeasonEnd || pvpSeasonEnd > new Date())) {
        rawPvpSeason.encounters.forEach(tier => {
            const entries = [
                ...(tier.guaranteed || []).map(e => ({ ...e, guaranteed: true })),
                ...(tier.possible || []).map(e => ({ ...e, guaranteed: false }))
            ].filter(e => (e.dexNr && Number(e.dexNr) === Number(poke.id)) || safeLower(e.baseName || e.name) === safeLower(poke.name));
            if (entries.length > 0) activePvpTiers.push({ rank: tier.rank, entries });
        });
    }
    activePvpTiers.forEach(tier => {
        const rankLabel = isNaN(parseInt(tier.rank, 10)) ? `${tier.rank} rank` : `Rank ${tier.rank}`;
        const forms = tier.entries.map(e => `<strong>${escapePvpHtml(e.name)}</strong>${e.guaranteed ? ' (guaranteed 1st encounter)' : ''}`).join(', ');
        const pvpCard = document.createElement('div');
        pvpCard.className = 'obtain-card active-rotation-link';
        pvpCard.style.cursor = 'pointer';
        pvpCard.style.border = '1px solid rgba(192, 132, 252, 0.4)';
        pvpCard.style.background = 'linear-gradient(135deg, rgba(192, 132, 252, 0.08), var(--bg-tertiary))';
        pvpCard.innerHTML = `
            <div class="obtain-icon-box" style="color: #c084fc; background: rgba(192, 132, 252, 0.15);">
                <i class="fa-solid fa-trophy"></i>
            </div>
            <div class="obtain-card-content" style="flex-grow: 1;">
                <h4 style="color: #c084fc; display: flex; align-items: center; gap: 6px;">
                    GO Battle League Reward <span style="font-size: 0.65rem; background: #c084fc; color: #3b0764; padding: 2px 6px; border-radius: 4px; font-weight: 800;">ACTIVE</span>
                </h4>
                <p>${forms} can be encountered from <strong>${escapePvpHtml(rankLabel)}</strong> onwards in Season ${rawPvpSeason.season}. Click to view all PVP rewards.</p>
            </div>
            <div style="align-self: center; padding-right: 0.5rem; color: #c084fc; opacity: 0.8;">
                <i class="fa-solid fa-chevron-right"></i>
            </div>
        `;
        pvpCard.addEventListener('click', () => {
            closeModal();
            const rotationsTabBtn = document.querySelector('.view-switch-container .view-btn[data-view="rotations-pane"]');
            if (rotationsTabBtn) rotationsTabBtn.click();
            const pvpSubnavBtn = document.querySelector('.subnav-btn[data-target="rotations-pvp-section"]');
            if (pvpSubnavBtn) pvpSubnavBtn.click();
            jumpToRotationTarget(getPvpScrollKey(tier.entries[0], tier.rank));
        });
        container.appendChild(pvpCard);
    });

    // 6. Dynamic Active Rotation Check: Wild Spawns (Only show if spawnRate >= 0.5%)
    liveSpawns.filter(s => Number(s.dexNr) === Number(poke.id) && s.spawnRate >= 0.5).forEach(activeSpawn => {
        const isHighChance = activeSpawn.spawnRate >= 1.0;
        const spawnCard = document.createElement('div');
        spawnCard.className = 'obtain-card active-rotation-link';
        spawnCard.style.cursor = 'pointer';
        spawnCard.style.border = isHighChance ? '1px solid rgba(34, 197, 94, 0.5)' : '1px solid rgba(245, 166, 35, 0.4)';
        spawnCard.style.background = isHighChance 
            ? 'linear-gradient(135deg, rgba(34, 197, 94, 0.1), var(--bg-tertiary))' 
            : 'linear-gradient(135deg, rgba(245, 166, 35, 0.08), var(--bg-tertiary))';
        
        const badgeHtml = `<span style="font-size: 0.65rem; background: ${isHighChance ? '#22c55e' : '#f5a623'}; color: ${isHighChance ? '#052e16' : '#451a03'}; padding: 2px 6px; border-radius: 4px; font-weight: 800;">ACTIVE</span>`;

        const descText = `Currently spawning in the wild with a rate of <strong>${activeSpawn.spawnRate}%</strong>! Click to view all active wild spawns.`;

        spawnCard.innerHTML = `
            <div class="obtain-icon-box" style="color: ${isHighChance ? '#4ade80' : '#f5a623'}; background: ${isHighChance ? 'rgba(34, 197, 94, 0.15)' : 'rgba(245, 166, 35, 0.15)'};">
                <i class="fa-solid fa-location-dot"></i>
            </div>
            <div class="obtain-card-content" style="flex-grow: 1;">
                <h4 style="color: ${isHighChance ? '#4ade80' : '#f5a623'}; display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                    Wild Spawn${activeSpawn.name !== poke.name ? `: ${activeSpawn.name}` : ''} ${badgeHtml}
                </h4>
                <p>${descText}</p>
            </div>
            <div style="align-self: center; padding-right: 0.5rem; color: ${isHighChance ? '#4ade80' : '#f5a623'}; opacity: 0.8;">
                <i class="fa-solid fa-chevron-right"></i>
            </div>
        `;
        spawnCard.addEventListener('click', () => {
            closeModal();
            const rotationsTabBtn = document.querySelector('.view-switch-container .view-btn[data-view="rotations-pane"]');
            if (rotationsTabBtn) rotationsTabBtn.click();
            const spawnsSubnavBtn = document.querySelector('.subnav-btn[data-target="rotations-spawns-section"]');
            if (spawnsSubnavBtn) spawnsSubnavBtn.click();
            jumpToRotationTarget(`spawn-${activeSpawn.key}`);
        });
        container.appendChild(spawnCard);
    });

    poke.obtaining.forEach(opt => {
        // Skip adding static placeholders if we already have the active card to prevent duplication
        if (opt.method.toLowerCase().includes('upcoming debut')) return;
        if (opt.method.toLowerCase().includes('raid') && activeRaid) return;
        if ((opt.method.toLowerCase().includes('wild') || opt.method.toLowerCase().includes('spawn')) && activeSpawn && activeSpawn.spawnRate >= 0.5) return;
        if ((opt.method.toLowerCase().includes('egg') || opt.method.toLowerCase().includes('hatch')) && activeEgg) return;
        if ((opt.method.toLowerCase().includes('research') || opt.method.toLowerCase().includes('quest') || opt.method.toLowerCase().includes('special')) && activeQuests.length > 0) return;
        if (opt.method.toLowerCase().includes('rocket') && activeRockets.length > 0) return;
        if (opt.method.toLowerCase().includes('party') && activeParties.length > 0) return;

        const card = document.createElement('div');
        card.className = 'obtain-card';
        card.innerHTML = `
            <div class="obtain-icon-box">
                <i class="${getIcon(opt.method)}"></i>
            </div>
            <div class="obtain-card-content">
                <h4>${opt.method}</h4>
                <p>${opt.desc}</p>
            </div>
        `;
        container.appendChild(card);
    });
}

function loadEvolutionTab(poke) {
    const container = document.getElementById('evolution-flow');
    container.innerHTML = '';

    const branches = getEvolutionBranches(poke);
    if (!branches || branches.length === 0 || (branches.length === 1 && branches[0].length <= 1)) {
        container.innerHTML = `<p class="no-evo-text" style="color: var(--text-secondary); font-size: 0.9rem;">This Pokémon has no evolution line.</p>`;
        return;
    }

    // Render each evolution branch (e.g. Meowth -> Persian, Meowth (Galarian) -> Perrserker)
    branches.forEach((chain, branchIdx) => {
        if (branchIdx > 0) {
            const divider = document.createElement('div');
            divider.style.width = '100%';
            divider.style.borderTop = '1px dashed var(--border-color)';
            divider.style.margin = '1rem 0';
            container.appendChild(divider);
        }

        const branchRow = document.createElement('div');
        branchRow.className = 'evo-branch-row';
        branchRow.style.display = 'flex';
        branchRow.style.alignItems = 'center';
        branchRow.style.justify = 'center';
        branchRow.style.gap = '1rem';
        branchRow.style.flexWrap = 'wrap';

        chain.forEach((stage, idx) => {
            if (idx > 0) {
                const parentInfo = getEvolutionParentInfo(stage);
                const candyNeeded = (parentInfo && parentInfo.candies) ? parentInfo.candies : 50;

                const arrow = document.createElement('div');
                arrow.className = 'evo-arrow';
                arrow.innerHTML = `
                    <span class="candy-req">${candyNeeded} Candies</span>
                    <i class="fa-solid fa-angles-right"></i>
                `;
                branchRow.appendChild(arrow);
            }

            const step = document.createElement('div');
            step.className = `evo-step ${stage.id === poke.id ? 'active-evo' : ''}`;
            if (stage.id === poke.id) {
                step.style.border = '1px solid var(--accent-color)';
                step.style.background = 'rgba(245, 166, 35, 0.05)';
            }
            
            step.innerHTML = `
                <div class="evo-img-container">
                    <img src="${thumb(stage.img)}" alt="${stage.name}">
                </div>
                <span class="evo-name">${stage.name}</span>
            `;

            step.addEventListener('click', () => {
                openModal(stage.id);
            });

            branchRow.appendChild(step);
        });

        container.appendChild(branchRow);
    });
}

function findEvolutionChain(poke) {
    if (!poke) return [];
    const branches = getEvolutionBranches(poke);
    if (!branches || branches.length === 0) return [poke];
    const matchingBranch = branches.find(branch => 
        branch.some(p => String(p.id) === String(poke.id))
    );
    return matchingBranch || branches[0];
}

const evolutionBranchesCache = new Map();

function getEvolutionBranches(poke) {
    if (!poke || !poke.id) return [[poke]];
    const cacheKey = String(poke.id);
    if (evolutionBranchesCache.has(cacheKey)) {
        return evolutionBranchesCache.get(cacheKey);
    }

    // 1. Find root stage by tracing backwards with cycle detection
    let root = poke;
    const visitedParents = new Set([String(root.id)]);
    while (true) {
        const parentInfo = getEvolutionParentInfo(root);
        if (parentInfo && parentInfo.parent && parentInfo.parent.id && parentInfo.parent.id !== root.id && !visitedParents.has(String(parentInfo.parent.id))) {
            visitedParents.add(String(parentInfo.parent.id));
            root = parentInfo.parent;
        } else {
            break;
        }
    }

    // 2. Recursive function to build paths from a node
    function buildPaths(currentStage, visitedInBranch = new Set()) {
        const stageKey = String(currentStage.id);
        if (visitedInBranch.has(stageKey)) {
            return [[{ ...currentStage }]];
        }
        const newVisited = new Set(visitedInBranch);
        newVisited.add(stageKey);

        let node = { ...currentStage };

        if (!currentStage.rawEvolutions || currentStage.rawEvolutions.length === 0) {
            return [[node]];
        }

        const allPaths = [];
        currentStage.rawEvolutions.forEach(nextEvoInfo => {
            const candidate = pokemonDatabase.find(p => p.idName && (
                p.idName.toLowerCase() === nextEvoInfo.id.toLowerCase() ||
                (nextEvoInfo.formId && p.idName.toLowerCase() === nextEvoInfo.formId.toLowerCase())
            ));
            if (candidate && String(candidate.id) !== String(currentStage.id)) {
                // Determine if candidate requires a specific regional form parent
                const candidateParentInfo = getEvolutionParentInfo(candidate);
                let currentStepNode = { ...node };
                if (candidateParentInfo && candidateParentInfo.name && candidateParentInfo.name !== node.name) {
                    const parentNameLower = candidateParentInfo.name.toLowerCase();
                    const nodeNameLower = (node.name || '').toLowerCase();
                    if (parentNameLower !== nodeNameLower) {
                        currentStepNode.name = candidateParentInfo.name;
                        if (candidateParentInfo.img) currentStepNode.img = candidateParentInfo.img;
                    }
                }

                const subPaths = buildPaths(candidate, newVisited);
                subPaths.forEach(subPath => {
                    allPaths.push([currentStepNode, ...subPath]);
                });
            }
        });

        if (allPaths.length === 0) {
            return [[node]];
        }

        return allPaths;
    }

    const result = buildPaths(root);
    evolutionBranchesCache.set(cacheKey, result);
    return result;
}


function loadStatsTab(poke) {
    const container = document.getElementById('stats-bars');
    container.innerHTML = '';

    const maxValues = { atk: 450, def: 450, sta: 550 };
    const statLabels = {
        atk: { name: 'Attack', color: 'linear-gradient(90deg, #f87171, #ef4444)' },
        def: { name: 'Defense', color: 'linear-gradient(90deg, #60a5fa, #3b82f6)' },
        sta: { name: 'Stamina / HP', color: 'linear-gradient(90deg, #34d399, #10b981)' }
    };

    Object.entries(poke.stats).forEach(([key, val]) => {
        const max = maxValues[key];
        const pct = Math.round((val / max) * 100);
        
        const row = document.createElement('div');
        row.className = 'stat-row';
        row.innerHTML = `
            <div class="stat-row-info">
                <span class="stat-label-text">${statLabels[key].name}</span>
                <span class="stat-val-text">${val}</span>
            </div>
            <div class="stat-bar-outer">
                <div class="stat-bar-inner" style="width: 0%; background: ${statLabels[key].color}"></div>
            </div>
        `;
        
        container.appendChild(row);
        
        setTimeout(() => {
            const barInner = row.querySelector('.stat-bar-inner');
            if (barInner) barInner.style.width = `${pct}%`;
        }, 50);
    });
}

let currentMovesMode = 'pve'; // 'pve' or 'pvp'

function loadMovesTab(poke) {
    const container = document.getElementById('moves-container');
    if (!container) return;
    container.innerHTML = '';

    // Bind mode toggle buttons if present
    const modeBtns = document.querySelectorAll('.move-mode-btn');
    modeBtns.forEach(btn => {
        btn.classList.toggle('active', btn.dataset.mode === currentMovesMode);
        btn.onclick = () => {
            currentMovesMode = btn.dataset.mode;
            modeBtns.forEach(b => b.classList.toggle('active', b.dataset.mode === currentMovesMode));
            renderMovesContent(poke, container);
        };
    });

    renderMovesContent(poke, container);
}

function renderMovesContent(poke, container) {
    if (!container || !poke) return;
    container.innerHTML = '';

    const quickMovesList = poke.quickMoves 
        ? (Array.isArray(poke.quickMoves) ? poke.quickMoves : Object.values(poke.quickMoves))
        : [];
    const cinematicMovesList = poke.cinematicMoves 
        ? (Array.isArray(poke.cinematicMoves) ? poke.cinematicMoves : Object.values(poke.cinematicMoves))
        : [];

    if (quickMovesList.length === 0 && cinematicMovesList.length === 0) {
        container.innerHTML = `<p style="color: var(--text-secondary); text-align: center; padding: 2rem 0;">No combat moves available for this Pokémon.</p>`;
        return;
    }

    const formatMoveCard = (move, isFast) => {
        const moveName = move.names ? (move.names.English || move.id || "Unknown") : (move.id || "Unknown");
        const typeObj = move.type || {};
        const typeName = (typeObj.names ? typeObj.names.English : (typeObj.type ? typeObj.type.replace('POKEMON_TYPE_', '') : 'Normal')).toLowerCase();
        
        let statsHtml = '';

        if (currentMovesMode === 'pvp') {
            const combat = move.combat || {};
            const power = combat.power !== undefined && combat.power !== null ? combat.power : (move.power || 0);
            const energy = combat.energy !== undefined && combat.energy !== null ? combat.energy : (move.energy || 0);
            const turns = combat.turns || (isFast ? 1 : 1);
            const durationSec = turns * 0.5;
            const dpt = durationSec > 0 ? (power / durationSec).toFixed(1) : power;
            const ept = durationSec > 0 ? (energy / durationSec).toFixed(1) : energy;

            statsHtml = `
                <div class="move-stat-badge power" title="Base Damage in PvP">
                    <span>Power:</span> <strong>${power}</strong>
                </div>
                <div class="move-stat-badge energy" title="Energy Generated/Consumed in PvP">
                    <span>Energy:</span> <strong>${energy > 0 ? `+${energy}` : energy}</strong>
                </div>
                <div class="move-stat-badge" title="Attack Duration in PvP (Turns)">
                    <span>Turns:</span> <strong>${turns} (${durationSec}s)</strong>
                </div>
                <div class="move-stat-badge dps" title="Damage Per Second (PvP)">
                    <span>DPS:</span> <strong>${dpt}</strong>
                </div>
            `;
        } else {
            // PvE (Gyms & Raids)
            const power = move.power || 0;
            const energy = move.energy || 0;
            const durationSec = move.durationMs ? (move.durationMs / 1000) : 1;
            const dps = durationSec > 0 ? (power / durationSec).toFixed(1) : power;
            const eps = durationSec > 0 ? (energy / durationSec).toFixed(1) : energy;

            statsHtml = `
                <div class="move-stat-badge power" title="Base Damage in Gyms & Raids">
                    <span>Power:</span> <strong>${power}</strong>
                </div>
                <div class="move-stat-badge energy" title="Energy Cost/Gain in Gyms & Raids">
                    <span>Energy:</span> <strong>${energy > 0 ? `+${energy}` : energy}</strong>
                </div>
                <div class="move-stat-badge" title="Attack Duration">
                    <span>Duration:</span> <strong>${durationSec}s</strong>
                </div>
                <div class="move-stat-badge dps" title="Damage Per Second (PvE)">
                    <span>DPS:</span> <strong>${dps}</strong>
                </div>
            `;
        }

        return `
            <div class="move-card">
                <div class="move-card-header">
                    <span class="move-card-name">${moveName}</span>
                    <span class="type-badge type-${typeName}">${typeName}</span>
                </div>
                <div class="move-stats-row">
                    ${statsHtml}
                </div>
            </div>
        `;
    };

    if (quickMovesList.length > 0) {
        const fastSection = document.createElement('div');
        fastSection.innerHTML = `
            <div class="moves-section-title">
                <i class="fa-solid fa-bolt" style="color: var(--accent-color);"></i> Fast Attacks
            </div>
            <div class="moves-grid">
                ${quickMovesList.map(m => formatMoveCard(m, true)).join('')}
            </div>
        `;
        container.appendChild(fastSection);
    }

    if (cinematicMovesList.length > 0) {
        const chargeSection = document.createElement('div');
        chargeSection.innerHTML = `
            <div class="moves-section-title" style="margin-top: 1rem;">
                <i class="fa-solid fa-burst" style="color: #f87171;"></i> Charged Attacks
            </div>
            <div class="moves-grid">
                ${cinematicMovesList.map(m => formatMoveCard(m, false)).join('')}
            </div>
        `;
        container.appendChild(chargeSection);
    }
}

function loadTypeMatchupsTab(poke) {
    const container = document.getElementById('type-matchups');
    if (!container) return;
    container.innerHTML = '';

    const allTypes = [
        "normal", "fire", "water", "grass", "electric", "ice", "fighting", "poison", 
        "ground", "flying", "psychic", "bug", "rock", "ghost", "dragon", "steel", "dark", "fairy"
    ];

    const multipliers = {};
    allTypes.forEach(t => multipliers[t] = 1.0);

    poke.types.forEach(pokeType => {
        const typeData = typesDatabase.find(t => t.type.toLowerCase() === pokeType.toLowerCase());
        if (typeData) {
            if (typeData.doubleDamageFrom) {
                typeData.doubleDamageFrom.forEach(attType => {
                    const lower = attType.toLowerCase();
                    if (multipliers[lower] !== undefined) multipliers[lower] *= 1.6;
                });
            }
            if (typeData.halfDamageFrom) {
                typeData.halfDamageFrom.forEach(attType => {
                    const lower = attType.toLowerCase();
                    if (multipliers[lower] !== undefined) multipliers[lower] *= 0.625;
                });
            }
            if (typeData.noDamageFrom) {
                typeData.noDamageFrom.forEach(attType => {
                    const lower = attType.toLowerCase();
                    if (multipliers[lower] !== undefined) multipliers[lower] *= 0.39;
                });
            }
        }
    });

    const doubleWeakness = [];
    const weakness = [];
    const resistance = [];
    const doubleResistance = [];

    Object.entries(multipliers).forEach(([type, mult]) => {
        if (mult >= 2.0) {
            doubleWeakness.push({ type, mult });
        } else if (mult > 1.2 && mult < 2.0) {
            weakness.push({ type, mult });
        } else if (mult > 0.4 && mult < 0.8) {
            resistance.push({ type, mult });
        } else if (mult < 0.4) {
            doubleResistance.push({ type, mult });
        }
    });

    const renderGroup = (title, list, badgeClass) => {
        if (list.length === 0) return '';
        const badgesHtml = list.map(item => {
            const displayVal = item.mult >= 2.0 ? '2.56x' : item.mult > 1.2 ? '1.6x' : item.mult > 0.4 ? '0.62x' : '0.39x';
            return `<span class="type-badge type-${item.type}" style="margin: 4px; display: inline-flex; align-items: center; gap: 4px; text-transform: capitalize;">${item.type} <strong style="font-size: 0.75rem; color: rgba(255,255,255,0.9);">${displayVal}</strong></span>`;
        }).join('');
        
        return `
            <div class="matchup-group ${badgeClass}" style="margin-bottom: 1.2rem; background: rgba(255,255,255,0.01); border: 1px solid var(--border-color); border-radius: var(--border-radius-md); padding: 12px;">
                <h4 style="font-size: 0.85rem; color: var(--text-secondary); margin-bottom: 0.6rem; text-transform: uppercase; letter-spacing: 0.5px; display: flex; align-items: center; gap: 6px;">
                    <span class="indicator-dot" style="width: 8px; height: 8px; border-radius: 50%; display: inline-block;"></span>
                    ${title}
                </h4>
                <div style="display: flex; flex-wrap: wrap;">
                    ${badgesHtml}
                </div>
            </div>
        `;
    };

    let html = '';
    html += renderGroup('Double Weakness (2.56x)', doubleWeakness, 'double-weakness');
    html += renderGroup('Weakness (1.6x)', weakness, 'weakness');
    html += renderGroup('Resistance (0.625x)', resistance, 'resistance');
    html += renderGroup('Double Resistance (0.39x)', doubleResistance, 'double-resistance');

    if (!html) {
        html = '<p style="color: var(--text-secondary); font-size: 0.9rem; text-align: center; padding: 2rem 0;">No active weaknesses or resistances. Completely neutral effectiveness.</p>';
    }

    container.innerHTML = html;

    const addIndicatorColor = (selector, color) => {
        container.querySelectorAll(selector).forEach(el => {
            const dot = el.querySelector('.indicator-dot');
            if (dot) dot.style.backgroundColor = color;
        });
    };
    addIndicatorColor('.double-weakness', '#ef4444');
    addIndicatorColor('.weakness', '#fb923c');
    addIndicatorColor('.resistance', '#34d399');
    addIndicatorColor('.double-resistance', '#60a5fa');
}

// ==========================================================================
// RECOMMENDED MEGAS FOR CURRENT WILD SPAWNS
// An active Mega gives bonus candy (and XL chance) for catches sharing a type,
// so score each Mega by the total spawn rate of the wild spawns it boosts.
// ==========================================================================
// Special Megas/Primals boost an extra type beyond their own (Primal Kyogre: Bug + Electric, Primal Groudon: Grass, Mega Rayquaza: Psychic)
const SPECIAL_MEGA_BONUS_TYPES = { kyogre: ['water', 'electric', 'bug'], groudon: ['ground', 'fire', 'grass'], rayquaza: ['dragon', 'flying', 'psychic'] };
function megaBoostTypes(name, types) {
    const own = (types || []).map(t => safeLower(t));
    const n = safeLower(name || '');
    const key = Object.keys(SPECIAL_MEGA_BONUS_TYPES).find(k => n.includes(k) && (n.includes('mega') || n.includes('primal')));
    return key ? [...new Set([...own, ...SPECIAL_MEGA_BONUS_TYPES[key]])] : own;
}

function collectReleasedMegaForms() {
    const forms = [];
    if (!Array.isArray(rawPokedexData)) return forms;
    const seen = new Set();
    const typeName = t => t ? ((t.names && t.names.English) ? t.names.English.toLowerCase() : (t.type ? t.type.replace('POKEMON_TYPE_', '').toLowerCase() : null)) : null;
    rawPokedexData.forEach(rawP => {
        if (!rawP.megaEvolutions || typeof rawP.megaEvolutions !== 'object' || Array.isArray(rawP.megaEvolutions)) return;
        const basePoke = pokemonDatabase.find(p => Number(p.id) === Number(rawP.dexNr));
        if (!basePoke || basePoke.unreleased || basePoke.releasingSoon) return;
        Object.keys(rawP.megaEvolutions).forEach(megaKey => {
            if (seen.has(megaKey)) return;
            seen.add(megaKey);
            const mData = rawP.megaEvolutions[megaKey] || {};
            const isPrimal = megaKey.includes('PRIMAL');
            const sufMatch = megaKey.match(/_MEGA_([A-Z])$/i);
            const suffix = sufMatch ? sufMatch[1].toUpperCase() : '';
            const name = (mData.names && mData.names.English) || (isPrimal ? `Primal ${basePoke.name}` : `Mega ${basePoke.name}${suffix ? ' ' + suffix : ''}`);
            const types = [typeName(mData.primaryType), typeName(mData.secondaryType)].filter(Boolean);
            const lookupKey = isPrimal ? `${safeLower(basePoke.name)}-primal` : `${safeLower(basePoke.name)}-mega${suffix ? '-' + suffix.toLowerCase() : ''}`;
            const apiId = getMegaPokeApiIdFallback(lookupKey) || getMegaPokeApiIdFallback(`${safeLower(basePoke.name)}-mega`);
            const img = apiId ? `${POKE_SPRITE_BASE_URL}/${apiId}.png` : ((mData.assets && mData.assets.image) || `${POKE_SPRITE_BASE_URL}/${basePoke.id}.png`);
            const formStateId = suffix ? `${basePoke.id}_MEGA_${suffix}` : String(basePoke.id);
            const megaSet = caughtCategoryPokemon.mega || new Set();
            const owned = megaSet.has(formStateId) || megaSet.has(Number(basePoke.id)) && !suffix || megaSet.has(String(basePoke.id)) && !suffix;
            // Same keys the Mega tracker writes (incl. its suffix-less / primal variants)
            const trackerSuffix = (megaKey.match(/_([A-Z])$/i) || [])[1] || megaKey.replace(/^.*_MEGA_?/, '');
            const lvl4Keys = [formStateId, String(basePoke.id), trackerSuffix ? `${basePoke.id}_MEGA_${trackerSuffix.toUpperCase()}` : ''];
            const cleanKey = name.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
            const attackInfo = megaAttacksDatabase[formStateId] || megaAttacksDatabase[cleanKey] || megaAttacksDatabase[String(basePoke.id)] || null;
            const l4Available = !isPrimal && !!attackInfo && !attackInfo.isAttackNA && !!attackInfo.hasAttack;
            const myLvl4 = typeof userMegaLevel4 !== 'undefined' && lvl4Keys.some(k => k && userMegaLevel4.has(k)) && (!suffix || !userMegaLevel4.has(String(basePoke.id)) || userMegaLevel4.has(formStateId));
            const ownTypes = types.length ? types : (basePoke.types || []);
            forms.push({ name, types: ownTypes, boostTypes: megaBoostTypes(name, ownTypes), img, basePoke, owned: owned || myLvl4, lvl4: l4Available, myLvl4 });
        });
    });
    return forms;
}

// Event variant: featured Pokémon all weigh the same, so rank by how many each Mega boosts
// Megas ranked for a set of featured Pokémon: most boosted first, then Level 4 available, then owned, then still needed
function scoreEventMegas(featuredPokes) {
    const pokes = [...new Map(featuredPokes.filter(p => p && Array.isArray(p.types)).map(p => [String(p.id), p])).values()];
    if (!pokes.length) return { pokes, scored: [] };
    const scored = collectReleasedMegaForms().map(m => {
        const matched = pokes.filter(p => p.types.some(t => m.boostTypes.includes(safeLower(t))));
        const need = matched.filter(p => isPokemonMissing(p) || familyNeedsCandies(p) || needsCandies(p)).length;
        return { ...m, matched, need };
    }).filter(m => m.matched.length)
      .sort((a, b) => b.matched.length - a.matched.length || Number(b.lvl4) - Number(a.lvl4) || Number(b.owned) - Number(a.owned) || b.need - a.need);
    return { pokes, scored };
}

function renderEventRecommendedMegas(featuredPokes, dayLabel = '') {
    const { pokes, scored } = scoreEventMegas(featuredPokes);
    if (!scored.length) return '';
    const cards = scored.slice(0, 5).map(m => {
        const typeBadges = m.types.map(t => `<span class="type-badge type-${t}" style="font-size:0.6rem; padding:1px 6px;">${t}</span>`).join(' ') + m.boostTypes.filter(t => !m.types.includes(t)).map(t => `<span class="type-badge type-${t}" title="Bonus type" style="font-size:0.6rem; padding:1px 6px; opacity:0.75; border:1px dashed rgba(255,255,255,0.6);">+${t}</span>`).join(' ');
        return `
            <div class="recommended-mega-card" data-boosted="${m.matched.map(p => p.id).join(',')}"
                 style="display:flex; align-items:center; gap:0.5rem; padding:0.5rem 0.6rem; border-radius:10px; cursor:pointer; background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.08);">
                <img src="${thumb(m.img)}" alt="${m.name}" style="width:44px; height:44px; object-fit:contain; flex-shrink:0;" onerror="this.style.opacity=0.3;">
                <div style="min-width:0; flex:1;">
                    <div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap;">
                        <strong style="font-size:0.8rem;">${m.name}</strong>
                        ${m.lvl4 ? `<span style="font-size:0.6rem; font-weight:700; color:#ec4899;"><i class="fa-solid fa-star"></i> LV4</span>` : ''} ${m.owned ? `<span style="font-size:0.6rem; font-weight:700; color:#10b981;"><i class="fa-solid fa-check"></i> OWNED</span>` : ''}
                    </div>
                    <div style="margin:2px 0;">${typeBadges}</div>
                    ${pokes.length > 1 ? `<div style="font-size:0.7rem; color:var(--text-secondary);">Boosts <strong style="color:var(--accent-color);">${m.matched.length}/${pokes.length}</strong> featured</div>` : ''}
                </div>
            </div>`;
    }).join('');
    return `
        <div class="recommended-megas-block" style="margin-top:1rem;">
            <span style="font-size: 0.78rem; font-weight: 800; color: var(--text-primary); text-transform: uppercase; letter-spacing: 0.5px; display: flex; align-items: center; gap: 6px; margin-bottom: 8px;">
                <i class="fa-solid fa-dna" style="color:#ec4899;"></i> Recommended Megas${dayLabel ? ` <span style="color:var(--accent-color);">· ${dayLabel}</span>` : ''}
            </span>
            <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(200px, 1fr)); gap:0.5rem;">${cards}</div>
        </div>`;
}

// Released Megas ranked by how much of the current wild spawn pool they boost
function scoreSpawnMegas() {
    const spawns = liveSpawns.filter(s => s.pokemon && Array.isArray(s.types));
    const totalRate = spawns.reduce((sum, s) => sum + (s.spawnRate || 0), 0);
    if (!spawns.length || totalRate <= 0) return [];

    return collectReleasedMegaForms().map(m => {
        const matched = spawns.filter(s => s.types.some(t => m.boostTypes.includes(safeLower(t))));
        const rate = matched.reduce((sum, s) => sum + (s.spawnRate || 0), 0);
        // Tie-breaker: boosted spawns you still need candy / catches for
        const needRate = matched.filter(s => isPokemonMissing(s.pokemon) || familyNeedsCandies(s.pokemon) || needsCandies(s.pokemon))
            .reduce((sum, s) => sum + (s.spawnRate || 0), 0);
        return { ...m, matched, rate, needRate, share: rate / totalRate * 100 };
    }).filter(m => m.rate > 0)
      .sort((a, b) => b.rate - a.rate || b.needRate - a.needRate || Number(b.owned) - Number(a.owned));
}

function renderRecommendedMegas() {
    const scored = scoreSpawnMegas();
    if (!scored.length) return '';

    const top = scored.slice(0, 5);

    const cards = top.map((m, i) => {
        const typeBadges = m.types.map(t => `<span class="type-badge type-${t}" style="font-size:0.6rem; padding:1px 6px;">${t}</span>`).join(' ') + m.boostTypes.filter(t => !m.types.includes(t)).map(t => `<span class="type-badge type-${t}" title="Bonus type" style="font-size:0.6rem; padding:1px 6px; opacity:0.75; border:1px dashed rgba(255,255,255,0.6);">+${t}</span>`).join(' ');
        const boostedKeys = [...new Set(m.matched.map(s => s.key))].join(',');
        return `
            <div class="recommended-mega-card" data-dex="${m.basePoke.id}" data-boosted="${boostedKeys}"
                 style="display:flex; align-items:center; gap:0.6rem; padding:0.6rem 0.75rem; border-radius:12px; cursor:pointer;
                        background:rgba(255,255,255,0.04);
                        border:1px solid rgba(255,255,255,0.08);">
                <img src="${thumb(m.img)}" alt="${m.name}" style="width:54px; height:54px; object-fit:contain; flex-shrink:0;" onerror="this.style.opacity=0.3;">
                <div style="min-width:0; flex:1;">
                    <div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap;">
                        <strong style="font-size:0.85rem;">${m.name}</strong>
                        ${m.lvl4 ? `<span style="font-size:0.6rem; font-weight:700; color:#ec4899;"><i class="fa-solid fa-star"></i> LV4</span>` : ''} ${m.owned ? `<span style="font-size:0.6rem; font-weight:700; color:#10b981;"><i class="fa-solid fa-check"></i> OWNED</span>` : ''}
                    </div>
                    <div style="margin:3px 0;">${typeBadges}</div>
                    <div style="font-size:0.72rem; color:var(--text-secondary);">
                        Boosts <strong style="color:var(--accent-color);">${m.share.toFixed(1)}%</strong> of spawns
                    </div>
                </div>
            </div>`;
    }).join('');

    return `
        <div class="recommended-megas-block" style="margin-top:1rem;">
            <h3 style="font-size:0.95rem; margin:0 0 0.25rem; display:flex; align-items:center; gap:0.5rem;">
                <i class="fa-solid fa-dna" style="color:#ec4899;"></i> Recommended Megas
            </h3>
            <p style="font-size:0.75rem; color:var(--text-secondary); margin:0 0 0.6rem;">
                An active Mega gives extra Candy (and Candy XL chance) for catches that share a type. Ranked by how much of the current wild spawn pool each Mega boosts.
            </p>
            <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(240px, 1fr)); gap:0.6rem;">${cards}</div>
        </div>`;
}

// Spawns under this rate (%) are hidden until asked for: hundreds of species that add up to ~2% of all spawns
const RARE_SPAWN_RATE = 0.05;
let showRareSpawns = false;

function renderSpawnCard(s) {
    const poke = s.pokemon;
    const dexFormatted = '#' + String(s.dexNr).padStart(3, '0');
    const isTransferred = poke ? isPokemonTransferred(poke) : false;
    const isMissing = poke ? (!isTransferred && isPokemonMissing(poke)) : false;
    const isCandyNeeded = poke ? (familyNeedsCandies(poke) || needsCandies(poke)) : false;
    
    const highlightClass = isTransferred ? 'transferred-rotation-target' : (isMissing ? 'missing-rotation-target' : (isCandyNeeded ? 'candy-rotation-target' : ''));

    let imgUrl = '';
    imgUrl = poke ? getActivePokemonImageUrl(poke) : ((currentDexType === "shiny") ? `${POKE_SPRITE_SHINY_BASE_URL}/${s.dexNr}.png` : `${POKE_SPRITE_BASE_URL}/${s.dexNr}.png`);

    if (s.formImg) imgUrl = (currentDexType === 'shiny') ? s.formImg.replace('/official-artwork/', '/official-artwork/shiny/') : s.formImg;

    const rateVal = (typeof s.spawnRate === 'number') ? s.spawnRate.toFixed(2) : (parseFloat(s.spawnRate) || 0).toFixed(2);
    const rateBadge = `<div><i class="fa-solid fa-location-dot" style="font-size:0.65rem; opacity:0.7;"></i> <span>Spawn Rate: <strong style="color: var(--accent-color);">${rateVal}%</strong></span></div>`;

    return `
        <div class="spawn-card rotation-card-item theme-blue ${highlightClass} spawn-animation" data-dex="${s.dexNr}" data-spawn-key="${s.key}" data-scroll-target="spawn-${s.key}">
            ${s.shiny ? shinySparkleSvg : ''}
            <div class="rotation-badges">
                ${isTransferred ? '<span class="transferred-rotation-badge"><i class="fa-solid fa-arrows-spin"></i> Transferred</span>' : (isMissing ? '<span class="missing-rotation-badge"><i class="fa-solid fa-crosshairs"></i> Missing</span>' : '')}
                ${isCandyNeeded && !isTransferred ? '<span class="candy-rotation-badge"><i class="fa-solid fa-candy-cane"></i> Candy</span>' : ''}
            </div>
            <img class="rotation-card-img" src="${thumb(imgUrl)}" alt="${s.name}" loading="lazy" onerror="if(!this.dataset.retry){this.dataset.retry='1'; this.src='${POKE_SPRITE_BACKUP_URL}/${s.dexNr}.png';}else{this.style.opacity=0.3;}">
            <div class="rotation-card-details-wrapper">
                <span class="rotation-card-name">${s.name}</span>
                <div class="rotation-cp-details">
                    ${rateBadge}
                </div>
            </div>
        </div>
    `;
}

function renderWildSpawns() {
    const grid = document.getElementById('spawns-grid-container');
    if (!grid || isPaneHidden('rotations-pane') || isPaneHidden('rotations-spawns-section')) return;

    if (liveSpawns.length === 0) {
        grid.innerHTML = '<p class="no-rotations" style="color: var(--text-secondary); font-size: 0.9rem; padding: 1rem 0;">Loading wild spawns...</p>';
        return;
    }

    const rareCount = liveSpawns.filter(s => s.spawnRate < RARE_SPAWN_RATE).length;
    grid.innerHTML = renderRecommendedMegas() + `
        <div class="spawns-toolbar">
            <div class="search-wrapper">
                <i class="fa-solid fa-magnifying-glass search-icon"></i>
                <input type="text" id="spawns-search" placeholder="Search spawns by name, number, or type..." aria-label="Search wild spawns">
            </div>
            ${rareCount ? `<button type="button" id="spawns-rare-toggle" class="spawns-rare-toggle"></button>` : ''}
        </div>
        <div class="rotation-grid-layout" id="spawns-list" style="margin-top: 1rem;"></div>
    `;

    const list = grid.querySelector('#spawns-list');
    const search = grid.querySelector('#spawns-search');
    const rareToggle = grid.querySelector('#spawns-rare-toggle');
    const megaCards = grid.querySelectorAll('.recommended-mega-card');
    search.value = currentSpawnSearch;

    // Selecting a Mega highlights the spawns it boosts and dims the rest; click again to clear
    const applyMegaHighlight = () => {
        const selected = grid.querySelector('.recommended-mega-card.selected');
        const boosted = new Set(selected ? selected.dataset.boosted.split(',') : []);
        list.querySelectorAll('.spawn-card').forEach(sc => {
            const hit = boosted.has(sc.dataset.spawnKey);
            sc.style.opacity = !selected || hit ? '' : '0.3';
            sc.style.boxShadow = hit ? '0 0 0 2px #ec4899' : '';
        });
    };

    const renderList = () => {
        const q = safeLower(currentSpawnSearch).trim();
        // A search looks through every spawn, rare ones included
        const shown = liveSpawns.filter(s => q
            ? safeLower(s.name).includes(q) || String(s.dexNr).padStart(3, '0').includes(q.replace('#', '')) || (s.types || []).some(t => safeLower(t).includes(q))
            : showRareSpawns || s.spawnRate >= RARE_SPAWN_RATE);
        list.innerHTML = shown.map(renderSpawnCard).join('') ||
            '<p class="no-rotations" style="color: var(--text-secondary); font-size: 0.9rem; padding: 1.5rem 0;">No wild spawns found.</p>';
        if (rareToggle) {
            rareToggle.style.display = q ? 'none' : '';
            rareToggle.classList.toggle('active', showRareSpawns);
            rareToggle.textContent = `${showRareSpawns ? 'Hide' : 'Show'} ${rareCount} rare (under ${RARE_SPAWN_RATE}%)`;
        }
        applyMegaHighlight();
    };

    let searchTimer = null;
    search.addEventListener('input', () => {
        currentSpawnSearch = search.value;
        clearTimeout(searchTimer);
        searchTimer = setTimeout(renderList, 150);
    });
    if (rareToggle) rareToggle.addEventListener('click', () => { showRareSpawns = !showRareSpawns; renderList(); });

    megaCards.forEach(card => {
        card.addEventListener('click', () => {
            const wasSelected = card.classList.contains('selected');
            megaCards.forEach(c => { c.classList.remove('selected'); c.style.outline = ''; });
            if (!wasSelected) { card.classList.add('selected'); card.style.outline = '2px solid #ec4899'; }
            applyMegaHighlight();
        });
    });

    list.addEventListener('click', e => {
        const card = e.target.closest('.spawn-card');
        const targetPoke = card && pokemonDatabase.find(p => Number(p.id) === Number(card.dataset.dex));
        if (targetPoke) openModal(targetPoke.id);
    });

    renderList();
}

function updateModalCatchBtn(id) {
    const activeSet = getActiveCaughtSet();
    const isCaught = activeSet.has(id) || activeSet.has(String(id)) || activeSet.has(Number(id));
    if (friendViewModeActive) {
        modalCatchToggle.className = isCaught ? 'catch-action-btn is-caught' : 'catch-action-btn uncaught';
        modalCatchToggle.style.opacity = '0.75';
        modalCatchToggle.style.cursor = 'default';
        modalCatchToggle.innerHTML = isCaught
            ? `<i class="fa-solid fa-circle-check" style="color: #34d399;"></i> <span>Friend Caught</span>`
            : `<i class="fa-solid fa-circle-xmark" style="color: #94a3b8;"></i> <span>Friend Missing</span>`;
        return;
    }
    modalCatchToggle.style.opacity = '';
    modalCatchToggle.style.cursor = '';
    if (isCaught) {
        modalCatchToggle.className = 'catch-action-btn is-caught';
        modalCatchToggle.innerHTML = `
            <i class="fa-solid fa-circle-xmark"></i>
            <span>Remove from Collection</span>
        `;
    } else {
        modalCatchToggle.className = 'catch-action-btn uncaught';
        modalCatchToggle.innerHTML = `
            <i class="fa-solid fa-circle-check"></i>
            <span>Mark as Caught</span>
        `;
    }
}

function renderActiveRotations() {
    if (isPaneHidden('rotations-pane')) return;
    // Only the open section is rendered; the subnav renders a section when it is opened
    const openSection = (document.querySelector('#rotations-subnav .subnav-btn.active') || { dataset: {} }).dataset.target;
    const isOpen = name => openSection === `rotations-${name}-section`;

    setupRaidsTabListener();
    setupPbFilterListeners();
    const raidsContainer = document.getElementById('raids-tiers-container');
    const maxBattlesContainer = document.getElementById('maxbattles-container');
    const eggsContainer = document.getElementById('eggs-types-container');
    const researchGrid = document.getElementById('active-research-grid');

    if (!raidsContainer || !eggsContainer || !researchGrid) return;

    // Clear contents (also of the sections that were open before, so they don't pile up in the page)
    raidsContainer.innerHTML = '';
    eggsContainer.innerHTML = '';
    researchGrid.innerHTML = '';
    if (maxBattlesContainer) maxBattlesContainer.innerHTML = '';

    // 1. Group and Render Raids by Tier
    if (!isOpen('raids')) {
        // not visible
    } else if (liveRaids.length === 0) {
        raidsContainer.innerHTML = '<p class="no-rotations" style="color: var(--text-secondary); font-size: 0.9rem; padding: 1rem 0;">No active raids found.</p>';
    } else {
        const raidsByTier = {};
        liveRaids.forEach(r => {
            const tier = r.tier || "1-Star Raids";
            if (!raidsByTier[tier]) raidsByTier[tier] = [];
            raidsByTier[tier].push(r);
        });

        const sortedTiers = [
            "Super Mega Raids",
            "5-Star Raids", 
            "Mega Raids", 
            "Shadow 5-Star Raids", 
            "3-Star Raids", 
            "Shadow 3-Star Raids", 
            "1-Star Raids",
            "Shadow 1-Star Raids"
        ];
        const keys = Object.keys(raidsByTier).sort((a, b) => {
            const idxA = sortedTiers.indexOf(a);
            const idxB = sortedTiers.indexOf(b);
            return (idxA !== -1 ? idxA : 99) - (idxB !== -1 ? idxB : 99);
        });

        keys.forEach(tier => {
            const sub = document.createElement('div');
            let subClass = 'one-star';
            let cardTheme = 'theme-green';
            let icon = 'fa-circle-chevron-up';

            if (tier.includes("Super Mega")) {
                subClass = 'super-mega';
                cardTheme = 'theme-super-mega';
                icon = 'fa-bolt-lightning';
            } else if (tier.includes("Mega")) {
                subClass = 'mega';
                cardTheme = 'theme-mega';
                icon = 'fa-bolt';
            } else if (tier.includes("Shadow")) {
                subClass = 'shadow';
                cardTheme = 'theme-shadow';
                icon = 'fa-ghost';
            } else if (tier.includes("5")) {
                subClass = 'five-star';
                cardTheme = 'theme-purple';
                icon = 'fa-certificate';
            } else if (tier.includes("3")) {
                subClass = 'three-star';
                cardTheme = 'theme-blue';
                icon = 'fa-star';
            }

            sub.className = `rotation-subchapter ${subClass}`;
            sub.innerHTML = `
                <h4 class="rotation-subchapter-title">
                    <i class="fa-solid ${icon}"></i> ${tier}
                </h4>
                <div class="rotation-grid-layout"></div>
            `;
            raidsContainer.appendChild(sub);

            const grid = sub.querySelector(`.rotation-grid-layout`);
            raidsByTier[tier].forEach(raid => {
                const card = document.createElement('div');
                const raidName = safeLower(raid.name);
                const raidIdName = safeLower(raid.idName);
                const matchedPoke = pokemonDatabase.find(p => p.idName && raidIdName && safeLower(p.idName) === raidIdName) || pokemonDatabase.find(p => p.name && raidName && safeLower(p.name) === raidName);
                // For Megas/forms, also try to find the base form for click/highlight purposes
                const baseFormPoke = matchedPoke || (() => {
                    const nameLower = raidName;
                    // Strip common form prefixes/suffixes to find base species
                    let baseName = nameLower
                        .replace(/^mega /, '')
                        .replace(/^primal /, '')
                        .replace(/^shadow /, '')
                        .replace(/\s*\(.*\)$/, '')        // remove trailing (Altered Form) etc
                        .replace(/\s+(altered|origin|therian|incarnate|sky|land|standard|zen|ordinary|resolute|blade|shield|rapid-strike|single-strike)\s+form$/i, '')
                        .replace(/^(alolan|galarian|hisuian|paldean)\s+/, '');
                    return pokemonDatabase.find(p => p.name && safeLower(p.name) === baseName) || null;
                })();
                const costumeInfo = getRaidCostumeInfo(raid.name);
                const targetPoke = matchedPoke || baseFormPoke || (costumeInfo ? costumeInfo.poke : null);
                const isTransferred = targetPoke && isPokemonTransferred(targetPoke);
                const isMissingSpecies = targetPoke && !isTransferred && isPokemonMissing(targetPoke);
                const isMissingForm = isMegaOrGmaxFormMissing(raid.name, targetPoke);
                const isMissing = isMissingSpecies;
                const isCandyNeeded = matchedPoke && (familyNeedsCandies(matchedPoke) || needsCandies(matchedPoke));
                const highlightClass = isTransferred ? 'transferred-rotation-target' : (isMissing ? 'missing-rotation-target' : (isMissingForm ? 'missing-form-rotation-target' : (isCandyNeeded ? 'candy-rotation-target' : '')));
                card.className = `rotation-card-item ${cardTheme} ${highlightClass} spawn-animation`;
                card.setAttribute('data-scroll-target', `raid-${raidName.replace(/\s+/g, '-')}-${safeLower(tier).replace(/[^a-z0-9]/g, '')}`);
                
                // Try to get official artwork; only fall back to PoGo-style leekduck icon as last resort
                const costumeImg = getRaidCostumeImage(costumeInfo);
                let imgUrl = costumeImg || getPokemonImageUrl(raid.name, matchedPoke);
                if (!imgUrl) {
                    // If we have a base form, use its official artwork
                    imgUrl = baseFormPoke ? baseFormPoke.img : (raid.image || '');
                }

                let cpMeta = '';
                if (raid.cp) {
                    const getCpVal = (obj) => {
                        if (obj == null) return null;
                        if (typeof obj === 'number' || typeof obj === 'string') return Number(obj) || null;
                        if (typeof obj === 'object') return obj.max || obj.min || obj.cp || null;
                        return null;
                    };
                    let normalText = '';
                    let boostedText = '';
                    const normVal = getCpVal(raid.cp.normal) || (typeof raid.cp === 'number' ? raid.cp : null);
                    const boostVal = getCpVal(raid.cp.boosted);
                    if (normVal) {
                        normalText = `<div><i class="fa-solid fa-gamepad" style="font-size:0.65rem; opacity:0.7;"></i> <span>Normal: <strong>${normVal}</strong> CP</span></div>`;
                    }
                    if (boostVal) {
                        boostedText = `<div><i class="fa-solid fa-cloud-sun-rain" style="font-size:0.65rem; opacity:0.7;"></i> <span>Boosted: <strong>${boostVal}</strong> CP</span></div>`;
                    }
                    if (normalText || boostedText) {
                        cpMeta = `<div class="rotation-cp-details">${normalText}${boostedText}</div>`;
                    }
                }

                let pokebattlerBtn = '';
                const rawEstNum = (raid.estimator != null) ? Number(raid.estimator) : ((raid.estimatedPlayers != null) ? Number(raid.estimatedPlayers) : null);
                const dynEstNum = calculateDynamicEstimator(rawEstNum, raid.name, pbEstimatorFilters, raid.estimators);
                const diffSectionHtml = buildDifficultyHtml(dynEstNum);

                if (raid.pokebattlerUrl || diffSectionHtml) {
                    pokebattlerBtn = `
                        <div style="margin-top: 0.4rem; display: flex; flex-direction: column; gap: 4px;">
                            ${raid.pokebattlerUrl ? `
                                <div class="rotation-card-actions" style="display: flex; align-items: center;">
                                    <a href="${raid.pokebattlerUrl}" target="_blank" rel="noopener noreferrer" style="font-size: 0.7rem; font-weight: 700; color: #f5a623; background: rgba(245, 166, 35, 0.12); border: 1px solid rgba(245, 166, 35, 0.3); padding: 3px 8px; border-radius: 5px; text-decoration: none; display: inline-flex; align-items: center; gap: 4px; transition: all 0.2s ease;" onclick="event.stopPropagation();" onmouseover="this.style.background='rgba(245, 166, 35, 0.25)'" onmouseout="this.style.background='rgba(245, 166, 35, 0.12)'">
                                        <i class="fa-solid fa-crosshairs"></i> Counters <i class="fa-solid fa-arrow-up-right-from-square" style="font-size: 0.6rem; opacity: 0.8;"></i>
                                    </a>
                                    ${infographicBtnHtml(raid.pokebattlerUrl)}
                                </div>
                            ` : ''}
                            ${diffSectionHtml}
                        </div>
                    `;
                }

                if (raid.pokebattlerUrl || diffSectionHtml) {
                    pokebattlerBtn = `
                        <div style="margin-top: 0.4rem; display: flex; flex-direction: column; gap: 4px;">
                            ${raid.pokebattlerUrl ? `
                                <div class="rotation-card-actions" style="display: flex; align-items: center;">
                                    <a href="${raid.pokebattlerUrl}" target="_blank" rel="noopener noreferrer" style="font-size: 0.7rem; font-weight: 700; color: #f5a623; background: rgba(245, 166, 35, 0.12); border: 1px solid rgba(245, 166, 35, 0.3); padding: 3px 8px; border-radius: 5px; text-decoration: none; display: inline-flex; align-items: center; gap: 4px; transition: all 0.2s ease;" onclick="event.stopPropagation();" onmouseover="this.style.background='rgba(245, 166, 35, 0.25)'" onmouseout="this.style.background='rgba(245, 166, 35, 0.12)'">
                                        <i class="fa-solid fa-crosshairs"></i> Counters <i class="fa-solid fa-arrow-up-right-from-square" style="font-size: 0.6rem; opacity: 0.8;"></i>
                                    </a>
                                    ${infographicBtnHtml(raid.pokebattlerUrl)}
                                </div>
                            ` : ''}
                            ${diffSectionHtml}
                        </div>
                    `;
                }

                let weatherHtml = '';
                if (raid.weatherBoosts && raid.weatherBoosts.length > 0) {
                    const wIcons = {
                        sunny: 'fa-sun',
                        clear: 'fa-sun',
                        rainy: 'fa-cloud-showers-water',
                        partlycloudy: 'fa-cloud-sun',
                        cloudy: 'fa-cloud',
                        windy: 'fa-wind',
                        snow: 'fa-snowflake',
                        fog: 'fa-smog'
                    };
                    const badges = raid.weatherBoosts.map(w => {
                        const wName = typeof w === 'object' && w ? (w.name || '') : String(w || '');
                        const wLower = safeLower(wName).replace(/_/g, '').trim();
                        const icon = wIcons[wLower] || 'fa-cloud-sun';
                        return `<span class="weather-badge" style="font-size: 0.68rem; color: var(--text-secondary); display: inline-flex; align-items: center; gap: 3px;" title="Boosted in ${wName} weather"><i class="fa-solid ${icon}"></i> ${wName}</span>`;
                    }).join(', ');
                    weatherHtml = `<div class="raid-weather-boosts" style="margin-top: 0.3rem; font-size: 0.7rem; display: flex; align-items: center; gap: 4px; color: var(--text-secondary);"><span>Weather Boost:</span> ${badges}</div>`;
                }

                let countersHtml = '';
                if (raid.counters && Object.keys(raid.counters).length > 0) {
                    const sortedCounters = Object.entries(raid.counters)
                        .sort((a, b) => b[1] - a[1])
                        .slice(0, 3);
                    
                    const badges = sortedCounters.map(([type, mult]) => {
                        const typeLower = type.toLowerCase();
                        return `<span class="counter-type-badge type-${typeLower}" style="font-size: 0.68rem; padding: 2px 5px; border-radius: 4px; text-transform: capitalize; color: #111b2e; background-color: color-mix(in srgb, var(--type-${typeLower}) 30%, #ffffff); font-weight: 700;" title="Counter multiplier: ${mult}x">${type} ${mult}x</span>`;
                    }).join(' ');
                    countersHtml = `<div class="raid-counters-list" style="display: flex; gap: 6px; align-items: center; justify-content: flex-start; flex-wrap: wrap; margin-top: 0.3rem;"><span>Top Counters:</span> ${badges}</div>`;
                }

                const statusBadgeHtml = isTransferred 
                    ? '<span class="transferred-rotation-badge"><i class="fa-solid fa-arrows-spin"></i> Transferred</span>' 
                    : (isMissing 
                        ? '<span class="missing-rotation-badge"><i class="fa-solid fa-crosshairs"></i> Missing</span>' 
                        : (isMissingForm 
                            ? '<span class="missing-form-rotation-badge"><i class="fa-solid fa-dna"></i> Missing Form</span>' 
                            : ''));

                card.innerHTML = `
                    ${raid.shiny ? shinySparkleSvg : ''}
                    <div class="rotation-badges">
                        ${statusBadgeHtml}
                        ${isCandyNeeded && !isTransferred ? '<span class="candy-rotation-badge"><i class="fa-solid fa-candy-cane"></i> Candy</span>' : ''}
                    </div>
                    <img class="rotation-card-img" src="${imgUrl}" alt="${raid.name}" onerror="if(this.src !== '${raid.image || ''}' && '${raid.image || ''}') { this.src='${raid.image || ''}'; } else if(${targetPoke ? `'${POKE_SPRITE_BACKUP_URL}/${targetPoke.id}.png'` : 'null'}) { this.src='${POKE_SPRITE_BACKUP_URL}/${targetPoke ? targetPoke.id : ''}.png'; } this.onerror=null;">
                    <div class="rotation-card-details-wrapper">
                        <span class="rotation-card-name">${costumeInfo ? costumeInfo.baseName : raid.name}</span>
                        ${costumeInfo ? `<span class="raid-costume-badge" title="${raid.name}"><i class="fa-solid fa-hat-wizard"></i> Costume</span>` : ''}
                        ${raidDatesHtml(raid)}
                        ${cpMeta}
                        ${weatherHtml}
                        ${countersHtml}
                        ${pokebattlerBtn}
                    </div>
                `;

                if (costumeImg) trimSpriteInto(card.querySelector('.rotation-card-img'), costumeImg);
                const clickTarget = targetPoke;
                if (clickTarget) {
                    card.style.cursor = 'pointer';
                    card.addEventListener('click', () => {
                        openModal(clickTarget.id);
                    });
                }
                grid.appendChild(card);
            });
        });
    }

    if (isOpen('raids')) renderRaidSchedule();

    if (maxBattlesContainer && isOpen('maxbattles')) {
        if (liveMaxBattles.length === 0) {
            maxBattlesContainer.innerHTML = '<p class="no-rotations" style="color: var(--text-secondary); font-size: 0.9rem; padding: 1rem 0;">No active max battles found.</p>';
        } else {
            const maxByTier = {};
            liveMaxBattles.forEach(m => {
                const tier = m.tier || "Max Battles";
                if (!maxByTier[tier]) maxByTier[tier] = [];
                maxByTier[tier].push(m);
            });

            const keys = Object.keys(maxByTier).sort().reverse();
            keys.forEach(tier => {
                const sub = document.createElement('div');
                sub.className = 'rotation-subchapter mega';
                sub.innerHTML = `
                    <h4 class="rotation-subchapter-title">
                        <i class="fa-solid fa-bolt"></i> ${tier}
                    </h4>
                    <div class="rotation-grid-layout"></div>
                `;
                maxBattlesContainer.appendChild(sub);

                const grid = sub.querySelector('.rotation-grid-layout');
                maxByTier[tier].forEach(boss => {
                    const card = document.createElement('div');
                    const baseName = boss.name.replace(/^Dynamax\s+/i, '').replace(/^Gigantamax\s+/i, '');
                    const matchedPoke = findPokemonByName(baseName);
                    
                    const isTransferred = matchedPoke && isPokemonTransferred(matchedPoke);
                    const isMissingSpecies = matchedPoke && !isTransferred && isPokemonMissing(matchedPoke);
                    const isMissingForm = isMegaOrGmaxFormMissing(boss.name, matchedPoke);
                    const isMissing = isMissingSpecies;
                    const isCandyNeeded = matchedPoke && (familyNeedsCandies(matchedPoke) || needsCandies(matchedPoke));
                    const highlightClass = isTransferred ? 'transferred-rotation-target' : (isMissing ? 'missing-rotation-target' : (isMissingForm ? 'missing-form-rotation-target' : (isCandyNeeded ? 'candy-rotation-target' : '')));

                    card.className = `rotation-card-item theme-mega ${highlightClass} spawn-animation`;
                    card.setAttribute('data-scroll-target', `maxbattle-${safeLower(boss.name).replace(/\s+/g, '-')}-${safeLower(tier).replace(/[^a-z0-9]/g, '')}`);

                    let imgUrl = getPokemonImageUrl(boss.name, matchedPoke);
                    if (!imgUrl) {
                        imgUrl = (matchedPoke ? matchedPoke.img : '') || boss.image || `${POKE_SPRITE_BASE_URL}/1.png`;
                    }

                    let pokebattlerBtn = '';
                    if (boss.pokebattlerUrl) {
                        pokebattlerBtn = `
                            <div class="rotation-card-actions" style="margin-top: 0.4rem; display: flex; align-items: center;">
                                <a href="${boss.pokebattlerUrl}" target="_blank" rel="noopener noreferrer" style="font-size: 0.7rem; font-weight: 700; color: #f5a623; background: rgba(245, 166, 35, 0.12); border: 1px solid rgba(245, 166, 35, 0.3); padding: 3px 8px; border-radius: 5px; text-decoration: none; display: inline-flex; align-items: center; gap: 4px; transition: all 0.2s ease;" onclick="event.stopPropagation();" onmouseover="this.style.background='rgba(245, 166, 35, 0.25)'" onmouseout="this.style.background='rgba(245, 166, 35, 0.12)'">
                                    <i class="fa-solid fa-crosshairs"></i> Counters <i class="fa-solid fa-arrow-up-right-from-square" style="font-size: 0.6rem; opacity: 0.8;"></i>
                                </a>
                                ${infographicBtnHtml(boss.pokebattlerUrl)}
                            </div>
                        `;
                    }

                    let cpMeta = '';
                    if (boss.cp) {
                        const getCpVal = (obj) => {
                            if (obj == null) return null;
                            if (typeof obj === 'number' || typeof obj === 'string') return Number(obj) || null;
                            if (typeof obj === 'object') return obj.max || obj.cp || obj.min || null;
                            return null;
                        };
                        let normalText = '';
                        let boostedText = '';
                        const normVal = getCpVal(boss.cp.normal) || (typeof boss.cp === 'number' ? boss.cp : null);
                        const boostVal = getCpVal(boss.cp.boosted);
                        if (normVal) {
                            normalText = `<div><i class="fa-solid fa-gamepad" style="font-size:0.65rem; opacity:0.7;"></i> <span>Normal: <strong>${normVal}</strong> CP</span></div>`;
                        }
                        if (boostVal) {
                            boostedText = `<div><i class="fa-solid fa-cloud-sun-rain" style="font-size:0.65rem; opacity:0.7;"></i> <span>Boosted: <strong>${boostVal}</strong> CP</span></div>`;
                        }
                        if (normalText || boostedText) {
                            cpMeta = `<div class="rotation-cp-details">${normalText}${boostedText}</div>`;
                        }
                    }

                    let weatherHtml = '';
                    if (boss.weatherBoosts && boss.weatherBoosts.length > 0) {
                        const wIcons = {
                            sunny: 'fa-sun',
                            clear: 'fa-sun',
                            rainy: 'fa-cloud-showers-water',
                            partlycloudy: 'fa-cloud-sun',
                            cloudy: 'fa-cloud',
                            windy: 'fa-wind',
                            snow: 'fa-snowflake',
                            fog: 'fa-smog'
                        };
                        const badges = boss.weatherBoosts.map(w => {
                            const wName = typeof w === 'object' && w ? (w.name || '') : String(w || '');
                            const wLower = safeLower(wName).replace(/_/g, '').trim();
                            const icon = wIcons[wLower] || 'fa-cloud-sun';
                            return `<span class="weather-badge" style="font-size: 0.68rem; color: var(--text-secondary); display: inline-flex; align-items: center; gap: 3px;" title="Boosted in ${wName} weather"><i class="fa-solid ${icon}"></i> ${wName}</span>`;
                        }).join(', ');
                        weatherHtml = `<div class="raid-weather-boosts" style="margin-top: 0.3rem; font-size: 0.7rem; display: flex; align-items: center; gap: 4px; color: var(--text-secondary);"><span>Weather Boost:</span> ${badges}</div>`;
                    }

                    const statusBadgeHtml = isTransferred 
                        ? '<span class="transferred-rotation-badge"><i class="fa-solid fa-arrows-spin"></i> Transferred</span>' 
                        : (isMissing 
                            ? '<span class="missing-rotation-badge"><i class="fa-solid fa-crosshairs"></i> Missing</span>' 
                            : (isMissingForm 
                                ? '<span class="missing-form-rotation-badge"><i class="fa-solid fa-dna"></i> Missing Form</span>' 
                                : ''));

                    card.innerHTML = `
                        ${boss.shiny ? shinySparkleSvg : ''}
                        <div class="rotation-badges">
                            ${statusBadgeHtml}
                            ${isCandyNeeded && !isTransferred ? '<span class="candy-rotation-badge"><i class="fa-solid fa-candy-cane"></i> Candy</span>' : ''}
                        </div>
                        <img class="rotation-card-img" src="${imgUrl}" alt="${boss.name}">
                        <div class="rotation-card-details-wrapper">
                            <span class="rotation-card-name">${boss.name}</span>
                            ${cpMeta}
                            ${weatherHtml}
                            ${pokebattlerBtn}
                        </div>
                    `;

                    if (matchedPoke) {
                        card.style.cursor = 'pointer';
                        card.addEventListener('click', () => openModal(matchedPoke.id));
                    }
                    grid.appendChild(card);
                });
            });
        }
    }

    // 2. Group and Render Eggs by Type
    if (!isOpen('eggs')) {
        // not visible
    } else if (liveEggs.length === 0) {
        eggsContainer.innerHTML = '<p class="no-rotations" style="color: var(--text-secondary); font-size: 0.9rem; padding: 1rem 0;">No active egg pools found.</p>';
    } else {
        const eggsByType = {};
        liveEggs.forEach(e => {
            const eggT = e.eggT || "5km";
            if (!eggsByType[eggT]) eggsByType[eggT] = [];
            eggsByType[eggT].push(e);
        });

        const eggOrder = ["1km", "2km", "5km", "adventure5km", "7km", "route", "10km", "adventure10km", "12km"];
        const keys = Object.keys(eggsByType).sort((a, b) => {
            return eggOrder.indexOf(a) - eggOrder.indexOf(b);
        });

        keys.forEach(eggT => {
            const sub = document.createElement('div');
            let subClass = 'egg-5km';
            let cardTheme = 'theme-blue';
            let label = eggT === '5km' ? '5km Eggs' : eggT;

            if (eggT === '1km' || eggT === '2km') {
                subClass = 'egg-2km';
                cardTheme = 'theme-green';
                label = eggT === '1km' ? '1km Eggs' : '2km Eggs';
            } else if (eggT === '7km' || eggT === 'route') {
                subClass = 'egg-7km';
                cardTheme = 'theme-pink';
                label = eggT === 'route' ? 'Route Gift (7km)' : '7km Eggs';
            } else if (eggT === '10km' || eggT === 'adventure10km') {
                subClass = 'egg-10km';
                cardTheme = 'theme-purple';
                label = eggT === 'adventure10km' ? 'Adventure Sync (10km)' : '10km Eggs';
            } else if (eggT === '12km') {
                subClass = 'egg-12km';
                cardTheme = 'theme-red';
                label = 'Strange Eggs (12km)';
            } else if (eggT === 'adventure5km') {
                label = 'Adventure Sync (5km)';
            }

            sub.className = `rotation-subchapter ${subClass}`;
            sub.innerHTML = `
                <h4 class="rotation-subchapter-title">
                    <i class="fa-solid fa-egg"></i> ${label}
                </h4>
                <div class="rotation-grid-layout"></div>
            `;
            eggsContainer.appendChild(sub);

            const grid = sub.querySelector(`.rotation-grid-layout`);
            eggsByType[eggT].forEach(egg => {
                const card = document.createElement('div');
                const matchedPoke = pokemonDatabase.find(p => p.id == egg.dex);
                const isTransferred = matchedPoke && isPokemonTransferred(matchedPoke);
                const isMissing = matchedPoke && !isTransferred && isPokemonMissing(matchedPoke);
                const isCandyNeeded = matchedPoke && (familyNeedsCandies(matchedPoke) || needsCandies(matchedPoke));
                const highlightClass = isTransferred ? 'transferred-rotation-target' : (isMissing ? 'missing-rotation-target' : (isCandyNeeded ? 'candy-rotation-target' : ''));
                card.className = `rotation-card-item ${cardTheme} ${highlightClass} spawn-animation`;
                card.setAttribute('data-scroll-target', `egg-${safeLower(egg.name).replace(/\s+/g, '-')}-${safeLower(eggT).replace(/[^a-z0-9]/g, '')}`);
                
                let imgUrl = getPokemonImageUrl(egg.name, matchedPoke);
                if (!imgUrl) {
                    if (egg.image) {
                        imgUrl = egg.image;
                    } else if (egg.dex && egg.dex !== 'null') {
                        imgUrl = `https://raw.githubusercontent.com/pokemon-go-api/assets/main/Pokemon/pm${egg.dex}.icon.png`;
                    } else {
                        imgUrl = 'data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 100 100%22 opacity=%220.3%22><circle cx=%2250%22 cy=%2250%22 r=%2240%22 fill=%22none%22 stroke=%22%23cbd5e1%22 stroke-width=%228%22/><line x1=%2210%22 y1=%2250%22 x2=%2290%22 y2=%2250%22 stroke=%22%23cbd5e1%22 stroke-width=%228%22/></svg>';
                    }
                }
                const eggRfId = getRegionalFormPokeApiId(egg.name);
                const eggFallbackDex = eggRfId || (egg.dex && egg.dex !== 'null' ? egg.dex : (matchedPoke ? matchedPoke.id : null));
                const eggOnerror = (eggFallbackDex && eggFallbackDex !== 'null') 
                    ? `onerror="if(!this.dataset.retry){this.dataset.retry='1'; this.src='${POKE_SPRITE_BACKUP_URL}/${eggFallbackDex}.png';}else{this.style.opacity=0.3;}"`
                    : `onerror="this.style.opacity=0.3;"`;

                let cpMeta = '';
                const maxHatchCp = (egg.cp && egg.cp.normal && egg.cp.normal.max) ? egg.cp.normal.max : ((egg.cp && egg.cp.max && egg.cp.max !== 'N/A') ? egg.cp.max : null);
                if (maxHatchCp || egg.rarity) {
                    let cpPart = '';
                    if (maxHatchCp) {
                        cpPart = `<div><i class="fa-solid fa-egg" style="font-size:0.65rem; opacity:0.7;"></i> <span>Max Hatch: <strong>${maxHatchCp}</strong> CP</span></div>`;
                    }
                    let rarityPart = '';
                    if (egg.rarity) {
                        const eggIcons = Array(egg.rarity).fill('<i class="fa-solid fa-egg" style="font-size:0.6rem; color: var(--accent-color);"></i>').join('');
                        rarityPart = `<div style="margin-top: 2px;"><span style="font-size:0.68rem; opacity:0.8;">Rarity:</span> <span style="display:inline-flex; gap:1px; margin-left: 2px;">${eggIcons}</span></div>`;
                    }
                    cpMeta = `<div class="rotation-cp-details">${cpPart}${rarityPart}</div>`;
                }

                card.innerHTML = `
                    ${egg.shiny ? shinySparkleSvg : ''}
                    <div class="rotation-badges">
                        ${isTransferred ? '<span class="transferred-rotation-badge"><i class="fa-solid fa-arrows-spin"></i> Transferred</span>' : (isMissing ? '<span class="missing-rotation-badge"><i class="fa-solid fa-crosshairs"></i> Missing</span>' : '')}
                        ${isCandyNeeded && !isTransferred ? '<span class="candy-rotation-badge"><i class="fa-solid fa-candy-cane"></i> Candy</span>' : ''}
                    </div>
                    <img class="rotation-card-img" src="${thumb(imgUrl)}" alt="${egg.name}" loading="lazy" ${eggOnerror}>
                    <span class="rotation-card-name">${egg.name}</span>
                    ${cpMeta}
                `;

                card.addEventListener('click', () => {
                    const found = pokemonDatabase.find(p => p.id == egg.dex);
                    if (found) openModal(found.id);
                });
                grid.appendChild(card);
            });
        });
    }

    // 3. Render Quests Grid
    const researchEncounters = [];
    liveResearch.forEach(task => {
        const rawTaskText = task.text || task.task || task.title || "Field Research Task";
        const cleanTaskText = rawTaskText.replace(/<[^>]*>/g, '').trim();
        const categoryName = task.category || "Field Research";
        if (task.rewards && Array.isArray(task.rewards)) {
            task.rewards.forEach(reward => {
                const rawName = reward.name || reward.pokemon || "Reward";
                const cleanName = rawName.replace(/<[^>]*>/g, '').trim();
                const matchedPoke = (reward.dex && reward.dex !== 'null')
                    ? pokemonDatabase.find(p => p.id == reward.dex)
                    : findPokemonByName(cleanName);

                // Include if matched to a Pokemon or if reward contains a valid Pokemon name
                if (matchedPoke) {
                    const isShiny = reward.canBeShiny || reward.shiny || false;
                    let maxCp = reward.max_cp || (reward.combatPower ? reward.combatPower.max : null);
                    let minCp = reward.min_cp || (reward.combatPower ? reward.combatPower.min : null);
                    if (!maxCp && reward.cp) {
                        maxCp = typeof reward.cp === 'object' ? reward.cp.max : String(reward.cp);
                    }
                    researchEncounters.push({
                        category: categoryName,
                        taskText: cleanTaskText,
                        fullPokeName: cleanName,
                        basePokeName: matchedPoke.name,
                        dex: matchedPoke.id,
                        image: reward.image || reward.img || null,
                        shiny: isShiny,
                        minCp: minCp,
                        maxCp: maxCp
                    });
                }
            });
        }
    });

    if (!isOpen('quests')) {
        // not visible
    } else if (researchEncounters.length === 0) {
        researchGrid.innerHTML = '<p class="no-rotations" style="color: var(--text-secondary); font-size: 0.9rem; padding: 1rem 0;">No active research rewards found.</p>';
    } else {
        researchGrid.innerHTML = '';

        // Group by category first, then by quest task
        const encountersByCategory = {};
        researchEncounters.forEach(encounter => {
            const cat = encounter.category || "Field Research";
            if (!encountersByCategory[cat]) {
                encountersByCategory[cat] = {};
            }
            if (!encountersByCategory[cat][encounter.taskText]) {
                encountersByCategory[cat][encounter.taskText] = [];
            }
            encountersByCategory[cat][encounter.taskText].push(encounter);
        });

        Object.entries(encountersByCategory).forEach(([categoryName, tasksMap]) => {
            const catHeader = document.createElement('div');
            catHeader.style.cssText = "margin-top: 1.5rem; margin-bottom: 0.75rem; padding-bottom: 0.5rem; border-bottom: 1px solid var(--border-color); display: flex; align-items: center; gap: 0.5rem;";
            catHeader.innerHTML = `
                <i class="fa-solid fa-folder-open" style="color: var(--accent-color); font-size: 1.1rem;"></i>
                <h3 style="font-size: 1.15rem; font-weight: 800; color: var(--text-primary); margin: 0;">${categoryName}</h3>
            `;
            researchGrid.appendChild(catHeader);

            Object.entries(tasksMap).forEach(([taskText, encounters]) => {
                const sub = document.createElement('div');
                sub.className = 'rotation-subchapter';
                sub.innerHTML = `
                    <h4 class="rotation-subchapter-title">
                        <i class="fa-solid fa-scroll"></i> ${taskText}
                    </h4>
                    <div class="rotation-grid-layout"></div>
                `;
                researchGrid.appendChild(sub);
                
                const grid = sub.querySelector('.rotation-grid-layout');
            encounters.forEach(encounter => {
                const card = document.createElement('div');
                const matchedPoke = pokemonDatabase.find(p => p.id == encounter.dex) || findPokemonByName(encounter.fullPokeName);
                const isTransferred = matchedPoke && isPokemonTransferred(matchedPoke);
                const isMissing = matchedPoke && !isTransferred && isPokemonMissing(matchedPoke);
                const isCandyNeeded = matchedPoke && (familyNeedsCandies(matchedPoke) || needsCandies(matchedPoke));
                const highlightClass = isTransferred ? 'transferred-rotation-target' : (isMissing ? 'missing-rotation-target' : (isCandyNeeded ? 'candy-rotation-target' : ''));
                card.className = `rotation-card-item theme-blue ${highlightClass} spawn-animation`;
                const keyName = matchedPoke ? matchedPoke.name : encounter.fullPokeName;
                card.setAttribute('data-scroll-target', `quest-${safeLower(keyName).replace(/\s+/g, '-')}-${safeLower(taskText).replace(/[^a-z0-9]/g, '')}`);
                
                // Prioritize official Pokemon artwork over LeekDuck images
                let imgUrl = getPokemonImageUrl(encounter.fullPokeName, matchedPoke);
                if (!imgUrl) {
                    imgUrl = (matchedPoke ? matchedPoke.img : '') || encounter.image || `${POKE_SPRITE_BASE_URL}/${encounter.dex}.png`;
                }
                const rfId = getRegionalFormPokeApiId(encounter.fullPokeName);
                const fallbackDex = rfId || (matchedPoke ? matchedPoke.id : encounter.dex);
                const questOnerror = (fallbackDex && fallbackDex !== 'null') 
                    ? `onerror="if(!this.dataset.retry){this.dataset.retry='1'; this.src='${POKE_SPRITE_BACKUP_URL}/${fallbackDex}.png';}else{this.style.opacity=0.3;}"`
                    : `onerror="this.style.opacity=0.3;"`;

                let cpMeta = '';
                const maxQuestCp = encounter.maxCp || (encounter.combatPower && encounter.combatPower.normal ? encounter.combatPower.normal.max : null);
                if (maxQuestCp) {
                    cpMeta = `<div class="rotation-cp-details"><div><i class="fa-solid fa-star" style="font-size:0.65rem; opacity:0.7;"></i> <span>Max CP: <strong>${maxQuestCp}</strong></span></div></div>`;
                }

                card.innerHTML = `
                    ${encounter.shiny ? shinySparkleSvg : ''}
                    <div class="rotation-badges">
                        ${isTransferred ? '<span class="transferred-rotation-badge"><i class="fa-solid fa-arrows-spin"></i> Transferred</span>' : (isMissing ? '<span class="missing-rotation-badge"><i class="fa-solid fa-crosshairs"></i> Missing</span>' : '')}
                        ${isCandyNeeded && !isTransferred ? '<span class="candy-rotation-badge"><i class="fa-solid fa-candy-cane"></i> Candy</span>' : ''}
                    </div>
                    <img class="rotation-card-img" src="${thumb(imgUrl)}" alt="${encounter.fullPokeName}" loading="lazy" ${questOnerror}>
                    <span class="rotation-card-name">${encounter.fullPokeName}</span>
                    ${cpMeta}
                `;
                
                card.addEventListener('click', () => {
                    const found = (encounter.dex && encounter.dex !== 'null') 
                        ? pokemonDatabase.find(p => p.id == encounter.dex) 
                        : findPokemonByName(encounter.fullPokeName);
                    if (found) openModal(found.id);
                });
                
                grid.appendChild(card);
            });
        });
    });
    }

    // 5. Render Team GO Rocket Lineups
    if (isOpen('rocket')) renderRocketLineups();

    // 6. Render Party Rewards
    const partyGrid = document.getElementById('party-rewards-grid');
    if (partyGrid && isOpen('party')) {
        renderPartyRewardsByQuest(partyGrid, partyRewardsData, 'theme-blue');
    }

    // Toggle tab buttons and sections based on actual data availability
    const hasMaxBattles = liveMaxBattles.length > 0;
    const hasRaids = liveRaids.length > 0 || liveRaidSchedule.length > 0;
    const hasEggs = liveEggs.length > 0;
    const hasQuests = researchEncounters.length > 0;
    const hasRocket = liveRocket && Object.keys(liveRocket).length > 0;

    const navBtnMaxBattles = document.querySelector('.subnav-btn[data-target="rotations-maxbattles-section"]');
    const navBtnRaids = document.querySelector('.subnav-btn[data-target="rotations-raids-section"]');
    const navBtnEggs = document.querySelector('.subnav-btn[data-target="rotations-eggs-section"]');
    const navBtnQuests = document.querySelector('.subnav-btn[data-target="rotations-quests-section"]');
    const navBtnRocket = document.querySelector('.subnav-btn[data-target="rotations-rocket-section"]');
    const navBtnParty = document.querySelector('.subnav-btn[data-target="rotations-party-section"]');

    const secMaxBattles = document.getElementById('rotations-maxbattles-section');
    const secRaids = document.getElementById('rotations-raids-section');
    const secEggs = document.getElementById('rotations-eggs-section');
    const secQuests = document.getElementById('rotations-quests-section');
    const secRocket = document.getElementById('rotations-rocket-section');
    const secParty = document.getElementById('rotations-party-section');

    if (navBtnMaxBattles) navBtnMaxBattles.style.display = hasMaxBattles ? '' : 'none';
    if (navBtnRaids) navBtnRaids.style.display = hasRaids ? '' : 'none';
    if (navBtnEggs) navBtnEggs.style.display = hasEggs ? '' : 'none';
    if (navBtnQuests) navBtnQuests.style.display = hasQuests ? '' : 'none';
    if (navBtnRocket) navBtnRocket.style.display = hasRocket ? '' : 'none';
    if (navBtnParty) navBtnParty.style.display = '';

    // Set first visible category active if the currently active category has no items
    const activeBtn = document.querySelector('.subnav-btn.active');
    if (!activeBtn || activeBtn.style.display === 'none') {
        const visibleBtns = Array.from(document.querySelectorAll('.subnav-btn')).filter(btn => btn.style.display !== 'none');
        document.querySelectorAll('.subnav-btn').forEach(btn => btn.classList.remove('active'));
        
        // Hide all rotation sections initially
        if (secMaxBattles) secMaxBattles.classList.add('hidden');
        if (secRaids) secRaids.classList.add('hidden');
        if (secEggs) secEggs.classList.add('hidden');
        if (secQuests) secQuests.classList.add('hidden');
        if (secRocket) secRocket.classList.add('hidden');
        if (secParty) secParty.classList.add('hidden');

        if (visibleBtns.length > 0) {
            visibleBtns[0].click(); // opens and renders it
        }
    } else {
        // Just make sure active tab section is visible and other sections are hidden
        const targetSecId = activeBtn.dataset.target;
        if (secMaxBattles) secMaxBattles.classList.toggle('hidden', targetSecId !== 'rotations-maxbattles-section');
        if (secRaids) secRaids.classList.toggle('hidden', targetSecId !== 'rotations-raids-section');
        if (secEggs) secEggs.classList.toggle('hidden', targetSecId !== 'rotations-eggs-section');
        if (secQuests) secQuests.classList.toggle('hidden', targetSecId !== 'rotations-quests-section');
        if (secRocket) secRocket.classList.toggle('hidden', targetSecId !== 'rotations-rocket-section');
        if (secParty) secParty.classList.toggle('hidden', targetSecId !== 'rotations-party-section');
    }
}

// Party & Special Rewards Data and helper function
let partyRewardsData = [
    { dex: 924, name: "Tandemaus", task: "Complete Party Challenges", shiny: true },
    { dex: 133, name: "Eevee", task: "Walk 2 km", shiny: true },
    { dex: 374, name: "Beldum", task: "Walk 2 km", shiny: true },
    { dex: 134, name: "Vaporeon", task: "Catch 20 Pokémon (Ultra Balls)", shiny: true },
    { dex: 135, name: "Jolteon", task: "Catch 20 Pokémon (Ultra Balls)", shiny: true },
    { dex: 136, name: "Flareon", task: "Catch 20 Pokémon (Ultra Balls)", shiny: true },
    { dex: 110, name: "Galarian Weezing", task: "10 Excellent Throws", shiny: true },
    { dex: 113, name: "Chansey", task: "10 Excellent Throws", shiny: true },
    { dex: 131, name: "Lapras", task: "10 Excellent Throws", shiny: true },
    { dex: 599, name: "Klink", task: "10 Excellent Throws", shiny: true },
    { dex: 299, name: "Nosepass", task: "20 Great Throws", shiny: true },
    { dex: 415, name: "Combee", task: "20 Great Throws", shiny: true },
    { dex: 420, name: "Cherubi", task: "20 Great Throws", shiny: true },
    { dex: 688, name: "Binacle", task: "20 Great Throws", shiny: true },
    { dex: 50, name: "Diglett", task: "10 Nice Throws", shiny: true },
    { dex: 81, name: "Magnemite", task: "10 Nice Throws", shiny: true },
    { dex: 109, name: "Koffing", task: "10 Nice Throws", shiny: true }
];


let currentRaidTab = 'active';

// Global PokéBattler Estimator Filters (Legendary, Shadow, Mega)
const pbEstimatorFilters = {
    legendary: false,
    shadow: false,
    mega: false
};

function setupPbFilterListeners() {
    const filterBar = document.getElementById('pokebattler-filter-bar');
    if (!filterBar || filterBar.dataset.bound) return;
    filterBar.dataset.bound = 'true';

    const btns = filterBar.querySelectorAll('.pb-filter-toggle');
    btns.forEach(btn => {
        const filterKey = btn.dataset.filter;
        if (!filterKey) return;

        btn.addEventListener('click', () => {
            pbEstimatorFilters[filterKey] = !pbEstimatorFilters[filterKey];
            if (pbEstimatorFilters[filterKey]) {
                btn.classList.add('active');
                const mark = btn.querySelector('.pb-mark');
                if (mark) mark.textContent = '✓';
            } else {
                btn.classList.remove('active');
                const mark = btn.querySelector('.pb-mark');
                if (mark) mark.textContent = '+';
            }
            // Re-render active and upcoming raid views with new estimator values
            renderActiveRotations();
            if (currentRaidTab === 'upcoming') {
                renderRaidSchedule();
            }
        });
    });
}

function calculateDynamicEstimator(baseEst, raidName, filters = pbEstimatorFilters, estimators = null) {
    const key = `${filters.mega ? 1 : 0}${filters.shadow ? 1 : 0}${filters.legendary ? 1 : 0}`;
    const exact = estimators && estimators[key] != null ? Number(estimators[key]) : null;
    if ((baseEst == null || isNaN(baseEst) || baseEst <= 0) && !exact) return null;
    let est = exact || Number(baseEst);

    // Exact PokéBattler values exist per Mega/Shadow/Legendary combo; only approximate when missing (old data)
    if (!exact) {
        if (filters.mega) est *= 0.94;
        if (filters.shadow) est *= 0.97;
        if (filters.legendary) est *= 0.95;
    }


    return Math.max(0.2, Number(est.toFixed(2)));
}

// ---------- Infographic (renders public/infographic.html offscreen, shows the PNG, offers download) ----------
function infographicBtnHtml(pbUrl) {
    const m = /pokebattler\.com\/(raids|max)\/([A-Za-z0-9_]+)/.exec(pbUrl || '');
    if (!m) return '';
    const tab = m[1] === 'max' ? 'max' : 'raid';
    // Pokebattler's /raids data lists Max bosses without the DYNAMAX_ prefix used in page URLs
    const boss = tab === 'max' ? m[2].replace(/^DYNAMAX_/, '') : m[2];
    return `<button type="button" class="infographic-btn" data-ig-tab="${tab}" data-ig-boss="${boss}" onclick="event.stopPropagation(); window.openInfographic(this.dataset.igTab, this.dataset.igBoss);" title="Generate a counters infographic"><i class="fa-solid fa-image"></i> Infographic</button>`;
}

const infographicCache = new Map();
let infographicFrame = null;

// The poster at 1440px wide: light enough to paste or send (the download keeps the full size)
async function infographicBlob(modal, type) {
    const img = modal.querySelector('.infographic-img');
    await img.decode();
    const k = Math.min(1, 1440 / img.naturalWidth), c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('no image')), type, 0.92));
}

function ensureInfographicModal() {
    let modal = document.getElementById('infographic-modal');
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = 'infographic-modal';
    modal.className = 'modal-overlay hidden';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.innerHTML = `
        <div class="modal-card infographic-card">
            <button class="modal-close" type="button" aria-label="Close Infographic"><i class="fa-solid fa-xmark"></i></button>
            <div class="infographic-controls hidden">
                <div class="infographic-modes">
                    <button type="button" data-ig-mode="week">Week</button>
                    <button type="button" data-ig-mode="month">Month</button>
                </div>
                <div class="infographic-period">
                    <button type="button" data-ig-step="-1" aria-label="Previous"><i class="fa-solid fa-chevron-left"></i></button>
                    <span class="infographic-period-label"></span>
                    <button type="button" data-ig-step="1" aria-label="Next"><i class="fa-solid fa-chevron-right"></i></button>
                </div>
            </div>
            <div class="infographic-body">
                <div class="infographic-loading"><i class="fa-solid fa-spinner fa-spin"></i><span class="infographic-status">Generating infographic…</span></div>
                <img class="infographic-img hidden" alt="Infographic">
            </div>
            <div class="infographic-actions">
                <a class="infographic-download disabled" download="infographic.png"><i class="fa-solid fa-download"></i> Download</a>
                <button type="button" class="infographic-download secondary disabled" data-ig-act="copy"><i class="fa-regular fa-copy"></i> <span>Copy image</span></button>
                <button type="button" class="infographic-download secondary disabled" data-ig-act="share"><i class="fa-solid fa-share-nodes"></i> <span>Share</span></button>
            </div>
        </div>`;
    document.body.appendChild(modal);
    const act = k => modal.querySelector(`[data-ig-act="${k}"]`);
    const canShare = Boolean(navigator.canShare && navigator.canShare({ files: [new File([''], 'a.jpg', { type: 'image/jpeg' })] }));
    act('share').hidden = !canShare;
    act('copy').hidden = !(window.ClipboardItem && navigator.clipboard && navigator.clipboard.write);
    const flash = (b, text) => {
        const span = b.querySelector('span'), old = b.dataset.label || (b.dataset.label = span.textContent);
        span.textContent = text;
        setTimeout(() => { span.textContent = old; }, 1800);
    };
    act('copy').addEventListener('click', async e => {
        const b = e.currentTarget;
        // the blob goes in as a promise: Safari only accepts the write inside the click itself
        try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': infographicBlob(modal, 'image/png') })]); flash(b, 'Copied'); }
        catch (err) { flash(b, 'Could not copy'); }
    });
    act('share').addEventListener('click', async e => {
        const b = e.currentTarget;
        try {
            const blob = await infographicBlob(modal, 'image/jpeg');
            const name = modal.querySelector('a.infographic-download').download.replace(/\.png$/, '.jpg');
            await navigator.share({ files: [new File([blob], name, { type: 'image/jpeg' })] });
        } catch (err) { if (err && err.name !== 'AbortError') flash(b, 'Could not share'); }
    });
    const close = () => {
        modal.classList.add('hidden');
        if (infographicFrame) { infographicFrame.remove(); infographicFrame = null; }
    };
    modal.querySelector('.modal-close').addEventListener('click', close);
    modal.addEventListener('click', e => { if (e.target === modal) close(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !modal.classList.contains('hidden')) close(); });
    return modal;
}

// Renders `src` in an offscreen iframe and shows the PNG it posts back.
// `onReady(frame)` runs when the page reports it is ready (used to hand it data).
function infographicTabPage(tab, body) {
    try {
        tab.document.open();
        tab.document.write(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Infographic</title>
<style>html,body{margin:0;background:#0f1117;color:#e5e7eb;font:600 15px system-ui,sans-serif}main{min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:16px;box-sizing:border-box}
img{max-width:100%;max-height:calc(100vh - 90px);border-radius:14px;box-shadow:0 10px 40px rgba(0,0,0,.5)}a{color:#0f1117;background:#fde68a;padding:10px 18px;border-radius:10px;text-decoration:none;font-weight:800}</style></head><body><main>${body}</main></body></html>`);
        tab.document.close();
    } catch (e) {}
}

// The Android app opens this site in a hidden WebView and puts a SanDexNative object on the window:
// everything the pop-up would show is also told to it
function igNative(what, ...args) {
    try { if (window.SanDexNative) window.SanDexNative[what](...args.map(a => String(a == null ? '' : a))); } catch (e) { console.warn('SanDexNative.' + what, e); }
}

function runInfographic(key, src, onReady, tab = null) {
    if (tab) {
        const esc = t => String(t || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
        const done = d => infographicTabPage(tab, `<img src="${d.url}" alt="Infographic"><a href="${d.url}" download="${esc(d.name || 'infographic.png')}">Download</a>`);
        infographicTabPage(tab, '<div>Generating infographic…</div>');
        if (infographicCache.has(key)) { done(infographicCache.get(key)); return; }
        const frame = document.createElement('iframe');
        frame.setAttribute('aria-hidden', 'true');
        frame.tabIndex = -1;
        frame.style.cssText = 'position: fixed; left: -12000px; top: 0; width: 1100px; height: 900px; border: 0; visibility: hidden;';
        frame.src = src;
        const onMsg = e => {
            if (e.source !== frame.contentWindow || !e.data || e.data.source !== 'pogo-infographic') return;
            const d = e.data;
            if (d.type === 'ready') { if (onReady) onReady(frame); return; }
            if (d.type === 'status') { infographicTabPage(tab, `<div>${esc(d.text)}</div>`); return; }
            window.removeEventListener('message', onMsg);
            frame.remove();
            if (d.type === 'done') { infographicCache.set(key, d); done(d); }
            else infographicTabPage(tab, `<div>${esc(d.text || 'Could not generate the infographic.')}</div>`);
        };
        window.addEventListener('message', onMsg);
        document.body.appendChild(frame);
        return;
    }
    igRequest++;
    const modal = ensureInfographicModal();
    const img = modal.querySelector('.infographic-img');
    const loading = modal.querySelector('.infographic-loading');
    const statusEl = modal.querySelector('.infographic-status');
    const dl = modal.querySelector('.infographic-download');

    const show = res => {
        img.src = res.url;
        img.classList.remove('hidden');
        loading.classList.add('hidden');
        dl.href = res.url;
        dl.download = res.name || 'infographic.png';
        igNative('done', res.url, dl.download);
        modal.querySelectorAll('.infographic-download').forEach(b => b.classList.remove('disabled'));
    };

    img.classList.add('hidden');
    img.removeAttribute('src');
    loading.classList.remove('hidden', 'error');
    loading.querySelector('i').className = 'fa-solid fa-spinner fa-spin';
    statusEl.textContent = 'Generating infographic…';
    modal.querySelectorAll('.infographic-download').forEach(b => b.classList.add('disabled'));
    dl.removeAttribute('href');
    modal.classList.remove('hidden');

    if (infographicFrame) { infographicFrame.remove(); infographicFrame = null; }
    if (infographicCache.has(key)) { show(infographicCache.get(key)); return; }

    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.style.cssText = 'position: fixed; left: -12000px; top: 0; width: 1100px; height: 900px; border: 0; visibility: hidden;';
    frame.src = src;
    infographicFrame = frame;

    const onMsg = e => {
        if (e.source !== frame.contentWindow || !e.data || e.data.source !== 'pogo-infographic') return;
        const d = e.data;
        if (d.type === 'ready') { if (onReady) onReady(frame); return; }
        if (d.type === 'status') {
            if (d.text && infographicFrame === frame) { statusEl.textContent = d.text; igNative('status', d.text); }
            return;
        }
        window.removeEventListener('message', onMsg);
        frame.remove();
        if (infographicFrame !== frame) return; // superseded by a newer request
        infographicFrame = null;
        if (d.type === 'done') {
            infographicCache.set(key, d);
            if (!modal.classList.contains('hidden')) show(d);
        } else {
            loading.classList.add('error');
            loading.querySelector('i').className = 'fa-solid fa-triangle-exclamation';
            statusEl.textContent = d.text || 'Could not generate the infographic.';
            igNative('error', statusEl.textContent);
        }
    };
    window.addEventListener('message', onMsg);
    document.body.appendChild(frame);
}

window.openInfographic = async function (tab, boss) {
    if (await openBossInfographic(tab, boss)) return;
    // Pokebattler has no answer for this boss: the older page also handles bosses outside the current lists
    const modal = ensureInfographicModal();
    modal.querySelector('.infographic-controls').classList.add('hidden');
    // Counters follow the site's Estimator toggles (Legendary / Shadow / Mega)
    const f = pbEstimatorFilters;
    const filterQs = `&legendary=${f.legendary ? 1 : 0}&shadow=${f.shadow ? 1 : 0}&mega=${f.mega ? 1 : 0}`;
    runInfographic(`${tab}:${boss}${filterQs}`,
        `infographic.html?embed=1&tab=${encodeURIComponent(tab)}&boss=${encodeURIComponent(boss)}${filterQs}`);
};

// ---------- Events infographic (week / month calendar, renders public/events-infographic.html) ----------
const eventsInfographicState = { mode: 'week', offset: 0 };

function eventsInfographicPeriodLabel(mode, offset) {
    const now = new Date();
    if (mode === 'month') {
        return new Date(now.getFullYear(), now.getMonth() + offset, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
    }
    const mon = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7) + offset * 7);
    const sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6);
    const fmt = d => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    return `${fmt(mon)} – ${fmt(sun)}`;
}

// Events that already ended (LeekDuck drops them): only the calendar infographic shows them
let pastEventsP = null;
function loadPastEvents() {
    if (!pastEventsP) pastEventsP = fetchCdnFile('events_past.min.json', `?t=${Math.floor(Date.now() / 3600000)}`)
        .then(list => (Array.isArray(list) ? list : []).map(ev => toLiveEvent(ev, ev.eventID)))
        .catch(() => []);
    return pastEventsP;
}

window.openEventsInfographic = async function (mode, offset) {
    const st = eventsInfographicState;
    if (mode) st.mode = mode;
    if (typeof offset === 'number') st.offset = offset;

    const modal = ensureInfographicModal();
    const controls = modal.querySelector('.infographic-controls');
    controls.classList.remove('hidden');
    if (!controls.dataset.bound) {
        controls.dataset.bound = 'true';
        controls.querySelectorAll('[data-ig-mode]').forEach(b => b.addEventListener('click', () => {
            if (b.dataset.igMode !== eventsInfographicState.mode) window.openEventsInfographic(b.dataset.igMode, 0);
        }));
        controls.querySelectorAll('[data-ig-step]').forEach(b => b.addEventListener('click', () => {
            window.openEventsInfographic(null, eventsInfographicState.offset + Number(b.dataset.igStep));
        }));
    }
    controls.querySelectorAll('[data-ig-mode]').forEach(b => b.classList.toggle('active', b.dataset.igMode === st.mode));
    controls.querySelector('.infographic-period-label').textContent = eventsInfographicPeriodLabel(st.mode, st.offset);
    igNative('period', eventsInfographicPeriodLabel(st.mode, st.offset));

    // Same events the list shows (respects the Scope / location filter), with the Pokémon the site
    // calendar matches for each one, plus upcoming debuts
    const listed = Array.isArray(liveEvents) ? liveEvents : [];
    const wanted = `${st.mode}:${st.offset}`;
    const past = (await loadPastEvents()).filter(p => !listed.some(ev => ev.key === p.key));
    if (wanted !== `${st.mode}:${st.offset}`) return; // another period was picked meanwhile
    const events = [...past, ...listed]
        .filter(ev => isEventMatchingLocation(ev))
        .map(ev => {
            const ctx = getEventContext(ev);
            const rumorPoke = getEventFeaturedPokemonList(ev).find(p => p.rumorTag);
            return {
                title: ev.title, start: ev.start, end: ev.end, banner: ev.banner, bonus: ev.bonus || null, type: ev.category || '',
                rumorTag: ev.rumorTag || (rumorPoke && rumorPoke.rumorTag) || null,
                typeLabel: ctx.typeLabel, color: ctx.badgeColor, loc: getEventLocation(ev),
                // Mega Raids / (Super) Mega Raid Day: show the Mega form; cp / cpB = 100% IV catch CP (level 20 / 25 boosted)
                pokemon: getEventFeaturedPokemonList(ev).slice(0, 40).map(p => {
                    const megaEv = /mega raid/i.test(ev.title || '') && !/^mega /i.test(p.name);
                    const base = pokemonDatabase.find(x => String(x.id) === String(p.id));
                    const megaImg = megaEv && base && base.mega ? getPokemonImageUrl(`Mega ${p.name}`, base, false) : null;
                    const cps = igCatchCps(p.name, base);
                    const extra = { types: igTypesFor(megaImg ? `Mega ${p.name}` : p.name, base), cp: cps.raidsL20 && cps.raidsL20.max, cpB: cps.raidsWbL25 && cps.raidsWbL25.max, day: p.day || 0 };
                    return megaImg && megaImg !== base.img
                        ? { name: `Mega ${p.name}`, img: megaImg, ...extra }
                        : { name: p.name, img: p.img, ...extra };
                })
            };
        });
    const yearMs = 365 * 24 * 3600 * 1000;
    const debuts = (pokemonDatabase || []).filter(p => {
        if (!p.releaseDate || (typeof p.releaseDate === 'string' && /tba/i.test(p.releaseDate))) return false;
        const d = new Date(p.releaseDate);
        return !isNaN(d.getTime()) && Math.abs(d.getTime() - Date.now()) < yearMs;
    }).map(p => ({ date: p.releaseDate, name: p.name, img: getActivePokemonImageUrl(p, false), types: p.types || [] }));

    // Raid rotations with dates from Pokebattler (covers bosses LeekDuck only lists inside an event page)
    const raidCalendar = (liveRaidCalendar || []).map(r => {
        const base = findPokemonByName(String(r.name || '').replace(/^\s*(super\s+)?(mega|primal|shadow)\s+/i, ''));
        // Use the Pokédex spelling ("Ho Oh" -> "Ho-Oh") so it merges with the same boss from LeekDuck
        const name = base ? String(r.name || '').replace(new RegExp(base.name.replace(/[^a-z0-9]+/gi, '[^a-z0-9]*'), 'i'), base.name) : r.name;
        // Catch CP from the base Pokémon's stats (Megas / Primals / Shadows are caught as the base form)
        const baseCps = igCatchCps(String(r.name || '').replace(/^\s*(super\s+)?(mega|primal|shadow)\s+/i, ''), base);
        return { name, cp: baseCps.raidsL20 ? baseCps.raidsL20.max : null, cpB: baseCps.raidsWbL25 ? baseCps.raidsWbL25.max : null, tier: r.tier, start: r.start, end: r.end, species: base ? base.name : '',
            img: base ? getPokemonImageUrl(r.name, base, false) : '', types: igTypesFor(r.name, base) };
    });
    const sig = raidCalendar.map(r => r.name + r.start + r.end).join() + events.map(ev => `${ev.title}|${ev.start}|${ev.end}|${ev.pokemon.length}`).join('\n') + debuts.map(d => d.name + d.date).join();
    let hash = 0;
    for (let i = 0; i < sig.length; i++) hash = (hash * 31 + sig.charCodeAt(i)) | 0;

    runInfographic(`events:${st.mode}:${st.offset}:${new Date().toDateString()}:${hash}`,
        `events-infographic.html?embed=1&mode=${st.mode}&offset=${st.offset}`,
        frame => frame.contentWindow.postMessage({ source: 'pogo-site', type: 'events', events, debuts, raidCalendar, estFilters: typeof pbEstimatorFilters !== 'undefined' ? pbEstimatorFilters : {} }, location.origin));
};

// ---------- Single-event infographic (renders public/event-infographic.html, one poster per event type) ----------
const IG_SQUASH = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const IG_PREFIX = /^\s*(super\s+mega|mega|primal|shadow|dynamax|gigantamax|armored|clone)\s+/i;

// Raw data of a regional / Mega form ("Alolan Vulpix", "Mega Froslass"), or null for the normal form
function igFormEntry(name, base) {
    const raw = base && Array.isArray(rawPokedexData) ? rawPokedexData.find(r => String(r.dexNr) === String(base.id)) : null;
    if (!raw) return null;
    const want = IG_SQUASH(String(name || '').replace(/^\s*(super\s+(?=mega)|shadow\s+|dynamax\s+|gigantamax\s+)/i, ''));
    const src = /^(alolan|galarian|hisuian|paldean)/.test(want) ? raw.regionForms : /^(mega|primal)/.test(want) ? raw.megaEvolutions : null;
    return src ? Object.values(src).find(f => f && f.names && IG_SQUASH(f.names.English) === want) || null : null;
}

// Types of a regional / Mega form ("Alolan Vulpix" -> ice), otherwise the Pokédex entry's types
function igTypesFor(name, base) {
    if (!base) return [];
    const f = igFormEntry(name, base);
    const tn = t => t && t.names && t.names.English ? t.names.English.toLowerCase() : null;
    const ts = f ? [tn(f.primaryType), tn(f.secondaryType)].filter(Boolean) : [];
    return ts.length ? ts : base.types || [];
}

// Stats of the Pokémon you catch: regional forms have their own, Megas are caught as the normal form
function igCatchStats(name, base) {
    const f = /^\s*(shadow\s+|dynamax\s+)?(alolan|galarian|hisuian|paldean)\b/i.test(name || '') ? igFormEntry(name, base) : null;
    return f && f.stats ? { atk: f.stats.attack, def: f.stats.defense, sta: f.stats.stamina } : base && base.stats;
}
function igCatchCps(name, base) {
    if (!base) return {};
    const own = igCatchStats(name, base);
    return (own === base.stats && base.combatPower) || calculateClientSideCombatPower(own) || {};
}
// 100% IV CP at a level (wild Pokémon go up to level 30, or 35 with weather boost)
function igPerfectCp(stats, lvl) {
    const c = PVP_CPM.find(x => x.lvl === lvl);
    return stats && c ? Math.floor((stats.atk + 15) * Math.sqrt(stats.def + 15) * Math.sqrt(stats.sta + 15) * c.cpm * c.cpm / 10) : null;
}
const igIsLegendary = name => {
    const base = findPokemonByName(String(name || '').replace(IG_PREFIX, ''));
    const raw = base && Array.isArray(rawPokedexData) ? rawPokedexData.find(r => String(r.dexNr) === String(base.id)) : null;
    return Boolean(raw && raw.pokemonClass);
};
const igShinyArt = url => /\/official-artwork\/\d+\.png$/.test(url || '') ? url.replace('/official-artwork/', '/official-artwork/shiny/') : '';

function igPokemon(name, asset, extra = {}) {
    const base = findPokemonByName(String(name || '').replace(IG_PREFIX, '').replace(/\s*\((?:[^)]*(?:form|forme|core|cloak|style))\)\s*$/i, ''));
    if (!base) return asset ? { name, img: asset, types: [], ...extra } : null;
    // Armored / Clone / Dynamax look different from the regular artwork: prefer LeekDuck's icon for those
    const special = /^\s*(armored|clone|dynamax)\b/i.test(name) || /\(.*(core|cloak|style).*\)/i.test(name)
        || /\b(attire|costume|outfit|hat|cap|beanie|ribbon|wearing|holiday)\b/i.test(name);
    const art = special ? null : (getPokemonImageUrl(String(name).replace(/^\s*(shadow)\s+/i, ''), base, false) || base.img);
    const cps = igCatchCps(name, base);
    return {
        name, img: art || asset || base.img, fallback: asset || base.img, id: base.id,
        types: igTypesFor(name, base),
        cp: cps.raidsL20 ? cps.raidsL20.max : null, cpB: cps.raidsWbL25 ? cps.raidsWbL25.max : null,
        ...extra
    };
}

// Evolution line from this Pokémon forwards, one array per stage (branches share a stage), regional forms included
function igEvolution(name, base) {
    const raw = Array.isArray(rawPokedexData) ? rawPokedexData.find(r => String(r.dexNr) === String(base.id)) : null;
    if (!raw) return [];
    const isRegion = f => /^(alolan|galarian|hisuian|paldean)\b/i.test((f.names && f.names.English) || '');
    const node = (f, evo) => {
        const poke = pokemonDatabase.find(p => String(p.id) === String(f.dexNr));
        const nm = f.names.English;
        const img = getPokemonImageUrl(nm, poke, false) || (poke && poke.img) || '';
        return { name: nm, id: f.dexNr, img, shinyImg: igShinyArt(img), candy: evo ? evo.candies || null : null, item: evo && evo.item && evo.item.names ? evo.item.names.English : null, f };
    };
    const levels = [[node((isRegionalName(name) && igFormEntry(name, base)) || raw, null)]];
    const seen = new Set([levels[0][0].name]);
    while (levels.length < 4) {
        const next = [];
        levels[levels.length - 1].forEach(n => (n.f.evolutions || []).forEach(evo => {
            const r = rawPokedexData.find(x => x.id === evo.id);
            const t = r && (r.formId === evo.formId ? r : (r.regionForms && r.regionForms[evo.formId]) || r);
            if (!t || !t.names || (r.unreleased && !t.regionForms) || (isRegion(t) && !isRegion(n.f)) || seen.has(t.names.English)) return;
            seen.add(t.names.English);
            next.push(node({ dexNr: r.dexNr, ...t }, evo));
        }));
        if (!next.length) break;
        levels.push(next);
    }
    return levels.map(l => l.map(({ f, ...n }) => n));
}
function isRegionalName(name) { return /\b(alolan|galarian|hisuian|paldean)\b/i.test(name || ''); }

// Where the evolution line is good: best rank per PvP league and as raid attacker. Shadows are left out (you can't catch them here).
function igWorth(levels) {
    const nodes = levels.flat(), out = { pvp: [], pve: [] };
    PVP_LEAGUES.forEach(L => {
        let best = null;
        nodes.forEach(n => {
            const poke = pokemonDatabase.find(p => String(p.id) === String(n.id));
            if (!poke) return;
            getPvpEntriesFor({ ...poke, name: n.name }).forEach(e => {
                const r = !e.shadow && e[L.key];
                if (r && (!best || r[0] < best.rank)) best = { rank: r[0], name: n.name, img: n.img, stats: igCatchStats(n.name, poke) };
            });
        });
        if (best && best.rank <= 100) {
            const r1 = pvpRank1Ivs(best.stats, L.cpCap);
            out.pvp.push({ league: L.label, color: L.color, rank: best.rank, name: best.name, img: best.img, iv: r1 ? r1.iv : '' });
        }
    });
    const byType = new Map();
    const formTag = { Alola: 'alolan', Galarian: 'galarian', Hisuian: 'hisuian', Paldea: 'paldean' };
    nodes.forEach(n => ((pveRankingsData && pveRankingsData.species && pveRankingsData.species[String(n.id)]) || []).forEach(v => {
        const region = (n.name.toLowerCase().match(/^(alolan|galarian|hisuian|paldean)\b/) || [''])[0];
        if (v.shadow || (formTag[v.form] || '') !== region) return;
        (v.t || []).forEach(t => {
            const cur = byType.get(t[0]);
            if (t[1] <= 30 && (!cur || t[1] < cur.rank)) byType.set(t[0], { type: t[0], rank: t[1], name: v.mega ? v.name : n.name, img: v.mega ? getPokemonImageUrl(v.name, pokemonDatabase.find(p => String(p.id) === String(n.id)), false) || n.img : n.img });
        });
    }));
    out.pve = [...byType.values()].sort((a, b) => a.rank - b.rank).slice(0, 3);
    return out;
}

// ---------- Raid counters for the event poster (Pokebattler, same settings as the raid infographic) ----------
const IG_HIDDEN_FORMS = /^(NORMAL|STANDARD|ORDINARY|INCARNATE|ALTERED|LAND|ARIA|RED_STRIPED|OVERCAST|PLANT|WEST|SPRING|HERO|AMPED)$/;
function igFromPokebattler(id) {
    let s = String(id || '').replace(/^DYNAMAX_/, ''), pre = '';
    const take = (re, fn) => { const m = s.match(re); if (m) { s = s.replace(re, ''); fn(m); } };
    take(/_SHADOW_FORM$/, () => { pre = 'Shadow '; });
    take(/_GIGANTAMAX$/, () => { pre += 'Gigantamax '; });
    let suf = '';
    take(/_(MEGA|PRIMAL)(?:_([XYZ]))?$/, m => { pre += m[1] === 'PRIMAL' ? 'Primal ' : 'Mega '; suf = m[2] ? ' ' + m[2] : ''; });
    s = s.replace(/_FORM$/, '');
    take(/_(ALOLA|GALARIAN|GALAR|HISUIAN|HISUI|PALDEAN|PALDEA)(?=_|$)/, m => { pre += { A: 'Alolan ', G: 'Galarian ', H: 'Hisuian ', P: 'Paldean ' }[m[1][0]]; });
    const sq = IG_SQUASH(s);
    const base = pokemonDatabase.reduce((b, p) => { const n = IG_SQUASH(p.name); return n && sq.startsWith(n) && (!b || n.length > IG_SQUASH(b.name).length) ? p : b; }, null);
    if (!base) return null;
    const parts = s.split('_');
    let head = '';
    while (parts.length && head !== IG_SQUASH(base.name)) head += IG_SQUASH(parts.shift());
    const form = parts.join('_');
    const formName = form && !IG_HIDDEN_FORMS.test(form) ? form.toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) : '';
    const name = pre + base.name + suf;
    return { name: formName ? `${name} (${formName})` : name, key: base.id + pre + formName, id: base.id,
        img: getPokemonImageUrl(formName ? `${formName} ${base.name}` : name.replace(/^Shadow /, ''), base, false) || base.img };
}

async function igLoadCounters(boss, isMax, exact = null, limit = 6) {
    const f = typeof pbEstimatorFilters !== 'undefined' ? pbEstimatorFilters : {};
    const id = exact ? exact.id : isMax ? buildPokebattlerMaxUrl(boss.name).split('/').pop().replace(/^DYNAMAX_/, '').replace(/^(ALOLAN|GALARIAN|HISUIAN|PALDEAN)_(.+)$/, (m, r, n) => `${n}_${{ A: 'ALOLA', G: 'GALARIAN', H: 'HISUIAN', P: 'PALDEA' }[r[0]]}_FORM`)
        : buildPokebattlerRaidUrl(boss.name, boss.tier).split('/').pop();
    const tier = exact ? exact.tier : isMax ? (/gigantamax/i.test(boss.name) ? 'RAID_LEVEL_6_MAX' : igIsLegendary(boss.name) ? 'RAID_LEVEL_5_MAX' : 'RAID_LEVEL_1_MAX')
        : boss.tier === 'mega' ? (boss.superMega ? 'RAID_LEVEL_4_MEGA_ENHANCED' : 'RAID_LEVEL_MEGA') : boss.tier === 'shadow' ? 'RAID_LEVEL_5_SHADOW' : /^[13]$/.test(boss.tier) ? `RAID_LEVEL_${boss.tier}` : 'RAID_LEVEL_5';
    const url = `https://fight.pokebattler.com/raids/defenders/${id}/levels/${tier}/attackers/levels/40/strategies/CINEMATIC_ATTACK_WHEN_POSSIBLE/DEFENSE_RANDOM_MC`
        + `?sort=ESTIMATOR&weatherCondition=NO_WEATHER&dodgeStrategy=DODGE_REACTION_TIME&aggregation=AVERAGE&numParty=1&attackerTypes=POKEMON_TYPE_ALL`
        + `&includeLegendary=${!!f.legendary}&includeShadow=${!!f.shadow}&includeMegas=${!isMax && !!f.mega}`;
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 9000);
    try {
        const res = await fetch(url, { signal: ctl.signal });
        if (!res.ok) return;
        const d = await res.json();
        const defs = d.attackers && d.attackers[0] && d.attackers[0].randomMove && d.attackers[0].randomMove.defenders;
        const move = m => { const k = String(m || '').replace(/_FAST$/, ''); return k && !/NONE$/.test(k) ? { name: pvpMoveName(k).replace(/ Plus$/, '+'), type: igMoveType(pvpMoveName(k)) || igMoveType(pvpMoveName(k).replace(/ Plus$/, '')) } : null; };
        const seen = new Set(), list = [];
        (defs || []).map(x => {
            const best = (x.byMove || []).reduce((a, b) => ((b.result && b.result.estimator) || 1e9) < ((a.result && a.result.estimator) || 1e9) ? b : a, (x.byMove || [])[0] || {});
            return { x, best, est: (x.total && x.total.estimator) || (best.result && best.result.estimator) };
        }).filter(o => o.est).sort((a, b) => a.est - b.est).forEach(o => {
            const p = igFromPokebattler(o.x.pokemonId);
            if (!p || seen.has(p.key)) return;
            const r = rawPokedexData.find(q => String(q.dexNr) === String(p.id));
            if (!f.legendary && r && r.pokemonClass) return; // Pokebattler ignores the flag for Max Battles
            seen.add(p.key);
            list.push({ name: p.name, img: p.img, moves: [move(o.best.move1), move(o.best.move2)].filter(Boolean) });
            if (list.length === 1 && !isMax) boss.est = o.est;
        });
        boss.counters = list.slice(0, limit);
        if (exact) { // the attacks the boss may have
            const pool = ((d.attackers && d.attackers[0] && d.attackers[0].byMove) || []).flatMap(m => [m.move1, m.move2]);
            boss.attacks = [...new Set(pool)].map(move).filter(Boolean);
        }
    } catch (e) { /* the poster still shows the weaknesses */ } finally { clearTimeout(timer); }
}

const igMoveTypes = new Map(); // every attack in the Pokédex data: squashed name -> type
function igMoveType(moveName) {
    if (!igMoveTypes.size && Array.isArray(rawPokedexData)) {
        rawPokedexData.forEach(r => [r, ...Object.values(r.regionForms || {})].forEach(f => ['quickMoves', 'cinematicMoves', 'eliteQuickMoves', 'eliteCinematicMoves']
            .forEach(k => Object.values((f && f[k]) || {}).forEach(m => {
                if (m && m.names && m.type && m.type.type) igMoveTypes.set(IG_SQUASH(m.names.English), m.type.type.replace('POKEMON_TYPE_', '').toLowerCase());
            }))));
    }
    const want = IG_SQUASH(moveName);
    if (igMoveTypes.has(want)) return igMoveTypes.get(want);
    const hit = Object.values((pvpRankingsData && pvpRankingsData.moves) || {}).find(m => Array.isArray(m) && IG_SQUASH(m[0]) === want);
    return hit ? hit[1] : null;
}

// GO Battle League week: "Ultra League: Mega Edition and Holiday Cup: Great League Edition | Season" -> its leagues,
// with the cup rules from the season data and the best Pokémon that are allowed in
function igLeagues(title) {
    const names = String(title || '').split('|')[0].split(/,\s*(?:and\s+)?|\s+and\s+/).map(x => x.trim()).filter(x => /\b(league|cup)\b/i.test(x));
    return names.map(full => {
        const rule = getPvpCupRule(rawPvpSeason || {}, full), cup = /\bcup\b/i.test(full);
        const capText = (rule.match(/([\d,]+) CP limit/) || [])[1];
        const L = PVP_LEAGUES.find(x => capText ? x.cpCap === Number(capText.replace(/\D/g, '')) : full.toLowerCase().includes(x.key + ' league')) || (cup ? PVP_LEAGUES[0] : null);
        const out = { name: full.replace(/:\s*(great|ultra|master) league edition/i, '').replace(/:\s*mega edition/i, ''), league: L ? L.label : '', color: L ? L.color : '#34d399',
            cap: capText || (L && L.cpCap ? L.cpCap.toLocaleString('en-US') : ''), mega: /mega edition/i.test(full) || /mega-evolved pok.mon are allowed/i.test(rule),
            cup, only: [], ban: [], notes: [], picks: [] };
        const typesIn = x => (x.match(/[A-Z][a-z]+(?=-)/g) || []).map(t => t.toLowerCase());
        const banned = new Set();
        rule.split(/\.\s+|\.$/).filter(Boolean).forEach(x => {
            if (/CP limit|mega-evolved/i.test(x)) return;
            if (/types allowed/i.test(x)) out.only = typesIn(x);
            else if (/types are banned/i.test(x)) out.ban = typesIn(x);
            else if (/are banned|is banned/i.test(x)) x.replace(/\s+(are|is) banned.*/i, '').split(/,\s*(?:and\s+)?|\s+and\s+/).forEach(n => banned.add(IG_SQUASH(n)));
            else out.notes.push(x.trim());
        });
        if (banned.size) out.notes.push(`${banned.size} Pokémon banned`);
        if (!L || !pvpRankingsData || !pvpRankingsData.species || out.notes.some(n => /color/i.test(n))) return out; // a colour can't be checked
        const pool = [];
        Object.entries(pvpRankingsData.species).forEach(([dex, list]) => list.forEach(e => { if (!e.shadow && e[L.key]) pool.push({ dex, e, rank: e[L.key][0] }); }));
        pool.sort((a, b) => a.rank - b.rank);
        for (const { dex, e, rank } of pool) {
            if (out.picks.length >= 6) break;
            const base = pokemonDatabase.find(x => String(x.id) === dex);
            if (!base) continue;
            const name = e.name.replace(/^(.+?) \((Alolan|Galarian|Hisuian|Paldean)\)$/, '$2 $1'), types = igTypesFor(name, base);
            if (out.only.length && !types.some(t => out.only.includes(t)) || types.some(t => out.ban.includes(t)) || banned.has(IG_SQUASH(name)) || banned.has(IG_SQUASH(base.name))) continue;
            const pk = igPokemon(name, '') || {};
            out.picks.push({ name, rank, types, img: pk.img || base.img, fallback: base.img });
        }
        return out;
    });
}

function buildEventInfographicData(ev) {
    const ctx = getEventContext(ev);
    const d = ev.details || {};
    const start = isTbaDate(ev.start) ? null : new Date(ev.start);
    const end = isTbaDate(ev.end) ? null : new Date(ev.end);
    const hm = x => x.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    const dmy = x => x.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
    const hours = start && end ? (end - start) / 3600000 : 0;
    let dateText = start ? dmy(start) : 'Date TBA', time = '';
    if (start && end) {
        if (start.toDateString() === end.toDateString()) time = `${hm(start)} – ${hm(end)}`;
        else if (hours <= 48.05) { dateText = `${dmy(start)} – ${dmy(end)}`; time = `${hm(start)} – ${hm(end)}`; }
        else dateText = `${dmy(start)} – ${dmy(end)}`;
    }

    // Featured Pokémon (scraped spawns / raid bosses / title), with shiny / rare / egg flags from the event page
    const meta = new Map();
    (d.spawns || []).forEach(s => meta.set(IG_SQUASH(s.name), s));
    (d.raids || []).forEach(s => { if (!meta.has(IG_SQUASH(s.name))) meta.set(IG_SQUASH(s.name), s); });
    const eggs = new Map((d.eggs || []).map(e => [IG_SQUASH(e.name), e.egg]));
    const featured = getEventFeaturedPokemonList(ev).map(p => {
        const m = meta.get(IG_SQUASH(p.name)) || meta.get(IG_SQUASH(String(p.name).replace(/\s*\((.+)\)$/, ' $1'))) || {};
        const base = pokemonDatabase.find(x => String(x.id) === String(p.id));
        const cps = igCatchCps(p.name, base);
        return {
            name: p.name, img: p.img, shinyImg: igShinyArt(p.img), fallback: m.asset_url || '', id: p.id, day: p.day || 0,
            types: igTypesFor(p.name, base), shiny: Boolean(m.shiny_available), rare: Boolean(m.rare),
            egg: eggs.get(IG_SQUASH(p.name)) || '', rumorTag: p.rumorTag || null,
            cp: cps.raidsL20 ? cps.raidsL20.max : null, cpB: cps.raidsWbL25 ? cps.raidsWbL25.max : null
        };
    });
    const isMax = /max (battle|monday)/i.test(ctx.typeLabel);
    // "Lugia in 5-star Raid Battles", "Mega Glalie in Mega Raids": a week of raids
    const rotation = (String(ev.title || '').match(/\bin (\d-star raid|mega raid|shadow raid)/i) || [])[1];
    const leagues = /\bgbl-|battle-league/i.test(`${ev.url || ''} ${ev.category || ''}`) || /\b(great|ultra|master) league\b/i.test(ev.title || '') ? igLeagues(ev.title) : [];
    const kind = leagues.length ? 'GO Battle League' : rotation ? (/mega/i.test(rotation) ? 'Mega Raids' : /shadow/i.test(rotation) ? 'Shadow Raids' : `${rotation[0]}-Star Raids`) : ctx.typeLabel;
    const isRaidy = isMax || /raid/i.test(kind);
    const sched = d.schedule || [];
    let days;
    if (sched.length > 1 && featured.some(p => p.day)) {
        days = sched.map((r, i) => ({
            label: (r.date || '').replace(/,\s*\d{4}$/, ''), time: r.time || '',
            pokemon: featured.filter(p => !p.day || p.day === i + 1)
        }));
    } else {
        // raid events: shown as bosses; no spawn list on the page: the bosses are all there is
        const onlyRaids = (d.raids || []).length && !(d.spawns || []).length && !(d.features || []).length;
        days = [{ label: '', time: '', pokemon: isRaidy || onlyRaids || leagues.length ? [] : featured }];
    }

    // Raid bosses with tiers (Raid Hour / Raid Day / events with raids)
    const megaDay = /mega raid day/i.test(ev.title || '');
    const bossName = n => {
        if (/shadow/i.test(rotation || '') && !/^shadow\b/i.test(n)) return `Shadow ${n}`;
        const base = megaDay && !/^\s*(super\s+)?mega\b/i.test(n) ? findPokemonByName(n) : null;
        return base && igFormEntry(`Mega ${base.name}`, base) ? `Mega ${base.name}` : n;
    };
    const raids = (d.raids || []).slice(0, 12).map(r => {
        const name = bossName(r.name);
        const b = igPokemon(name, r.asset_url, {
            tier: /mega|primal/i.test(name) ? 'mega' : /shadow/i.test(name) ? 'shadow' : String(r.tier || (rotation && /^\d/.test(rotation) ? rotation[0] : igIsLegendary(name) || (d.raids || []).length === 1 ? '5' : '')).toLowerCase(),
            shiny: Boolean(r.shiny_available), superMega: /super mega/i.test(ev.title || '')
        });
        const base = b && findPokemonByName(String(name).replace(IG_PREFIX, ''));
        // the shiny you catch: the normal form for Megas
        if (b) b.shinyImg = igShinyArt(/^(super\s+)?(mega|primal)\b/i.test(name) && base ? base.img : b.img);
        return b;
    }).filter(Boolean);
    // Raid events without scraped bosses: the featured Pokémon are the bosses
    if (isRaidy && !raids.length) featured.forEach(p => raids.push({ ...p, tier: isMax ? 'max' : /mega/i.test(p.name) ? 'mega' : '5' }));

    const moves = (d.moves || []).slice(0, 15).map(m => {
        const pk = igPokemon(m.pokemon, '') || {};
        return { pokemon: m.pokemon, from: m.from || '', move: m.move, kind: m.kind || '', until: m.until || '', img: pk.img || '', fallback: pk.fallback || '', moveType: igMoveType(m.move) };
    });

    // Recommended Megas per day (same ranking as the event popup)
    const megas = days.map(g => {
        const pokes = (g.pokemon.length ? g.pokemon : raids).map(p => {
            const base = pokemonDatabase.find(x => String(x.id) === String(p.id));
            return base ? { ...base, types: igTypesFor(String(p.name).replace(IG_PREFIX, ''), base) } : null; // the form you catch
        }).filter(Boolean);
        const { pokes: uniq, scored } = scoreEventMegas(pokes);
        return { label: g.label, list: scored.slice(0, 3).map(m => ({ name: m.name, img: m.img, types: m.types, boosts: m.matched.length, total: uniq.length, lvl4: m.lvl4, owned: m.owned })) };
    }).filter(g => g.list.length);

    // Events about one Pokémon: its evolution line, 100% IV CP and where the line is good
    const star = days.length === 1 && days[0].pokemon.length === 1 ? days[0].pokemon[0] : !days.some(g => g.pokemon.length) && raids.length === 1 ? raids[0] : null;
    const starBase = star ? pokemonDatabase.find(x => String(x.id) === String(star.id)) : null;
    let evo = [], worth = null, cp = null;
    if (starBase) {
        const caught = String(star.name).replace(IG_PREFIX, '');
        evo = igEvolution(caught, starBase);
        worth = igWorth(evo);
        const st = igCatchStats(caught, starBase);
        cp = isRaidy ? { a: ['Level 20', igPerfectCp(st, 20)], b: ['Level 25', igPerfectCp(st, 25)] }
            : /hatch/i.test(ctx.typeLabel) ? { a: ['Hatched · Level 20', igPerfectCp(st, 20)], b: null }
            : { a: ['Wild · Level 30', igPerfectCp(st, 30)], b: ['Level 35', igPerfectCp(st, 35)] };
    }

    const bonuses = (d.bonusItems && d.bonusItems.length ? d.bonusItems : (d.bonuses || []).map(t => ({ text: t, icon: '' })));
    // "Dynamax Magikarp during Max Monday" -> "Magikarp Max Monday", "Tornadus (Therian Forme), ..." -> "Tornadus, ..."
    const makeup = /\[\s*makeup\s*\]/i.test(ev.title || '');
    const headline = String(ev.title || '').replace(/\[\s*makeup\s*\]\s*/i, '').replace(/\s+20\d\d\b/g, '')
        .replace(/^dynamax\s+(.+?)\s+during\s+max monday/i, '$1 Max Monday').replace(/\s*\([^)]*form[es]*\)/gi, '').replace(/,? and /g, ' & ').trim();
    const longDay = x => x.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    if (start && end && start.toDateString() === end.toDateString()) dateText = longDay(start);

    return {
        title: ev.title, headline: leagues.length ? 'GO Battle League' : headline, kind, leagues, season: leagues.length ? (String(ev.title).split('|')[1] || '').trim() : '', color: ctx.badgeColor, loc: getEventLocation(ev),
        dateText, time: days.length > 1 ? '' : time, banner: ev.banner || '',
        description: (d.description || [])[0] || ev.desc || '',
        spotlightBonus: ev.bonus || null,
        days, raids, moves, megas, evo, worth, cp, isMax, makeup, isLocal: !/z$|[+-]\d\d:?\d\d$/i.test(String(ev.start || '')),
        bonuses, ticketBonuses: d.ticketBonuses || [], ticketPrice: d.ticketPrice || '', bonusNotes: d.bonusNotes || [],
        research: d.research || []
    };
}

// The pop-up with its spinner, before there is anything to show. Returns the number of this request:
// a slow one must not come back after the pop-up was closed or another poster was asked for
let igRequest = 0;
function igShowLoading() {
    if (infographicFrame) { infographicFrame.remove(); infographicFrame = null; }
    const modal = ensureInfographicModal(), loading = modal.querySelector('.infographic-loading');
    modal.querySelector('.infographic-controls').classList.add('hidden');
    modal.querySelector('.infographic-img').classList.add('hidden');
    loading.classList.remove('hidden', 'error');
    loading.querySelector('i').className = 'fa-solid fa-spinner fa-spin';
    modal.querySelector('.infographic-status').textContent = 'Loading data…';
    modal.querySelectorAll('.infographic-download').forEach(b => b.classList.add('disabled'));
    modal.classList.remove('hidden');
    return ++igRequest;
}

// Posters of whole lists: today's wild spawns, the Egg pools and the Team GO Rocket line-ups
function igListData(kind) {
    if (kind === 'spawns') {
        const seen = new Set(), list = [];
        liveSpawns.forEach(s => {
            if (!s.pokemon || seen.has(s.key)) return;
            seen.add(s.key);
            const rate = liveSpawns.reduce((n, x) => n + (x.key === s.key ? x.spawnRate || 0 : 0), 0);
            list.push({ name: s.name, img: s.formImg || s.pokemon.img, types: s.types || [], shiny: s.shiny, rate });
        });
        list.sort((a, b) => b.rate - a.rate);
        return list.length ? { list: list.slice(0, 38), megas: scoreSpawnMegas().slice(0, 6).map(m => ({ name: m.name, img: m.img, types: m.boostTypes, share: m.share })) } : null;
    }
    if (kind === 'eggs') {
        const POOLS = [['1km', 1], ['2km', 2], ['5km', 5], ['7km', 7, 'Friend Gifts'], ['10km', 10], ['12km', 12, 'Rocket Leaders'], ['adventure5km', 5, 'Adventure Sync'], ['adventure10km', 10, 'Adventure Sync'], ['route', 7, 'Route Gift']];
        const groups = POOLS.map(([id, km, note]) => {
            const list = liveEggs.filter(e => e.eggT === id)
                .map(e => ({ ...igPokemon(e.name), shiny: Boolean(e.shiny), cp: e.cp && e.cp.normal ? e.cp.normal.max : null, rarity: Number(e.rarity) || 1 }))
                .sort((a, b) => a.rarity - b.rarity);
            return { km, note: note || '', list, mixed: new Set(list.map(x => x.rarity)).size > 1 };
        }).filter(g => g.list.length);
        return groups.length ? { groups } : null;
    }
    const slots = r => (r.lineups || []).map(s => ({ catch: Boolean(s.encounter), list: (s.pokemons || []).map(p => igPokemon(p.name, p.image)).filter(Boolean) }));
    const rows = (Array.isArray(rawRocketLineups) ? rawRocketLineups : []).filter(r => r && r.name);
    const isGrunt = r => /grunt/i.test(r.name);
    const leaders = rows.filter(r => !isGrunt(r)).map(r => ({ name: r.name, title: r.title || '', img: r.photo, slots: slots(r) }));
    const grunts = rows.filter(isGrunt).map(r => {
        const m = r.name.replace(/\u00a0/g, ' ').match(/^(?:(\w+)-type )?(Decoy )?(Male|Female)? ?Grunt/i) || [];
        return { type: m[1] ? m[1].toLowerCase() : null, name: m[1] || (m[2] ? 'Decoy' : 'Mixed'), who: m[3] || '', quote: r.quote || '', slots: slots(r) };
    });
    return rows.length ? { leaders, grunts } : null;
}

window.openListInfographic = function (kind) {
    igShowLoading();
    const data = igListData(kind);
    if (!data) {
        const loading = ensureInfographicModal().querySelector('.infographic-loading');
        loading.classList.add('error');
        loading.querySelector('i').className = 'fa-solid fa-triangle-exclamation';
        loading.querySelector('.infographic-status').textContent = 'There is no data for this right now.';
        igNative('error', 'There is no data for this right now.');
        return;
    }
    const sig = JSON.stringify(data);
    let hash = 0;
    for (let i = 0; i < sig.length; i++) hash = (hash * 31 + sig.charCodeAt(i)) | 0;
    runInfographic(`list:${kind}:${new Date().toDateString()}:${hash}`, 'list-infographic.html?embed=1',
        frame => frame.contentWindow.postMessage({ source: 'pogo-site', type: 'list', kind, data }, location.origin));
};

function showEventPoster(event, key) {
    const sig = JSON.stringify(event);
    let hash = 0;
    for (let i = 0; i < sig.length; i++) hash = (hash * 31 + sig.charCodeAt(i)) | 0;
    const estFilters = typeof pbEstimatorFilters !== 'undefined' ? pbEstimatorFilters : {};
    runInfographic(`event:${key}:${hash}`, 'event-infographic.html?embed=1',
        async frame => {
            const isRaidy = event.isMax || /raid/i.test(event.kind);
            if (isRaidy && !event.guide && event.raids.length <= 4) await Promise.all(event.raids.map(b => igLoadCounters(b, event.isMax)));
            if (frame.contentWindow) frame.contentWindow.postMessage({ source: 'pogo-site', type: 'event', event, estFilters }, location.origin);
        });
}

// Raid / Max Battle card: the same poster as an event about one boss, with more counters. false: could not be made
async function openBossInfographic(tab, id) {
    const isMax = tab === 'max', bare = String(id || '').replace(/^DYNAMAX_/, '');
    const request = igShowLoading();
    const same = url => String(url || '').split('/').pop().replace(/^DYNAMAX_/, '') === bare;
    const entry = (isMax ? liveMaxBattles : [...liveRaids, ...allRaidBosses]).find(r => r && same(r.pokebattlerUrl));
    const pb = igFromPokebattler(bare);
    if (!entry || !pb) return false;
    const now = Date.now(), cal = isMax ? null : (liveRaidCalendar || []).filter(r => r.pokemonId === bare && new Date(r.end) > now).sort((a, b) => new Date(a.start) - new Date(b.start))[0];
    const t = String(entry.tier || ''), n = (t.match(/(\d)/) || [])[1] || (isMax ? '1' : '5');
    const tier = cal ? cal.tier : isMax ? `RAID_LEVEL_${n}_MAX` : /mega|primal/i.test(t) ? 'RAID_LEVEL_MEGA' : `RAID_LEVEL_${n}${/shadow/i.test(t) ? '_SHADOW' : ''}`;
    const gmax = /GIGANTAMAX|ETERNAMAX/.test(bare);
    const name = isMax ? (gmax ? pb.name : `Dynamax ${pb.name}`) : pb.name;
    const kind = isMax ? (gmax ? 'Gigantamax Battle' : 'Max Battle') : /MEGA/.test(tier) ? 'Mega Raid' : `${/SHADOW/.test(tier) ? 'Shadow ' : ''}${n}-Star Raid`;

    const event = buildEventInfographicData({
        title: `${name} ${isMax ? 'Max Battle Day' : 'Raid Day'}`, start: 'TBA', end: 'TBA', key: `boss:${bare}`,
        details: { raids: [{ name, tier: n, asset_url: entry.image || entry.img || '', shiny_available: Boolean(entry.canBeShiny || entry.shiny) }] }
    });
    const boss = event.raids[0];
    if (!boss) return false;
    boss.name = isMax && !gmax ? pb.name : name;
    if (!event.isMax) boss.label = `${kind} boss`;
    await igLoadCounters(boss, isMax, { id: bare, tier }, 18);
    if (request !== igRequest || ensureInfographicModal().classList.contains('hidden')) return true;
    if (!boss.counters || !boss.counters.length) return false;
    const day = v => new Date(v).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
    const from = cal && cal.start, to = cal ? cal.end : entry.endDate;
    Object.assign(event, { headline: boss.name, kind, guide: true, makeup: false, time: '',
        dateText: from && new Date(from) > now ? `${day(from)} – ${day(to)}` : to && !isTbaDate(to) ? `Until ${day(to)}` : `Updated ${day(now)}` });
    showEventPoster(event, `boss:${bare}`);
    return true;
}

window.openEventInfographic = function (ev) {
    if (!ev) return;
    const modal = ensureInfographicModal();
    modal.querySelector('.infographic-controls').classList.add('hidden');
    const event = buildEventInfographicData(ev);
    showEventPoster(event, ev.key || ev.title);
};

// ---------- PvP tab (PvPoke rankings, pvpRankings.json from the scraper) ----------
// CP multipliers, levels 1..50 in half steps
const PVP_CPM = (() => {
    const L = [0.094,0.16639787,0.21573247,0.25572005,0.29024988,0.3210876,0.34921268,0.3752356,0.39956728,0.4225,0.44310755,0.4627984,0.48168495,0.49985844,0.51739395,0.5343543,0.5507927,0.5667545,0.5822789,0.5974,0.6121573,0.6265671,0.64065295,0.65443563,0.667934,0.6811649,0.69414365,0.7068842,0.7193991,0.7317,0.7377695,0.74378943,0.74976104,0.7556855,0.76156384,0.76739717,0.7731865,0.77893275,0.784637,0.7903,0.7953,0.8003,0.8053,0.8103,0.8153,0.8203,0.8253,0.8303,0.8353,0.8403];
    const out = [];
    L.forEach((c, i) => {
        out.push({ lvl: i + 1, cpm: c });
        if (i + 1 < L.length) out.push({ lvl: i + 1.5, cpm: i + 1 < 40 ? Math.sqrt((c * c + L[i + 1] * L[i + 1]) / 2) : (c + L[i + 1]) / 2 });
    });
    return out;
})();
// Rank-1 (highest stat product) IVs under a CP cap, up to level 50
function pvpRank1Ivs(stats, cap) {
    if (!stats) return null;
    const cpOf = (a, d, s, m) => Math.max(10, Math.floor((stats.atk + a) * Math.sqrt(stats.def + d) * Math.sqrt(stats.sta + s) * m * m / 10));
    if (!cap) return { iv: '15/15/15', lvl: 50, cp: cpOf(15, 15, 15, 0.8403) };
    let best = null;
    for (let a = 0; a < 16; a++) for (let d = 0; d < 16; d++) for (let s = 0; s < 16; s++) {
        let lo = 0, hi = PVP_CPM.length - 1, k = -1;
        while (lo <= hi) { const mid = (lo + hi) >> 1; if (cpOf(a, d, s, PVP_CPM[mid].cpm) <= cap) { k = mid; lo = mid + 1; } else hi = mid - 1; }
        if (k < 0) continue;
        const m = PVP_CPM[k].cpm;
        const sp = (stats.atk + a) * m * (stats.def + d) * m * Math.floor((stats.sta + s) * m);
        if (!best || sp > best.sp) best = { sp, iv: `${a}/${d}/${s}`, lvl: PVP_CPM[k].lvl, cp: cpOf(a, d, s, m) };
    }
    return best && { iv: best.iv, lvl: best.lvl, cp: best.cp };
}
const PVP_LEAGUES = [
    { key: 'great', label: 'Great League', short: 'GL', cap: '1,500 CP', cpCap: 1500, color: '#3b82f6' },
    { key: 'ultra', label: 'Ultra League', short: 'UL', cap: '2,500 CP', cpCap: 2500, color: '#eab308' },
    { key: 'master', label: 'Master League', short: 'ML', cap: 'No CP cap', color: '#a855f7' }
];
const PVP_REGIONAL_TAGS = ['alolan', 'galarian', 'hisuian', 'paldean'];

// PvPoke entries (normal, shadow, other formes) for the Pokémon / regional form shown in the modal
function getPvpEntriesFor(poke) {
    if (!pvpRankingsData || !pvpRankingsData.species || !poke) return [];
    const all = pvpRankingsData.species[String(poke.id)] || [];
    const nameLower = (poke.name || '').toLowerCase();
    const tag = PVP_REGIONAL_TAGS.find(t => nameLower.includes(t) || nameLower.includes(t.replace(/an$/, 'a')));
    const filtered = tag
        ? all.filter(e => e.id.includes(tag))
        : all.filter(e => !PVP_REGIONAL_TAGS.some(t => e.id.includes(t)));
    return filtered.length ? filtered : all;
}

function pvpMoveName(id) {
    const m = pvpRankingsData && pvpRankingsData.moves && pvpRankingsData.moves[id];
    return m ? m[0] : String(id || '').replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
}
function pvpMoveType(id) {
    const m = pvpRankingsData && pvpRankingsData.moves && pvpRankingsData.moves[id];
    return m ? m[1] : 'normal';
}

let currentRankingsMode = 'pvp'; // 'pvp' or 'pve' in the modal's Rankings tab

// Rankings tab: PvP (PvPoke leagues) / PvE (raid attacker rank per type) toggle
function loadPvpTab(poke) {
    const container = document.getElementById('pvp-rankings');
    if (!container) return;
    const btns = document.querySelectorAll('.rank-mode-btn');
    btns.forEach(btn => {
        btn.classList.toggle('active', btn.dataset.mode === currentRankingsMode);
        btn.onclick = () => {
            currentRankingsMode = btn.dataset.mode;
            btns.forEach(b => b.classList.toggle('active', b.dataset.mode === currentRankingsMode));
            loadPvpTab(poke);
        };
    });
    if (currentRankingsMode === 'pve') renderPveRankings(poke, container);
    else renderPvpRankings(poke, container);
}

// Raid attacker variants (normal, shadow, megas, other formes) for the Pokémon / regional form shown
function getPveEntriesFor(poke) {
    if (!pveRankingsData || !pveRankingsData.species || !poke) return [];
    const all = pveRankingsData.species[String(poke.id)] || [];
    const formTag = f => ({ Alola: 'alolan', Galarian: 'galarian', Hisuian: 'hisuian', Paldea: 'paldean' })[f] || '';
    const want = PVP_REGIONAL_TAGS.find(t => (poke.name || '').toLowerCase().includes(t)) || '';
    const filtered = all.filter(v => formTag(v.form) === want);
    return (filtered.length ? filtered : all).slice().sort((x, y) => (x.t[0] ? x.t[0][1] : 1e9) - (y.t[0] ? y.t[0][1] : 1e9));
}

function renderPveRankings(poke, container) {
    if (!pveRankingsData || !pveRankingsData.species) {
        container.innerHTML = `<p style="color: var(--text-secondary); text-align: center; padding: 2rem 0;">Raid attacker rankings are not available yet.</p>`;
        return;
    }
    const entries = getPveEntriesFor(poke);
    if (!entries.length) {
        container.innerHTML = `<p style="color: var(--text-secondary); text-align: center; padding: 2rem 0;">${poke.name} isn't ranked as a raid attacker.</p>`;
        return;
    }
    const totals = pveRankingsData.types || {};
    container.innerHTML = entries.map(v => {
        const tags = (v.mega ? '<span class="pvp-shadow-tag pve-mega-tag">Mega</span>' : '') + (v.shadow ? '<span class="pvp-shadow-tag">Shadow</span>' : '');
        // best type always; other types only if genuinely good (mixed movesets create noisy off-types)
        const rows = (v.t || []).filter((r, i) => i === 0 || r[1] <= 150);
        const cards = rows.map(([type, rank, edps, fast, charged, elite, fastType, chargedType]) => {
            const tier = rank <= 10 ? 'top' : rank <= 50 ? 'good' : '';
            return `<div class="pvp-league ${tier}" style="--lc: var(--type-${type});">
                <div class="pvp-league-name">${type} attacker<span>of ${totals[type] || '?'}</span></div>
                <div class="pvp-rank">#${rank}</div>
                <div class="pvp-sub">${edps} eDPS</div>
                <div class="pvp-moves">
                    <span class="type-badge type-${fastType || type}" title="Fast move">${fast}${elite & 1 ? ' ★' : ''}</span>
                    <span class="type-badge type-${chargedType || type}" title="Charged move">${charged}${elite & 2 ? ' ★' : ''}</span>
                </div>
            </div>`;
        }).join('');
        return `<div class="pvp-entry">
            <div class="pvp-entry-title">${tags}${v.name}</div>
            <div class="pvp-leagues pve-types">${cards}</div>
        </div>`;
    }).join('') + `<p class="pvp-source">Raid attacker rank per type among all Pokémon (incl. Mega & Shadow) · level 40 · DialgaDex method · ★ elite move</p>`;
}

function renderPvpRankings(poke, container) {
    if (!pvpRankingsData || !pvpRankingsData.species) {
        container.innerHTML = `<p style="color: var(--text-secondary); text-align: center; padding: 2rem 0;">PvP rankings are not available yet.</p>`;
        return;
    }
    const entries = getPvpEntriesFor(poke);
    if (!entries.length) {
        container.innerHTML = `<p style="color: var(--text-secondary); text-align: center; padding: 2rem 0;">${poke.name} isn't ranked in any league.</p>`;
        return;
    }
    const leagues = pvpRankingsData.leagues || {};
    container.innerHTML = entries.map(e => {
        const cols = PVP_LEAGUES.map(L => {
            const r = e[L.key];
            const total = leagues[L.key] ? leagues[L.key].total : null;
            if (!r) {
                return `<div class="pvp-league unranked" style="--lc: ${L.color};">
                    <div class="pvp-league-name">${L.label}<span>${L.cap}</span></div>
                    <div class="pvp-rank">—</div>
                    <div class="pvp-sub">Not ranked</div>
                </div>`;
            }
            const [rank, score, moveset] = r;
            const tier = rank <= 25 ? 'top' : rank <= 100 ? 'good' : '';
            return `<div class="pvp-league ${tier}" style="--lc: ${L.color};">
                <div class="pvp-league-name">${L.label}<span>${L.cap}</span></div>
                <div class="pvp-rank">#${rank}</div>
                <div class="pvp-sub">of ${total || '?'} · score ${score}</div>
                <div class="pvp-score-bar"><i style="width: ${Math.max(0, Math.min(100, score || 0))}%"></i></div>
                <div class="pvp-moves">${(moveset || []).map((m, i) => `<span class="type-badge type-${pvpMoveType(m)}" title="${i === 0 ? 'Fast move' : 'Charged move'}">${pvpMoveName(m)}</span>`).join('')}</div>
            </div>`;
        }).join('');
        return `<div class="pvp-entry">
            <div class="pvp-entry-title">${e.shadow ? '<span class="pvp-shadow-tag">Shadow</span>' : ''}${e.name.replace(/\s*\(Shadow\)/, '')}</div>
            <div class="pvp-leagues">${cols}</div>
        </div>`;
    }).join('') + `<p class="pvp-source">Overall rankings from PvPoke · moveset = recommended (fast, charged, charged)</p>`;
}

// ---------- Pokémon infographic (renders public/pokemon-infographic.html) ----------
function buildPokemonInfographicData(basePoke, formPoke) {
    const poke = formPoke || basePoke;
    const raw = rawPokedexData ? rawPokedexData.find(x => x.dexNr === Number(basePoke.id)) : null;
    const moveList = (obj, elite) => (obj ? (Array.isArray(obj) ? obj : Object.values(obj)) : []).map(m => ({
        name: m.names ? (m.names.English || m.id) : m.id,
        type: ((m.type && m.type.names && m.type.names.English) || (m.type && m.type.type ? m.type.type.replace('POKEMON_TYPE_', '') : 'normal')).toLowerCase(),
        elite
    }));
    const isForm = poke !== basePoke;
    const fast = [...moveList(poke.quickMoves, false), ...(!isForm && raw ? moveList(raw.eliteQuickMoves, true) : [])];
    const charged = [...moveList(poke.cinematicMoves, false), ...(!isForm && raw ? moveList(raw.eliteCinematicMoves, true) : [])];

    // Whole evolution line: the infographic shows only the best stage per PvP league and the best
    // raid-attacker types, so it says whether (and what) to evolve without listing everything.
    let chain = [basePoke];
    try {
        const c = findEvolutionChain(basePoke) || [];
        if (c.length > 1) chain = c;
    } catch (e) { chain = [basePoke]; }
    // Full evolution tree (branches merged on common stages), requirements on each edge
    let evoTree = null;
    const treeStages = new Map();
    try {
        const branches = getEvolutionBranches(basePoke) || [];
        const keyOf = st => `${st.id}|${st.name}`;
        branches.forEach(branch => {
            if (!branch || !branch.length) return;
            branch.forEach(st => { if (!treeStages.has(keyOf(st))) treeStages.set(keyOf(st), st); });
            if (!evoTree) evoTree = { key: keyOf(branch[0]), name: branch[0].name, img: branch[0].img, current: String(branch[0].id) === String(basePoke.id), children: [] };
            let node = evoTree;
            branch.slice(1).forEach(st => {
                let child = node.children.find(c => c.key === keyOf(st));
                if (!child) {
                    const info = getEvolutionParentInfo(st) || {};
                    child = {
                        key: keyOf(st), name: st.name, img: st.img, current: String(st.id) === String(basePoke.id), children: [],
                        candy: info.candies || 50,
                        item: info.item && info.item.names ? info.item.names.English : null,
                        quests: (info.quests || []).map(q => q && q.names && q.names.English).filter(Boolean)
                    };
                    node.children.push(child);
                }
                node = child;
            });
        });
        if (evoTree && !evoTree.children.length) evoTree = null;
    } catch (e) { evoTree = null; }

    // best-of sections look at every branch (e.g. all Eeveelutions), not just this line
    const stageList = treeStages.size ? [...treeStages.values()] : chain;
    if (!stageList.some(st => String(st.id) === String(basePoke.id))) stageList.push(basePoke);
    const stages = stageList.map(stage => {
        const isCurrent = String(stage.id) === String(basePoke.id);
        return { poke: isCurrent ? poke : stage, name: isCurrent ? poke.name : stage.name, img: isCurrent ? poke.img : stage.img, current: isCurrent };
    });
    const normMove = n => String(n || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const usedMoves = new Set();

    // PvP: best stage (normal or shadow) in each league
    const pvpBest = PVP_LEAGUES.map(L => {
        let best = null;
        stages.forEach(st => getPvpEntriesFor(st.poke).forEach(e => {
            const r = e[L.key];
            if (r && (!best || r[0] < best.rank)) best = { rank: r[0], score: r[1], moveset: (r[2] || []).map(pvpMoveName), name: st.name, img: st.img, shadow: e.shadow, current: st.current, stats: st.poke.stats };
        }));
        if (best && best.current) best.moveset.forEach(m => usedMoves.add(normMove(m)));
        if (best) { best.r1 = pvpRank1Ivs(best.stats, L.cpCap); delete best.stats; }
        return { label: L.label, cap: L.cap, color: L.color, best };
    });

    // PvE: best raid-attacker types across the line (incl. Mega / Shadow variants)
    const regionTag = n => (PVP_REGIONAL_TAGS.find(t => (n || '').toLowerCase().includes(t)) || '');
    const pveFormTag = f => ({ Alola: 'alolan', Galarian: 'galarian', Hisuian: 'hisuian', Paldea: 'paldean' })[f] || '';
    const pveRows = [];
    if (pveRankingsData && pveRankingsData.species) {
        stages.forEach(st => {
            const want = regionTag(st.name);
            (pveRankingsData.species[String(st.poke.id)] || []).forEach(v => {
                if (pveFormTag(v.form) !== want) return;   // keep the regional form shown, or the non-regional ones
                const img = v.mega ? (getPokemonImageUrl(v.name, st.poke) || st.img) : st.img;
                (v.t || []).forEach(t => pveRows.push({
                    type: t[0], rank: t[1], edps: t[2], fast: t[3], charged: t[4], elite: t[5],
                    name: v.name, shadow: v.shadow, mega: v.mega, img, current: st.current && !v.mega
                }));
            });
        });
    }
    const bestByType = new Map();
    pveRows.forEach(r => { const cur = bestByType.get(r.type); if (!cur || r.rank < cur.rank) bestByType.set(r.type, r); });
    // best type always; others only if they're genuinely good (mixed movesets create noisy off-types)
    const pveBest = [...bestByType.values()].sort((x, y) => x.rank - y.rank).filter((r, i) => i === 0 || r.rank <= 150).slice(0, 3)
        .map(r => ({ ...r, total: (pveRankingsData.types || {})[r.type] || null }));

    fast.forEach(m => { m.pvp = usedMoves.has(normMove(m.name)); });
    charged.forEach(m => { m.pvp = usedMoves.has(normMove(m.name)); });

    const buddy = buddyDistances ? (buddyDistances[String(basePoke.id)] || buddyDistances[(basePoke.name || '').toLowerCase()]) : null;
    const cps = poke.combatPower || calculateClientSideCombatPower(poke.stats) || {};
    // PvPoke only lists a "_shadow" variant for Pokémon that exist as Shadow in GO
    const isShadowEligible = Boolean(pvpRankingsData && pvpRankingsData.species && (pvpRankingsData.species[String(basePoke.id)] || []).some(e => e.shadow));

    return {
        id: basePoke.id,
        num: basePoke.num,
        name: poke.name,
        gen: basePoke.gen,
        types: poke.types,
        img: poke.img,
        shinyImg: `${POKE_SPRITE_SHINY_BASE_URL}/${(poke.img || '').split('/').pop().replace('.png', '') || basePoke.id}.png`,
        cps,
        mega: basePoke.mega, gmax: basePoke.gmax, shadow: isShadowEligible,
        legendary: raw ? raw.pokemonClass || null : null,
        buddy,
        releaseDate: basePoke.releaseDate || null,
        unreleased: Boolean(basePoke.unreleased || basePoke.releasingSoon),
        obtaining: (basePoke.obtaining || []).map(o => String(o.method || '').trim()).filter(Boolean),
        stats: poke.stats || basePoke.stats || null,
        statRanks: (() => {
            const st = poke.stats || basePoke.stats;
            if (!st) return null;
            const all = pokemonDatabase.filter(x => x.stats && !x.unreleased);
            const rk = k => 1 + all.filter(x => x.stats[k] > st[k]).length;
            return { atk: rk('atk'), def: rk('def'), sta: rk('sta'), total: all.length };
        })(),
        fast, charged,
        pvpBest,
        pveBest,
        familySize: stages.length,
        hasPvp: Boolean(pvpRankingsData && pvpRankingsData.species),
        evoTree
    };
}

let activeModalFormPoke = null;

window.openPokemonInfographic = function () {
    const basePoke = pokemonDatabase.find(p => p.id === activeModalPokemonId);
    if (!basePoke) return;
    const formPoke = activeModalFormPoke && String(activeModalFormPoke.id) === String(basePoke.id) ? activeModalFormPoke : basePoke;
    showPokemonPoster(basePoke, formPoke, window.open('', '_blank'));   // open now, inside the click, so popup blockers allow it
};

function showPokemonPoster(basePoke, formPoke, tab = null) {
    const payload = buildPokemonInfographicData(basePoke, formPoke);
    if (!tab) ensureInfographicModal().querySelector('.infographic-controls').classList.add('hidden');
    const key = `pokemon:${payload.id}:${payload.name}:${pvpRankingsData ? pvpRankingsData.updatedAt : ''}:${pveRankingsData ? pveRankingsData.updatedAt : ''}:${payload.evoTree ? 1 : 0}`;
    runInfographic(key, `pokemon-infographic.html?embed=1`,
        frame => frame.contentWindow.postMessage({ source: 'pogo-site', type: 'pokemon', pokemon: payload }, location.origin), tab);
}

// ---------- Posters for the Android app ----------
// req: { kind: 'list', list } | { kind: 'events', mode, offset } | { kind: 'event', id, title } | { kind: 'boss', tab, boss, filters } | { kind: 'pokemon', id, form }
window.sandexPoster = function (req) {
    const fail = text => igNative('error', text);
    if (req.filters) Object.assign(pbEstimatorFilters, req.filters);
    if (req.kind === 'list') return window.openListInfographic(req.list);
    if (req.kind === 'events') return window.openEventsInfographic(req.mode, req.offset);
    if (req.kind === 'boss') return window.openInfographic(req.tab, req.boss);
    if (req.kind === 'event') {
        const ev = liveEvents.find(e => e.key === req.id) || liveEvents.find(e => e.title === req.title);
        return ev ? window.openEventInfographic(ev) : fail('This event is not on the site right now.');
    }
    if (req.kind === 'pokemon') {
        const base = pokemonDatabase.find(p => String(p.id) === String(req.id));
        if (!base) return fail('This Pokémon was not found.');
        const nameOf = rf => getRegionalFormDisplayName(rf) || (rf.names && rf.names.English) || '';
        const raw = rawPokedexData.find(r => String(r.dexNr) === String(base.id));
        const rf = req.form && Object.values((raw && raw.regionForms) || {}).find(f => safeLower(nameOf(f)) === safeLower(req.form));
        if (!rf) return showPokemonPoster(base, base);
        const types = [rf.primaryType, rf.secondaryType].filter(Boolean).map(t => t.names.English.toLowerCase());
        return showPokemonPoster(base, regionalFormPoke(base, rf, nameOf(rf), types, getPokemonImageUrl(nameOf(rf), base, false) || base.img));
    }
    fail('This app version asked for something the site does not know.');
};

function buildDifficultyHtml(estNum) {
    if (estNum == null || isNaN(estNum) || estNum <= 0) return '';
    const roundedEst = estNum < 10 ? estNum.toFixed(2) : estNum.toFixed(0);

    let verdict = 'EXTREME';
    let vColor = '#ef4444';
    if (estNum <= 1.0) {
        verdict = 'SOLOABLE';
        vColor = '#22c55e';
    } else if (estNum <= 1.5) {
        verdict = 'EASY DUO';
        vColor = '#3b82f6';
    } else if (estNum <= 2.0) {
        verdict = 'EASY TRIO';
        vColor = '#60a5fa';
    } else if (estNum <= 3.0) {
        verdict = 'MODERATE';
        vColor = '#eab308';
    } else if (estNum <= 5.0) {
        verdict = 'HARD';
        vColor = '#f97316';
    }

    const trainersNeeded = Math.max(1, Math.ceil(estNum * 1.5));

    // Build the 6 boxes: 1, 2, 3, 4, 5, 6+
    const boxesData = [1, 2, 3, 4, 5, 6].map(n => {
        const ratio = estNum / n;
        let st = 'EASY';
        if (ratio <= (2.0 / 3.0)) st = 'EASY';
        else if (ratio <= 1.0) st = 'TIGHT';
        else if (ratio <= 1.5) st = 'HARD';
        else st = 'EXTREME';
        return { trainers: (n === 6 ? '6+' : String(n)), status: st, ratio };
    });

    const boxesHtml = boxesData.map(b => {
        let bCol = '#22c55e';
        let bBg = 'rgba(34, 197, 94, 0.16)';
        let bBorder = 'rgba(34, 197, 94, 0.4)';
        if (b.status === 'TIGHT') {
            bCol = '#eab308';
            bBg = 'rgba(234, 179, 8, 0.18)';
            bBorder = 'rgba(234, 179, 8, 0.45)';
        } else if (b.status === 'HARD') {
            bCol = '#f97316';
            bBg = 'rgba(249, 115, 22, 0.18)';
            bBorder = 'rgba(249, 115, 22, 0.45)';
        } else if (b.status === 'EXTREME') {
            bCol = '#ef4444';
            bBg = 'rgba(239, 68, 68, 0.18)';
            bBorder = 'rgba(239, 68, 68, 0.45)';
        }
        return `
            <div class="raid-trainer-box" style="background: ${bBg}; border: 1px solid ${bBorder};" title="${b.trainers} Trainer(s): ${b.status} (${b.ratio != null ? b.ratio.toFixed(2) : ''}x work)">
                <span class="trainer-count"><i class="fa-solid fa-user" style="font-size: 0.58rem; opacity: 0.7;"></i> ${b.trainers}</span>
                <span class="trainer-status" style="color: ${bCol};">${b.status}</span>
            </div>
        `;
    }).join('');

    return `
        <div class="raid-difficulty-container">
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 8px;">
                <span style="font-size: 0.75rem; font-weight: 800; color: #f1f5f9; display: inline-flex; align-items: center; gap: 5px;" title="PokeBattler Estimator">
                    <i class="fa-solid fa-calculator" style="font-size: 0.68rem; color: #60a5fa;"></i> Estimator: <strong style="color: #60a5fa; font-size: 0.8rem;">${roundedEst}</strong>
                </span>
                <span style="font-size: 0.7rem; font-weight: 700; color: #94a3b8; display: inline-flex; align-items: center; gap: 4px;">
                    <i class="fa-solid fa-users" style="font-size: 0.65rem;"></i> ${trainersNeeded} Needed
                </span>
            </div>
            <div class="raid-difficulty-grid">
                ${boxesHtml}
            </div>
        </div>
    `;
}

function setupRaidsTabListener() {
    const container = document.getElementById('rotations-raids-section');
    if (!container) return;
    const tabs = container.querySelectorAll('.raid-tab-btn');
    if (!tabs || tabs.length === 0) return;

    tabs.forEach(btn => {
        if (btn.dataset.bound) return;
        btn.dataset.bound = 'true';
        btn.addEventListener('click', () => {
            tabs.forEach(b => {
                b.classList.remove('active');
                b.style.background = 'none';
                b.style.color = '#94a3b8';
            });
            btn.classList.add('active');
            btn.style.background = 'var(--accent-color)';
            btn.style.color = '#000';
            currentRaidTab = btn.dataset.tab;
            toggleRaidsView();
        });
    });

    // Set initial visual style
    const activeBtn = container.querySelector(`.raid-tab-btn[data-tab="${currentRaidTab}"]`) || tabs[0];
    if (activeBtn) {
        tabs.forEach(b => {
            b.classList.remove('active');
            b.style.background = 'none';
            b.style.color = '#94a3b8';
        });
        activeBtn.classList.add('active');
        activeBtn.style.background = 'var(--accent-color)';
        activeBtn.style.color = '#000';
    }
    toggleRaidsView();
}

function toggleRaidsView() {
    const activeContainer = document.getElementById('raids-tiers-container');
    const scheduleContainer = document.getElementById('raid-schedule-container');
    if (!activeContainer || !scheduleContainer) return;

    if (currentRaidTab === 'active') {
        activeContainer.classList.remove('hidden');
        scheduleContainer.classList.add('hidden');
    } else {
        activeContainer.classList.add('hidden');
        scheduleContainer.classList.remove('hidden');
        renderRaidSchedule();
    }
}

// Detects costume / limited variants ("Pikachu Holiday 2023", "Wailmer Costume") whose name
// doesn't match a dex entry: returns the base Pokémon and the leftover label, or null.
const RAID_KNOWN_FORM_WORDS = new Set(['mega', 'primal', 'shadow', 'x', 'y', 'alolan', 'galarian', 'hisuian', 'paldean', 'form', 'forme',
    'origin', 'altered', 'therian', 'incarnate', 'sky', 'land', 'zen', 'standard', 'ordinary', 'resolute', 'attack', 'defense', 'speed',
    'normal', 'armored', 'black', 'white', 'crowned', 'sword', 'shield', 'hero', 'dusk', 'dawn', 'mane', 'wings', 'ultra', 'rider', 'ice',
    'rapid', 'single', 'strike', 'female', 'male']);
function getRaidCostumeInfo(name) {
    if (!name) return null;
    // Only an exact dex name counts as normal (findPokemonByName is fuzzy and also matches "Blastoise Copy 2019")
    if (pokemonDatabase.some(p => p.name && safeLower(p.name) === safeLower(name))) return null;
    const tokens = name.replace(/[()_]/g, ' ').split(/\s+/).filter(Boolean);
    let special = null; // Armored / Clone / Copy prefixes are dropped from the name (the card gets the Costume badge)
    while (tokens.length && /^(armored|clone|copy)$/i.test(tokens[0])) special = tokens.shift();
    const lead = [];
    while (tokens.length && /^(super|mega|primal|shadow|alolan|galarian|hisuian|paldean)$/i.test(tokens[0])) lead.push(tokens.shift());
    for (let i = special ? tokens.length : tokens.length - 1; i >= 1; i--) {
        const base = tokens.slice(0, i).join(' ');
        // Exact dex name only: the fuzzy findPokemonByName also accepts "Blastoise Copy"
        const exact = pokemonDatabase.find(p => p.name && safeLower(p.name) === safeLower(base));
        if (!exact) continue;
        const poke = findPokemonByName([...lead, base].join(' ')) || exact;
        const rest = tokens.slice(i).filter(t => !RAID_KNOWN_FORM_WORDS.has(t.toLowerCase()));
        if (!rest.length && !special) return null;
        const label = rest.filter(t => !/^costume$/i.test(t))
            .map(t => t.charAt(0).toUpperCase() + t.slice(1).toLowerCase()).join(' ');
        return { poke, baseName: [...lead, base].join(' '), label: label || 'Costume', key: [...(special ? [special] : []), ...tokens.slice(i)].join('_').toUpperCase() };
    }
    return null;
}

// GO icon for a costume raid boss (pokedex assetForms: form "COPY_2019", "A" or costume "HOLIDAY_2023"...), or null
function getRaidCostumeImage(info) {
    if (!info || !info.key || !Array.isArray(rawPokedexData)) return null;
    const entry = rawPokedexData.find(r => String(r.dexNr) === String(info.poke.id));
    const assets = entry && Array.isArray(entry.assetForms) ? entry.assetForms : [];
    const k = info.key.replace(/^CLONE\b/, 'COPY');
    const norm = v => String(v || '').toUpperCase();
    const asset = assets.find(a => a.image && (norm(a.costume) === k || norm(a.form) === k))
        || assets.find(a => a.image && a.costume && (k.includes(norm(a.costume)) || norm(a.costume).includes(k)))
        || assets.find(a => a.image && a.form && norm(a.form) !== 'NORMAL' && (k.includes(norm(a.form)) || norm(a.form).includes(k)));
    return asset ? asset.image : null;
}

// GO icons have lots of transparent padding: crop to the visible pixels so they match the official artwork size
const trimmedSpriteCache = new Map();
function trimSpriteInto(imgEl, url) {
    if (!imgEl || !url) return;
    const apply = data => { if (data && imgEl.isConnected !== false) imgEl.src = data; };
    if (trimmedSpriteCache.has(url)) { Promise.resolve(trimmedSpriteCache.get(url)).then(apply); return; }
    const job = new Promise(resolve => {
        const im = new Image();
        im.crossOrigin = 'anonymous';
        im.onload = () => {
            try {
                const w = im.naturalWidth, h = im.naturalHeight;
                const c = document.createElement('canvas'); c.width = w; c.height = h;
                const ctx = c.getContext('2d'); ctx.drawImage(im, 0, 0);
                const px = ctx.getImageData(0, 0, w, h).data;
                let x0 = w, y0 = h, x1 = -1, y1 = -1;
                for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
                    if (px[(y * w + x) * 4 + 3] > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
                }
                if (x1 < 0) return resolve(null);
                const pad = 2, cw = x1 - x0 + 1 + pad * 2, ch = y1 - y0 + 1 + pad * 2;
                const out = document.createElement('canvas'); out.width = cw; out.height = ch;
                out.getContext('2d').drawImage(c, x0, y0, x1 - x0 + 1, y1 - y0 + 1, pad, pad, x1 - x0 + 1, y1 - y0 + 1);
                resolve(out.toDataURL('image/png'));
            } catch (e) { resolve(null); } // CORS-tainted canvas: keep the original
        };
        im.onerror = () => resolve(null);
        im.src = url;
    });
    trimmedSpriteCache.set(url, job);
    job.then(apply);
}

function renderRaidSchedule() {
    const container = document.getElementById('raid-schedule-container');
    if (!container) return;
    container.innerHTML = '';

    const now = new Date();
    // Filter only upcoming or current future raids (exclude ended ones)
    const upcomingRaids = (liveRaidSchedule || []).filter(raid => {
        if (!raid.startDate && !raid.endDate) return true;
        const endD = raid.endDate ? new Date(raid.endDate) : null;
        if (endD && !isNaN(endD.getTime()) && endD < now) {
            return false;
        }
        return true;
    });

    if (upcomingRaids.length === 0) {
        container.innerHTML = '<p class="no-rotations" style="color: var(--text-secondary); font-size: 0.95rem; padding: 2rem 0; text-align: center;"><i class="fa-solid fa-calendar-xmark" style="font-size: 2rem; margin-bottom: 0.75rem; display: block; opacity: 0.5;"></i>No upcoming raid rotations scheduled at the moment.</p>';
        return;
    }

    // Sort all upcoming raids by startDate ascending
    upcomingRaids.sort((a, b) => {
        const timeA = a.startDate ? new Date(a.startDate).getTime() : Infinity;
        const timeB = b.startDate ? new Date(b.startDate).getTime() : Infinity;
        return timeA - timeB;
    });

    // Group primary by DATE string (YYYY-MM-DD or readable date key)
    const raidsByDate = {};
    upcomingRaids.forEach(r => {
        let dateKey = 'TBA';
        if (r.startDate) {
            const d = new Date(r.startDate);
            if (!isNaN(d.getTime())) {
                // Key format: YYYY-MM-DD (local day) for deterministic sorting
                dateKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            }
        }
        if (!raidsByDate[dateKey]) raidsByDate[dateKey] = [];
        raidsByDate[dateKey].push(r);
    });

    const tierOrder = [
        'Super Mega Raids',
        '5-Star Raids',
        'Mega Raids',
        'Mega Legendary Raids',
        'Elite Raids',
        'Ultra Beast Raids',
        'Shadow 5-Star Raids',
        'Shadow 3-Star Raids',
        'Shadow 1-Star Raids',
        '3-Star Raids',
        '1-Star Raids'
    ];

    const sortedDates = Object.keys(raidsByDate).sort();

    sortedDates.forEach(dateKey => {
        const dateGroupRaids = raidsByDate[dateKey];
        const firstRaid = dateGroupRaids[0];
        const sDate = firstRaid && firstRaid.startDate ? new Date(firstRaid.startDate) : null;
        
        // Format friendly header for this date
        let dateHeaderTitle = 'Upcoming Raids';
        let countdownBadge = '';
        if (sDate && !isNaN(sDate.getTime())) {
            const formattedDate = sDate.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
            const formattedTime = sDate.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
            dateHeaderTitle = `${formattedDate} · ${formattedTime}`;

            const diffMs = sDate.getTime() - now.getTime();
            let countdownText = '';
            if (diffMs > 0) {
                const days = Math.floor(diffMs / (1000 * 60 * 60 * 24));
                const hours = Math.floor((diffMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
                if (days > 0) {
                    countdownText = `in ${days}d ${hours}h`;
                } else if (hours > 0) {
                    countdownText = `in ${hours}h`;
                } else {
                    countdownText = 'starting soon';
                }
            } else {
                countdownText = 'live now';
            }
            countdownBadge = `<span style="font-size: 0.72rem; font-weight: 800; color: #38bdf8; background: rgba(56, 189, 248, 0.14); border: 1px solid rgba(56, 189, 248, 0.35); padding: 3px 10px; border-radius: 12px; text-transform: uppercase; letter-spacing: 0.3px;"><i class="fa-regular fa-clock" style="font-size: 0.65rem;"></i> ${countdownText}</span>`;
        }

        // Outer date card container
        const dateBlock = document.createElement('div');
        dateBlock.className = 'raid-schedule-date-block';
        dateBlock.style.cssText = 'margin-bottom: 2rem; background: rgba(15, 23, 42, 0.45); border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 12px; padding: 1.25rem;';

        dateBlock.innerHTML = `
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 1.25rem; padding-bottom: 0.75rem; border-bottom: 1px solid rgba(255, 255, 255, 0.08);">
                <div style="display: flex; align-items: center; gap: 8px;">
                    <i class="fa-regular fa-calendar-check" style="font-size: 1.1rem; color: var(--accent-color);"></i>
                    <h3 style="font-size: 1.05rem; font-weight: 800; color: #f8fafc; margin: 0;">${dateHeaderTitle}</h3>
                </div>
                ${countdownBadge}
            </div>
            <div class="raid-schedule-date-tiers"></div>
        `;
        container.appendChild(dateBlock);

        const tiersContainer = dateBlock.querySelector('.raid-schedule-date-tiers');

        // Group this date's raids by Tier
        const raidsByTier = {};
        dateGroupRaids.forEach(r => {
            const tier = r.tier || '5-Star Raids';
            if (!raidsByTier[tier]) raidsByTier[tier] = [];
            raidsByTier[tier].push(r);
        });

        const sortedTiers = Object.keys(raidsByTier).sort((a, b) => {
            let idxA = tierOrder.indexOf(a);
            let idxB = tierOrder.indexOf(b);
            if (idxA === -1) idxA = 99;
            if (idxB === -1) idxB = 99;
            return idxA - idxB;
        });

        sortedTiers.forEach(tier => {
            const sub = document.createElement('div');
            const isSuperMega = tier.toLowerCase().includes('super mega');
            const isMega = !isSuperMega && tier.toLowerCase().includes('mega');
            const isShadow = tier.toLowerCase().includes('shadow');
            const isFiveStar = tier.includes('5-Star') || tier.includes('Legendary');
            
            let themeClass = isSuperMega ? 'theme-super-mega' : (isShadow ? 'theme-shadow' : (isMega ? 'theme-mega' : (isFiveStar ? 'theme-legendary' : 'theme-standard')));
            sub.className = `rotation-subchapter ${themeClass}`;
            sub.style.marginBottom = '1.25rem';

            const tierIcon = isSuperMega
                ? '<i class="fa-solid fa-bolt-lightning" style="color: #fb923c;"></i>'
                : (isShadow 
                    ? '<i class="fa-solid fa-fire" style="color: #a855f7;"></i>' 
                    : (isMega 
                        ? '<i class="fa-solid fa-dna" style="color: #ec4899;"></i>' 
                        : '<i class="fa-solid fa-star" style="color: #f59e0b;"></i>'));

            sub.innerHTML = `
                <h4 class="rotation-subchapter-title" style="display: flex; align-items: center; justify-content: space-between; font-size: 0.9rem;">
                    <span>${tierIcon} ${tier}</span>
                    <span style="font-size: 0.72rem; font-weight: 600; opacity: 0.7;">${raidsByTier[tier].length} ${raidsByTier[tier].length === 1 ? 'boss' : 'bosses'}</span>
                </h4>
                <div class="rotation-grid-layout"></div>
            `;
            tiersContainer.appendChild(sub);

            const grid = sub.querySelector('.rotation-grid-layout');

            raidsByTier[tier].forEach(raid => {
                const card = document.createElement('div');
                const cleanBossName = (raid.name || '')
                    .replace(/^(Super\s+)?Mega\s+/i, '')
                    .replace(/^Shadow\s+/i, '')
                    .trim();
                const matchedPoke = findPokemonByName(cleanBossName) || findPokemonByName(raid.name);
                const baseFormPoke = matchedPoke || (() => {
                    const nameLower = safeLower(cleanBossName || raid.name);
                    let baseName = nameLower
                        .replace(/^mega\s+/, '')
                        .replace(/^primal\s+/, '')
                        .replace(/^shadow\s+/, '')
                        .replace(/\s*\(.*\)$/, '')
                        .replace(/\s+(altered|origin|therian|incarnate|sky|land|standard|zen|ordinary|resolute|blade|shield|rapid-strike|single-strike)\s+form$/i, '')
                        .replace(/^(alolan|galarian|hisuian|paldean)\s+/, '');
                    return pokemonDatabase.find(p => p.name && safeLower(p.name) === baseName) || null;
                })();
                const costumeInfo = getRaidCostumeInfo(cleanBossName) || getRaidCostumeInfo(raid.name);
                const targetPoke = matchedPoke || baseFormPoke || (costumeInfo ? costumeInfo.poke : null);

                const isTransferred = targetPoke && isPokemonTransferred(targetPoke);
                const isMissingSpecies = targetPoke && !isTransferred && isPokemonMissing(targetPoke);
                const isMissingForm = isMegaOrGmaxFormMissing(raid.name, targetPoke);
                const isMissing = isMissingSpecies;
                const isCandyNeeded = targetPoke && (familyNeedsCandies(targetPoke) || needsCandies(targetPoke));
                const highlightClass = isTransferred ? 'transferred-rotation-target' : (isMissing ? 'missing-rotation-target' : (isMissingForm ? 'missing-form-rotation-target' : (isCandyNeeded ? 'candy-rotation-target' : '')));

                card.className = `rotation-card-item ${themeClass} ${highlightClass} spawn-animation`;
                card.setAttribute('data-scroll-target', `raid-schedule-${safeLower(raid.name).replace(/\s+/g, '-')}`);

                const costumeImg = getRaidCostumeImage(costumeInfo);
                let imgUrl = costumeImg || getPokemonImageUrl(raid.name, matchedPoke);
                if (!imgUrl) {
                    imgUrl = raid.image || (matchedPoke ? matchedPoke.img : '') || `${POKE_SPRITE_BASE_URL}/1.png`;
                }

                // Difficulty section from PokéBattler estimator with dynamic filters
                const rawEstNum = (raid.estimator != null) ? Number(raid.estimator) : null;
                const dynEstNum = calculateDynamicEstimator(rawEstNum, raid.name, pbEstimatorFilters, raid.estimators);
                const diffSectionHtml = buildDifficultyHtml(dynEstNum);

                let pokebattlerBtn = '';
                if (raid.pokebattlerUrl || diffSectionHtml) {
                    pokebattlerBtn = `
                        <div style="margin-top: 0.4rem; display: flex; flex-direction: column; gap: 4px;">
                            ${raid.pokebattlerUrl ? `
                                <div class="rotation-card-actions" style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                                    <a href="${raid.pokebattlerUrl}" target="_blank" rel="noopener noreferrer" style="font-size: 0.7rem; font-weight: 700; color: #f5a623; background: rgba(245, 166, 35, 0.12); border: 1px solid rgba(245, 166, 35, 0.3); padding: 3px 8px; border-radius: 5px; text-decoration: none; display: inline-flex; align-items: center; gap: 4px; transition: all 0.2s ease;" onclick="event.stopPropagation();" onmouseover="this.style.background='rgba(245, 166, 35, 0.25)'" onmouseout="this.style.background='rgba(245, 166, 35, 0.12)'">
                                        <i class="fa-solid fa-crosshairs"></i> Counters <i class="fa-solid fa-arrow-up-right-from-square" style="font-size: 0.6rem; opacity: 0.8;"></i>
                                    </a>
                                    ${infographicBtnHtml(raid.pokebattlerUrl)}
                                </div>
                            ` : ''}
                            ${diffSectionHtml}
                        </div>
                    `;
                }

                let cpMeta = '';
                if (raid.cp) {
                    const getCpRange = (obj) => {
                        if (obj == null) return null;
                        if (typeof obj === 'number') return `${obj}`;
                        if (typeof obj === 'string') return obj;
                        if (typeof obj === 'object') {
                            if (obj.min && obj.max && obj.min !== obj.max) return `${obj.min} - ${obj.max}`;
                            return `${obj.max || obj.min || obj.cp || ''}`;
                        }
                        return null;
                    };
                    let normalText = '';
                    let boostedText = '';
                    const normVal = getCpRange(raid.cp.normal) || (typeof raid.cp === 'number' ? raid.cp : null);
                    const boostVal = getCpRange(raid.cp.boosted);
                    if (normVal) {
                        normalText = `<div><i class="fa-solid fa-gamepad" style="font-size:0.65rem; opacity:0.7;"></i> <span>Normal: <strong>${normVal}</strong> CP</span></div>`;
                    }
                    if (boostVal) {
                        boostedText = `<div><i class="fa-solid fa-cloud-sun-rain" style="font-size:0.65rem; opacity:0.7;"></i> <span>Boosted: <strong>${boostVal}</strong> CP</span></div>`;
                    }
                    if (normalText || boostedText) {
                        cpMeta = `<div class="rotation-cp-details">${normalText}${boostedText}</div>`;
                    }
                }

                let weatherHtml = '';
                if (raid.weatherBoosts && raid.weatherBoosts.length > 0) {
                    const wIcons = {
                        clear: 'fa-sun',
                        sunny: 'fa-sun',
                        partlycloudy: 'fa-cloud-sun',
                        partly_cloudy: 'fa-cloud-sun',
                        cloudy: 'fa-cloud',
                        rain: 'fa-cloud-showers-heavy',
                        rainy: 'fa-cloud-showers-heavy',
                        wind: 'fa-wind',
                        windy: 'fa-wind',
                        snow: 'fa-snowflake',
                        fog: 'fa-smog'
                    };
                    const badges = raid.weatherBoosts.map(w => {
                        const wName = typeof w === 'object' && w ? (w.name || '') : String(w || '');
                        const wLower = safeLower(wName).replace(/_/g, '').trim();
                        const icon = wIcons[wLower] || 'fa-cloud-sun';
                        return `<span class="weather-badge" style="font-size: 0.68rem; color: var(--text-secondary); display: inline-flex; align-items: center; gap: 3px;" title="Boosted in ${wName} weather"><i class="fa-solid ${icon}"></i> ${wName}</span>`;
                    }).join(', ');
                    weatherHtml = `<div class="raid-weather-boosts" style="margin-top: 0.3rem; font-size: 0.7rem; display: flex; align-items: center; gap: 4px; color: var(--text-secondary);"><span>Weather Boost:</span> ${badges}</div>`;
                }

                const statusBadgeHtml = isTransferred 
                    ? '<span class="transferred-rotation-badge"><i class="fa-solid fa-arrows-spin"></i> Transferred</span>' 
                    : (isMissing 
                        ? '<span class="missing-rotation-badge"><i class="fa-solid fa-crosshairs"></i> Missing</span>' 
                        : (isMissingForm 
                            ? '<span class="missing-form-rotation-badge"><i class="fa-solid fa-dna"></i> Missing Form</span>' 
                            : ''));

                card.innerHTML = `
                    ${raid.shiny ? shinySparkleSvg : ''}
                    <div class="rotation-badges">
                        ${statusBadgeHtml}
                        ${isCandyNeeded && !isTransferred ? '<span class="candy-rotation-badge"><i class="fa-solid fa-candy-cane"></i> Candy</span>' : ''}
                    </div>
                    <img class="rotation-card-img" src="${imgUrl}" alt="${raid.name}" onerror="if(this.src !== '${raid.image || ''}' && '${raid.image || ''}') { this.src='${raid.image || ''}'; } else if(${targetPoke ? `'${POKE_SPRITE_BACKUP_URL}/${targetPoke.id}.png'` : 'null'}) { this.src='${POKE_SPRITE_BACKUP_URL}/${targetPoke ? targetPoke.id : ''}.png'; } this.onerror=null;">
                    <div class="rotation-card-details-wrapper">
                        <span class="rotation-card-name">${costumeInfo ? costumeInfo.baseName : raid.name}</span>
                        ${costumeInfo ? `<span class="raid-costume-badge" title="${raid.name}"><i class="fa-solid fa-hat-wizard"></i> Costume</span>` : ''}
                        ${raidDatesHtml(raid)}
                        ${cpMeta}
                        ${weatherHtml}
                        ${pokebattlerBtn}
                    </div>
                `;

                if (costumeImg) trimSpriteInto(card.querySelector('.rotation-card-img'), costumeImg);
                const clickTarget = targetPoke;
                if (clickTarget) {
                    card.style.cursor = 'pointer';
                    card.addEventListener('click', () => {
                        openModal(clickTarget.id);
                    });
                }
                grid.appendChild(card);
            });
        });
    });
}

function renderPartyRewardsByQuest(container, data, cardTheme = 'theme-blue') {
    if (!container) return;
    container.innerHTML = '';
    if (!data || !Array.isArray(data) || data.length === 0) {
        container.innerHTML = '<p class="no-rotations" style="color: var(--text-secondary); font-size: 0.9rem; padding: 1rem 0;">No active Party Play challenges found.</p>';
        return;
    }

    data.forEach(item => {
        const taskText = item.task || item.category || "Party Challenge";
        const rewards = item.rewards || [];
        
        // Filter strictly to Pokémon encounters only (exclude items, t-shirts, mega energy, stardust, berries)
        const pokeRewards = rewards.filter(r => {
            const rLabel = r.label || r.name || "";
            const lowerLabel = rLabel.toLowerCase();
            if (r.type === 'item' || r.type === 'resource' || lowerLabel.includes('mega energy') || lowerLabel.includes('t-shirt') || lowerLabel.includes('shirt') || lowerLabel.includes('ball') || lowerLabel.includes('berry') || lowerLabel.includes('stardust') || lowerLabel.includes('potion') || lowerLabel.includes('revive')) {
                return false;
            }
            return r.type === 'encounter' || Boolean(findPokemonByName(rLabel));
        });

        if (pokeRewards.length === 0) return;

        const sub = document.createElement('div');
        sub.className = 'rotation-subchapter';
        sub.innerHTML = `
            <h4 class="rotation-subchapter-title">
                <i class="fa-solid fa-users"></i> ${taskText}
            </h4>
            <div class="rotation-grid-layout"></div>
        `;
        container.appendChild(sub);

        const grid = sub.querySelector('.rotation-grid-layout');
        pokeRewards.forEach(r => {
            const card = document.createElement('div');
            const rLabel = r.label || r.name || "Reward";
            const matchedPoke = findPokemonByName(rLabel);
            if (!matchedPoke) return;

            const isTransferred = isPokemonTransferred(matchedPoke);
            const isMissing = !isTransferred && isPokemonMissing(matchedPoke);
            const isCandyNeeded = familyNeedsCandies(matchedPoke) || needsCandies(matchedPoke);
            const highlightClass = isTransferred ? 'transferred-rotation-target' : (isMissing ? 'missing-rotation-target' : (isCandyNeeded ? 'candy-rotation-target' : ''));

            card.className = `rotation-card-item ${cardTheme} ${highlightClass} spawn-animation`;
            card.setAttribute('data-scroll-target', `party-${safeLower(rLabel).replace(/\s+/g, '-')}-${safeLower(taskText).replace(/[^a-z0-9]/g, '')}`);

            const imgUrl = getPokemonImageUrl(rLabel, matchedPoke) || matchedPoke.img || `${POKE_SPRITE_BASE_URL}/${matchedPoke.id}.png`;

            let cpMeta = '';
            const partyMaxCp = r.max_cp || r.maxCp || (r.combatPower && r.combatPower.normal ? r.combatPower.normal.max : null);
            if (partyMaxCp) {
                cpMeta = `<div class="rotation-cp-details" style="margin-top: 4px;"><div><i class="fa-solid fa-star" style="font-size:0.65rem; opacity:0.7;"></i> <span>Max CP: <strong>${partyMaxCp}</strong></span></div></div>`;
            }

            card.innerHTML = `
                ${r.shiny ? shinySparkleSvg : ''}
                <div class="rotation-badges">
                    ${isTransferred ? '<span class="transferred-rotation-badge"><i class="fa-solid fa-arrows-spin"></i> Transferred</span>' : (isMissing ? '<span class="missing-rotation-badge"><i class="fa-solid fa-crosshairs"></i> Missing</span>' : '')}
                    ${isCandyNeeded && !isTransferred ? '<span class="candy-rotation-badge"><i class="fa-solid fa-candy-cane"></i> Candy</span>' : ''}
                </div>
                <img class="rotation-card-img" src="${thumb(imgUrl)}" alt="${rLabel}" onerror="if(this.src !== '${POKE_SPRITE_BASE_URL}/${matchedPoke.id}.png'){this.src='${POKE_SPRITE_BASE_URL}/${matchedPoke.id}.png';}else{this.style.opacity=0.3;}">
                <span class="rotation-card-name">${rLabel}</span>
                ${cpMeta}
            `;

            card.style.cursor = 'pointer';
            card.addEventListener('click', () => openModal(matchedPoke.id));
            grid.appendChild(card);
        });
    });
}

function renderRewardsListHelper(container, data, cardTheme) {
    if (!container) return;
    container.innerHTML = '';
    data.forEach(item => {
        const card = document.createElement('div');
        const matchedPoke = pokemonDatabase.find(p => p.id == item.dex);
        const isTransferred = matchedPoke && isPokemonTransferred(matchedPoke);
        const isMissing = matchedPoke && !isTransferred && isPokemonMissing(matchedPoke);
        const isCandyNeeded = matchedPoke && (familyNeedsCandies(matchedPoke) || needsCandies(matchedPoke));
        const highlightClass = isTransferred ? 'transferred-rotation-target' : (isMissing ? 'missing-rotation-target' : (isCandyNeeded ? 'candy-rotation-target' : ''));
        card.className = `rotation-card-item ${cardTheme} ${highlightClass}`;
        
        let imgUrl = getPokemonImageUrl(item.name, matchedPoke);
        if (!imgUrl) {
            imgUrl = (matchedPoke ? matchedPoke.img : '') || `https://raw.githubusercontent.com/pokemon-go-api/assets/main/Pokemon/pm${item.dex}.icon.png`;
        }
        
        const helperRfId = getRegionalFormPokeApiId(item.name);
        const helperFallbackDex = helperRfId || item.dex;
        const imgOnerror = (helperFallbackDex && helperFallbackDex !== 'null')
            ? `onerror="if(!this.dataset.retry){this.dataset.retry='1'; this.src='${POKE_SPRITE_BACKUP_URL}/${helperFallbackDex}.png';}else{this.style.opacity=0.3;}"`
            : `onerror="this.style.opacity=0.3;"`;

        card.innerHTML = `
            ${item.shiny ? shinySparkleSvg : ''}
            <div class="rotation-badges">
                ${isTransferred ? '<span class="transferred-rotation-badge"><i class="fa-solid fa-arrows-spin"></i> Transferred</span>' : (isMissing ? '<span class="missing-rotation-badge"><i class="fa-solid fa-crosshairs"></i> Missing</span>' : '')}
                ${isCandyNeeded && !isTransferred ? '<span class="candy-rotation-badge"><i class="fa-solid fa-candy-cane"></i> Candy</span>' : ''}
            </div>
            <img class="rotation-card-img" src="${thumb(imgUrl)}" alt="${item.name}" ${imgOnerror}>
            <span class="rotation-card-name">${item.name}</span>
            <div class="rotation-cp-details" style="margin-top: 4px; font-size: 0.75rem; text-align: center; color: var(--text-secondary);">
                <span><i class="fa-solid fa-circle-info" style="font-size:0.65rem; opacity:0.7;"></i> ${item.task}</span>
            </div>
        `;

        card.addEventListener('click', () => {
            if (matchedPoke) openModal(matchedPoke.id);
        });
        container.appendChild(card);
    });
}

function renderRocketLineups() {
    const container = document.getElementById('rocket-lineups-container');
    if (!container) return;
    container.innerHTML = '';

    if (!liveRocket || Object.keys(liveRocket).length === 0) {
        container.innerHTML = '<p class="no-rotations" style="color: var(--text-secondary); font-size: 0.9rem; padding: 1rem 0;">No active Team GO Rocket lineups found.</p>';
        return;
    }

    const gruntQuotes = {
        "Normal-type Male Grunt": "«Normal does not mean weak.»",
        "Fire-type Female Grunt": "«Do you know how hot fire breath can get?»",
        "Water-type Female Grunt": "«These waters are treacherous!»",
        "Water-type Male Grunt": "«These waters are treacherous!»",
        "Electric-type Female Grunt": "«Get ready to be shocked!»",
        "Grass-type Male Grunt": "«Don't tangle with us!»",
        "Ice-type Female Grunt": "«You're gonna be frozen in your tracks.»",
        "Fighting-type Female Grunt": "«This buff physique isn't just for show!»",
        "Poison-type Female Grunt": "«Coiled and ready to strike!»",
        "Ground-type Male Grunt": "«You'll be defeated into the ground!»",
        "Flying-type Female Grunt": "«Battle against my Flying-type Pokémon!»",
        "Psychic-type Male Grunt": "«Are you scared of psychic powers that use unseen gravity?»",
        "Bug-type Male Grunt": "«Go, my super bug Pokémon!»",
        "Rock-type Male Grunt": "«Let's rock and roll!»",
        "Ghost-type Male Grunt": "«Ke ke ke ke ke...»",
        "Dragon-type Female Grunt": "«ROAR! ... How'd that sound?»",
        "Dark-type Female Grunt": "«Wherever there is light, there is also shadow.»",
        "Steel-type Male Grunt": "«You're no match for my iron will!»",
        "Fairy-type Female Grunt": "«Check out my cute Pokémon!»",
        "Male Grunt": "«Winning is for winners.»",
        "Female Grunt": "«Winning is for winners.»",
        "Decoy Female Grunt": "«Fooled ya!»"
    };

    const primaryLeaders = ["Giovanni", "Cliff", "Arlo", "Sierra"];
    const keys = Object.keys(liveRocket);
    const leaders = keys.filter(k => primaryLeaders.includes(k)).sort((a, b) => primaryLeaders.indexOf(a) - primaryLeaders.indexOf(b));
    const grunts = keys.filter(k => !primaryLeaders.includes(k));

    const renderCharacter = (name, slotsData) => {
        const charEl = document.createElement('div');
        charEl.setAttribute('data-scroll-target', `rocket-${safeLower(name).replace(/\s+/g, '-')}`);

        let iconHtml = '<i class="fa-solid fa-user-ninja" style="color: #ef4444;"></i>';
        let cardColor = '#ef4444';

        const isLeader = primaryLeaders.includes(name);
        if (isLeader) {
            if (name === 'Giovanni') {
                iconHtml = '<i class="fa-solid fa-crown" style="color: #fbbf24;"></i>';
                cardColor = '#fbbf24';
            } else {
                iconHtml = '<i class="fa-solid fa-user-tie" style="color: #c084fc;"></i>';
                cardColor = '#c084fc';
            }
        } else {
            const cleanName = name.replace(/\u00a0/g, ' ').trim();
            if (cleanName.includes('-type')) {
                const extractedType = cleanName.split('-type')[0].toLowerCase().trim();
                cardColor = `var(--type-${extractedType})`;
            }
        }

        charEl.className = 'rocket-character-card';
        charEl.style.background = `linear-gradient(135deg, color-mix(in srgb, ${cardColor} 6%, rgba(0,0,0,0.3)), rgba(0,0,0,0.2))`;
        charEl.style.borderColor = `color-mix(in srgb, ${cardColor} 20%, rgba(255,255,255,0.04))`;

        const cleanKey = name.replace(/\u00a0/g, ' ').trim();
        const quote = gruntQuotes[cleanKey] || "«Active Grunt Lineup»";

        let headerHtml = '';
        if (isLeader) {
            headerHtml = `
                <div class="rocket-char-header" style="display: flex; align-items: center; gap: 8px; border-bottom: 1px solid rgba(255,255,255,0.06); padding-bottom: 10px;">
                    <span style="font-size: 1.1rem; display: flex; align-items: center; justify-content: center;">${iconHtml}</span>
                    <h3 style="font-size: 1.05rem; font-weight: 700; color: var(--text-primary); margin: 0;">${name}</h3>
                </div>
            `;
        } else {
            headerHtml = `
                <div class="rocket-char-header" style="display: flex; flex-direction: column; gap: 6px; border-bottom: 1px solid rgba(255,255,255,0.06); padding-bottom: 10px;">
                    <span style="font-style: italic; font-size: 0.95rem; font-weight: 600; color: var(--text-primary); line-height: 1.3;">${quote}</span>
                    <div style="display: flex; align-items: center; gap: 6px; margin-top: 2px;">
                        <span style="font-size: 0.75rem; font-weight: 700; color: var(--text-secondary); text-transform: uppercase; letter-spacing: 0.5px;">${name}</span>
                    </div>
                </div>
            `;
        }

        charEl.innerHTML = `
            ${headerHtml}
            <div class="rocket-slots-container" style="display: flex; gap: 12px; margin-top: 12px; flex-wrap: wrap;"></div>
        `;

        const slotsContainer = charEl.querySelector('.rocket-slots-container');
        if (slotsContainer && Array.isArray(slotsData)) {
            slotsData.forEach((slot) => {
                const isSlotEncounter = slot.is_encounter || (slot.pokemons && slot.pokemons.some(p => p && (p.isEncounter || p.is_encounter)));
                const slotEl = document.createElement('div');
                slotEl.className = 'rocket-slot';
                slotEl.style.cssText = 'display: flex; flex-direction: column; gap: 8px; background: rgba(0,0,0,0.15); padding: 10px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.03); flex: 1;';
                slotEl.innerHTML = `
                    <div style="font-size: 0.75rem; font-weight: 700; color: var(--text-secondary); text-transform: uppercase; letter-spacing: 0.5px; display: flex; justify-content: space-between; align-items: center;">
                        <span>Slot ${slot.slot}</span>
                        ${isSlotEncounter ? '<span style="color: #10b981; font-size: 0.65rem;"><i class="fa-solid fa-star"></i> Encounter</span>' : ''}
                    </div>
                `;
                const pokeList = document.createElement('div');
                pokeList.className = 'rocket-slot-pokemons-list';
                pokeList.style.cssText = 'display: flex; flex-direction: column; gap: 6px;';

                if (Array.isArray(slot.pokemons)) {
                    slot.pokemons.forEach(poke => {
                        const pokeNameStr = safeLower(poke && typeof poke === 'object' ? poke.name : poke);
                        const matchedPoke = pokemonDatabase.find(p => p.name && safeLower(p.name) === pokeNameStr) || findPokemonByName(pokeNameStr);
                        const isTransferred = matchedPoke && isPokemonTransferred(matchedPoke);
                        const isMissing = matchedPoke && (isPokemonMissing(matchedPoke) || isTransferred);
                        const isCandyNeeded = matchedPoke && (familyNeedsCandies(matchedPoke) || needsCandies(matchedPoke));
                        const isEncounterPoke = (poke && (poke.isEncounter || poke.is_encounter)) || isSlotEncounter;

                        const rawName = poke && typeof poke === 'object' ? poke.name : poke;
                        const displayName = matchedPoke ? matchedPoke.name : formatSpawnName(rawName);

                        let highlightClass = '';
                        if (isEncounterPoke) {
                            highlightClass = isTransferred ? 'transferred-rotation-target' : (isMissing ? 'missing-rotation-target' : (isCandyNeeded ? 'candy-rotation-target' : ''));
                        }

                        const isShiny = (poke && (poke.shiny === true || poke.canBeShiny === true || poke.shiny_available === true)) || false;
                        const shinyHtml = isShiny ? `
                            <svg class="shiny-icon-inline" viewBox="0 0 24 24" fill="currentColor" title="Shiny Available" style="width: 12px; height: 12px; color: #f5a623; display: inline-block; vertical-align: middle; margin-left: 4px; filter: drop-shadow(0 0 2px rgba(245, 166, 35, 0.6));">
                                <path d="M12 2l1.6 3.9 3.9 1.6-3.9 1.6-1.6 3.9-1.6-3.9-3.9-1.6 3.9-1.6zM6 14l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1zM18 13l0.8 2 2 0.8-2 0.8-0.8 2-0.8-2-2-0.8 2-0.8z"/>
                            </svg>
                        ` : '';

                        let imgUrl = getPokemonImageUrl(rawName, matchedPoke);
                        if (!imgUrl && matchedPoke) {
                            imgUrl = `${POKE_SPRITE_BASE_URL}/${matchedPoke.id}.png`;
                        }
                        if (!imgUrl) imgUrl = '';

                        let statusBadges = [];
                        if (isEncounterPoke) {
                            statusBadges.push(`<span style="background: linear-gradient(135deg, #10b981, #059669); color: #fff; font-size: 0.65rem; padding: 1px 4px; border-radius: 4px; font-weight: 600; display: inline-flex; align-items: center; gap: 2px;"><i class="fa-solid fa-crosshairs"></i> Catchable</span>`);
                            if (isTransferred) {
                                statusBadges.push(`<span style="background: rgba(59, 130, 246, 0.15); color: #3b82f6; border: 1px solid rgba(59, 130, 246, 0.25); font-size: 0.65rem; padding: 1px 4px; border-radius: 4px; font-weight: 600; display: inline-flex; align-items: center; gap: 2px;"><i class="fa-solid fa-arrows-spin"></i> Transferred</span>`);
                            } else if (isMissing) {
                                statusBadges.push(`<span style="background: rgba(239, 68, 68, 0.15); color: #ef4444; border: 1px solid rgba(239, 68, 68, 0.25); font-size: 0.65rem; padding: 1px 4px; border-radius: 4px; font-weight: 600; display: inline-flex; align-items: center; gap: 2px;"><i class="fa-solid fa-crosshairs"></i> Missing</span>`);
                            } else if (isCandyNeeded) {
                                statusBadges.push(`<span style="background: linear-gradient(135deg, #ec4899 0%, #be185d 100%); color: #fff; font-size: 0.65rem; padding: 1px 4px; border-radius: 4px; font-weight: 800; display: inline-flex; align-items: center; gap: 2px;"><i class="fa-solid fa-candy-cane"></i> Candy</span>`);
                            }
                        }

                        const pokeCard = document.createElement('div');
                        pokeCard.className = `rocket-poke-item ${highlightClass}`;
                        pokeCard.style.cssText = `display: flex; align-items: center; gap: 8px; padding: 6px 10px; background: rgba(255,255,255,0.03); border-radius: 6px; border: 1px solid rgba(255,255,255,0.05); cursor: ${matchedPoke ? 'pointer' : 'default'}; transition: all 0.2s ease;`;

                        if (matchedPoke) {
                            pokeCard.addEventListener('mouseenter', () => {
                                pokeCard.style.background = 'rgba(255,255,255,0.06)';
                                pokeCard.style.borderColor = 'rgba(255,255,255,0.12)';
                                pokeCard.style.transform = 'translateX(2px)';
                            });
                            pokeCard.addEventListener('mouseleave', () => {
                                pokeCard.style.background = 'rgba(255,255,255,0.03)';
                                pokeCard.style.borderColor = 'rgba(255,255,255,0.05)';
                                pokeCard.style.transform = 'none';
                            });
                            pokeCard.addEventListener('click', () => openModal(matchedPoke.id));
                        }

                        pokeCard.innerHTML = `
                            <img src="${thumb(imgUrl)}" alt="${displayName}" style="width: 32px; height: 32px; object-fit: contain;" onerror="this.src='${poke.asset_url || ''}'; this.onerror=null;">
                            <div style="display: flex; flex-direction: column; gap: 2px;">
                                <span style="font-size: 0.8rem; font-weight: 500; color: var(--text-primary); display: flex; align-items: center; gap: 4px;">
                                    ${displayName}${shinyHtml}
                                </span>
                                <div style="display: flex; gap: 4px; flex-wrap: wrap;">${statusBadges.join('')}</div>
                            </div>
                        `;
                        pokeList.appendChild(pokeCard);
                    });
                }

                slotEl.appendChild(pokeList);
                slotsContainer.appendChild(slotEl);
            });
        }

        return charEl;
    };

    const leadersTitle = document.createElement('h3');
    leadersTitle.style.cssText = "font-size: 1.1rem; font-weight: 600; color: var(--text-primary); margin: 1rem 0 0.5rem 0; display: flex; align-items: center; gap: 8px;";
    leadersTitle.innerHTML = `<i class="fa-solid fa-crown" style="color: #fbbf24;"></i> Leaders & Giovanni`;
    container.appendChild(leadersTitle);

    const giovanni = leaders.find(name => name === 'Giovanni');
    const otherLeaders = leaders.filter(name => name !== 'Giovanni');

    if (giovanni) {
        const giovanniContainer = document.createElement('div');
        giovanniContainer.style.cssText = "margin-bottom: 1.25rem;";
        giovanniContainer.appendChild(renderCharacter(giovanni, liveRocket[giovanni]));
        container.appendChild(giovanniContainer);
    }

    if (otherLeaders.length > 0) {
        const leadersGrid = document.createElement('div');
        leadersGrid.style.cssText = "display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 16px; margin-bottom: 2rem;";
        container.appendChild(leadersGrid);

        otherLeaders.forEach(name => {
            leadersGrid.appendChild(renderCharacter(name, liveRocket[name]));
        });
    }

    if (grunts.length > 0) {
        const gruntsTitle = document.createElement('h3');
        gruntsTitle.style.cssText = "font-size: 1.1rem; font-weight: 600; color: var(--text-primary); margin: 1.5rem 0 0.5rem 0; display: flex; align-items: center; gap: 8px;";
        gruntsTitle.innerHTML = `<i class="fa-solid fa-user-ninja" style="color: #94a3b8;"></i> Rocket Grunts`;
        container.appendChild(gruntsTitle);

        const gruntsGrid = document.createElement('div');
        gruntsGrid.style.cssText = "display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 16px;";
        container.appendChild(gruntsGrid);

        grunts.forEach(name => {
            gruntsGrid.appendChild(renderCharacter(name, liveRocket[name]));
        });
    }
}

// ==========================================================================
// CANDIES CALCULATOR
// ==========================================================================
function loadCandyState() {
    try {
        const stored = localStorage.getItem('pogo_user_candies');
        if (stored) {
            userCandies = JSON.parse(stored);
        }
    } catch (e) {
        console.error("Failed to load candy state:", e);
        userCandies = {};
    }
}

function loadBuddyQuestState() {
    try {
        const stored = localStorage.getItem('pogo_completed_buddy_quests');
        if (stored) {
            const arr = JSON.parse(stored);
            completedBuddyQuests = new Set(arr.map(x => String(x)));
        } else {
            completedBuddyQuests = new Set();
        }
    } catch (e) {
        console.error("Failed to load buddy quest state:", e);
        completedBuddyQuests = new Set();
    }
}

function saveBuddyQuestState() {
    localStorage.setItem('pogo_completed_buddy_quests', JSON.stringify(Array.from(completedBuddyQuests).map(x => String(x))));
    if (currentUser) {
        saveUserDataToFirestoreDebounced();
    }
}

function saveCandyState(debounceCloud = true) {
    if (friendViewModeActive) return;
    localStorage.setItem('pogo_user_candies', JSON.stringify(userCandies));
    if (currentUser) {
        saveUserDataToFirestoreDebounced(!debounceCloud);
    }
}

function loadMegaEnergyState() {
    try {
        const storedEnergy = localStorage.getItem('pogo_user_mega_energy');
        if (storedEnergy) {
            userMegaEnergy = JSON.parse(storedEnergy);
        } else {
            userMegaEnergy = {};
        }
    } catch (e) {
        console.error("Failed to load mega energy state:", e);
        userMegaEnergy = {};
    }

    try {
        const storedL3 = localStorage.getItem('pogo_user_mega_level3');
        if (storedL3) {
            userMegaLevel3 = new Set(JSON.parse(storedL3).map(String));
        } else {
            userMegaLevel3 = new Set();
        }
    } catch (e) {
        console.error("Failed to load mega level 3 state:", e);
        userMegaLevel3 = new Set();
    }

    try {
        const storedL4 = localStorage.getItem('pogo_user_mega_level4');
        if (storedL4) {
            userMegaLevel4 = new Set(JSON.parse(storedL4).map(String));
        } else {
            userMegaLevel4 = new Set();
        }
    } catch (e) {
        console.error("Failed to load mega level 4 state:", e);
        userMegaLevel4 = new Set();
    }

    try {
        const storedFavs = localStorage.getItem('pogo_user_mega_favorites');
        if (storedFavs) {
            userMegaFavorites = new Set(JSON.parse(storedFavs).map(String));
        } else {
            userMegaFavorites = new Set();
        }
    } catch (e) {
        console.error("Failed to load mega favorites state:", e);
        userMegaFavorites = new Set();
    }
}

function saveMegaEnergyState(debounceCloud = true) {
    if (friendViewModeActive) return;
    localStorage.setItem('pogo_user_mega_energy', JSON.stringify(userMegaEnergy));
    if (currentUser) {
        saveUserDataToFirestoreDebounced(!debounceCloud);
    }
}

function saveMegaLevelState() {
    if (friendViewModeActive) return;
    localStorage.setItem('pogo_user_mega_level3', JSON.stringify(Array.from(userMegaLevel3).map(String)));
    localStorage.setItem('pogo_user_mega_level4', JSON.stringify(Array.from(userMegaLevel4).map(String)));
    if (currentUser) {
        saveUserDataToFirestoreDebounced();
    }
}

function saveMegaFavoritesState() {
    if (friendViewModeActive) return;
    localStorage.setItem('pogo_user_mega_favorites', JSON.stringify(Array.from(userMegaFavorites).map(String)));
    if (currentUser) {
        saveUserDataToFirestoreDebounced();
    }
}

// ==========================================================================
// CLOUD DATABASE INTEGRATION (FIREBASE)
// ==========================================================================
let saveUserDataCloudTimeout = null;
let lastCloudSaveTimestamp = 0;
let isSavingToFirestore = false;

function saveUserDataToFirestoreDebounced(immediate = false) {
    if (!currentUser || friendViewModeActive) return;
    clearTimeout(saveUserDataCloudTimeout);
    saveUserDataCloudTimeout = null;
    if (immediate) {
        saveUserDataToFirestore();
    } else {
        saveUserDataCloudTimeout = setTimeout(() => {
            saveUserDataCloudTimeout = null;
            saveUserDataToFirestore();
        }, 1200); // 1.2s debounce allows fast, stutter-free tapping
    }
}

// Flush pending cloud data on page unload / navigation
window.addEventListener('beforeunload', () => {
    if (saveUserDataCloudTimeout) {
        clearTimeout(saveUserDataCloudTimeout);
        saveUserDataCloudTimeout = null;
        saveUserDataToFirestore();
    }
});
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && saveUserDataCloudTimeout) {
        clearTimeout(saveUserDataCloudTimeout);
        saveUserDataCloudTimeout = null;
        saveUserDataToFirestore();
    }
});

async function saveUserDataToFirestore() {
    if (!currentUser || friendViewModeActive) return;
    try {
        isSavingToFirestore = true;
        lastCloudSaveTimestamp = Date.now();
        const categoriesData = {};
        Object.keys(caughtCategoryPokemon).forEach(cat => {
            const set = caughtCategoryPokemon[cat];
            if (set && set.size > 0) {
                categoriesData[cat] = Array.from(set).map(x => (isNaN(Number(x)) ? x : Number(x)));
            } else {
                categoriesData[cat] = [];
            }
        });

        const dataToSave = {
            email: currentUser.email,
            displayName: currentUser.displayName || '',
            caught: Array.from(caughtPokemon).map(x => (isNaN(Number(x)) ? x : Number(x))),
            categories: categoriesData,
            candies: userCandies,
            megaEnergy: userMegaEnergy,
            megaLevel3: Array.from(userMegaLevel3).map(x => String(x)),
            megaLevel4: Array.from(userMegaLevel4).map(x => String(x)),
            megaFavorites: Array.from(userMegaFavorites).map(x => String(x)),
            transferred: Array.from(transferredPokemon).map(x => (isNaN(Number(x)) ? x : Number(x))),
            completedQuests: Array.from(completedBuddyQuests).map(x => String(x)),
            updatedAt: new Date().toISOString()
        };
        if (currentTrainerUsername) {
            dataToSave.username = currentTrainerUsername;
            dataToSave.username_lowercase = currentTrainerUsername.toLowerCase();
        }
        await setDoc(doc(db, "users_data", currentUser.uid), dataToSave, { merge: true });
    } catch (e) {
        console.error("Error saving data to Firestore:", e);
    } finally {
        setTimeout(() => {
            isSavingToFirestore = false;
        }, 2000);
    }
}


async function loadUserDataFromFirestore(user) {
    try {
        const docRef = doc(db, "users_data", user.uid);
        const docSnap = await getDoc(docRef);
        let hasUsername = false;
        
        if (docSnap.exists()) {
            const data = docSnap.data();
            currentTrainerUsername = data.username || null;
            if (currentTrainerUsername) {
                hasUsername = true;
            }
            
            // Merge local and cloud data to prevent data loss on initial login
            const cloudCaught = data.caught || [];
            const cloudCandies = data.candies || {};
            const cloudMegaEnergy = data.megaEnergy || {};
            const cloudMegaL3 = data.megaLevel3 || [];
            const cloudMegaL4 = data.megaLevel4 || [];
            const cloudMegaFavs = data.megaFavorites || [];
            const cloudTransferred = data.transferred || [];
            const cloudQuests = data.completedQuests || [];
            
            // Union of local and cloud caught Pokemon
            const mergedCaught = new Set([...caughtPokemon, ...cloudCaught.map(x => (isNaN(Number(x)) ? x : Number(x)))]);
            
            // Merge candies & mega energy
            const mergedCandies = { ...userCandies, ...cloudCandies };
            const mergedMegaEnergy = { ...userMegaEnergy, ...cloudMegaEnergy };
            const mergedMegaL3 = new Set([...userMegaLevel3, ...cloudMegaL3.map(x => String(x))]);
            const mergedMegaL4 = new Set([...userMegaLevel4, ...cloudMegaL4.map(x => String(x))]);
            const mergedMegaFavs = new Set([...userMegaFavorites, ...cloudMegaFavs.map(x => String(x))]);

            // Union of local and cloud transferred Pokemon
            const mergedTransferred = new Set([...transferredPokemon, ...cloudTransferred.map(x => (isNaN(Number(x)) ? x : Number(x)))]);
            
            // Union of local and cloud completed quests
            const mergedQuests = new Set([...completedBuddyQuests, ...cloudQuests.map(x => String(x))]);

            // Merge redeemed promo codes (union of local + cloud)
            const cloudRedeemed = data.redeemedPromoCodes || [];
            cloudRedeemed.forEach(c => redeemedPromoCodes.add(c));
            try { localStorage.setItem(PROMO_CLICKED_KEY, JSON.stringify([...redeemedPromoCodes])); } catch {}
            updatePromoCodesBadge();

            caughtPokemon = mergedCaught;
            userCandies = mergedCandies;
            userMegaEnergy = mergedMegaEnergy;
            userMegaLevel3 = mergedMegaL3;
            userMegaLevel4 = mergedMegaL4;
            userMegaFavorites = mergedMegaFavs;
            transferredPokemon = mergedTransferred;
            completedBuddyQuests = mergedQuests;

            // Merge category dex data (shiny, lucky, xxl, xxs, soon, gmax, mega, shadow, purified, hundo)
            const cloudCategories = data.categories || {};
            Object.keys(caughtCategoryPokemon).forEach(cat => {
                const cloudCatArray = cloudCategories[cat] || [];
                const localSet = caughtCategoryPokemon[cat] || new Set();
                const mergedCatSet = new Set([...localSet, ...cloudCatArray.map(x => (isNaN(Number(x)) ? x : Number(x)))]);
                caughtCategoryPokemon[cat] = mergedCatSet;
                localStorage.setItem(`pogo_caught_${cat}`, JSON.stringify(Array.from(mergedCatSet)));
            });
            
            // Sync with local storage
            localStorage.setItem('pogo_caught_pokemon', JSON.stringify(Array.from(caughtPokemon).map(x => (isNaN(Number(x)) ? x : Number(x)))));
            localStorage.setItem('pogo_user_candies', JSON.stringify(userCandies));
            localStorage.setItem('pogo_user_mega_energy', JSON.stringify(userMegaEnergy));
            localStorage.setItem('pogo_user_mega_level3', JSON.stringify(Array.from(userMegaLevel3).map(String)));
            localStorage.setItem('pogo_user_mega_level4', JSON.stringify(Array.from(userMegaLevel4).map(String)));
            localStorage.setItem('pogo_user_mega_favorites', JSON.stringify(Array.from(userMegaFavorites).map(String)));
            localStorage.setItem('pogo_transferred_pokemon', JSON.stringify(Array.from(transferredPokemon).map(x => (isNaN(Number(x)) ? x : Number(x)))));
            localStorage.setItem('pogo_completed_buddy_quests', JSON.stringify(Array.from(completedBuddyQuests).map(x => String(x))));
            
            // Sync merged state back to cloud immediately so both are up-to-date
            await saveUserDataToFirestore();
        } else {
            // Document doesn't exist, initialize Firestore with current local data
            await saveUserDataToFirestore();
        }
        
        if (!hasUsername) {
            openUsernameSetupModal();
        }
        
        // Trigger UI updates
        renderPokedex();
        renderMissingSummary();
        renderCandiesPane();
        renderMegaEnergyPane();
        updateDashboardStats();
        updateRegionStatsBadge();
    } catch (e) {
        console.error("Error loading data from Firestore:", e);
    }
}

// Handle sign-in redirect results on page load (essential for mobile Google login)
getRedirectResult(auth)
    .then((result) => {
        if (result && result.user) {
            console.log("Redirect login successful:", result.user);
        }
    })
    .catch((error) => {
        console.error("Redirect login error:", error);
    });

onAuthStateChanged(auth, async (user) => {
    const authStatusContainer = document.getElementById('auth-status-container');
    
    // Clean up active snapshot listener
    if (userDocListenerUnsubscribe) {
        userDocListenerUnsubscribe();
        userDocListenerUnsubscribe = null;
    }
    
    if (user) {
        currentUser = user;
        const trainerName = user.displayName || (user.email ? user.email.split('@')[0] : 'Trainer');
        
        if (authStatusContainer) {
            authStatusContainer.innerHTML = `
                <span style="color: #94a3b8; font-size: 0.8rem; font-weight: 600; max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-right: 0.5rem;">Trainer: ${trainerName}</span>
                <button class="logout-btn" id="logout-btn" title="Log Out" style="background: rgba(239, 68, 68, 0.05); border: 1px solid rgba(239, 68, 68, 0.15); color: #f87171; padding: 6px 12px; font-size: 0.8rem; font-weight: 700; border-radius: 8px; cursor: pointer; display: flex; align-items: center; gap: 0.4rem; height: 38px; width: auto !important;">
                    <i class="fa-solid fa-right-from-bracket"></i> Logout
                </button>
            `;
            
            // Bind logout handler
            document.getElementById('logout-btn').addEventListener('click', () => {
                signOut(auth).then(() => {
                    currentUser = null;
                    activeFriendUid = null;
                    activeFriendEmail = null;
                    caughtPokemon = new Set();
                    transferredPokemon = new Set();
                    userCandies = {};
                    userMegaEnergy = {};
                    userMegaLevel3 = new Set();
                    userMegaLevel4 = new Set();
                    userMegaFavorites = new Set();
                    loadCaughtState();
                    loadCandyState();
                    loadMegaEnergyState();
                    loadBuddyQuestState();
                    loadTransferredState();
                    
                    renderPokedex();
                    renderMissingSummary();
                    renderCandiesPane();
                    renderMegaEnergyPane();
                    renderFriendsPane();
                    updateDashboardStats();
                    updateRegionStatsBadge();
                    
                    // Reset request badge
                    const badge = document.getElementById('friends-badge');
                    if (badge) badge.classList.add('hidden');
                    const navStatsBadge = document.getElementById('nav-stats-badge');
                    if (navStatsBadge) navStatsBadge.style.display = 'none';
                }).catch((error) => {
                    console.error("Logout failed:", error);
                });
            });
        }
        
        // Load their database progress
        await loadUserDataFromFirestore(user);
        
        // Bind real-time Firestore sync listener
        userDocListenerUnsubscribe = onSnapshot(doc(db, "users_data", user.uid), (snapshot) => {
            // Ignore optimistic local writes by this client
            if (snapshot.metadata && snapshot.metadata.hasPendingWrites) {
                return;
            }
            // If this snapshot was triggered by our own recent write acknowledgment, do not re-render the whole UI
            if (isSavingToFirestore || (Date.now() - lastCloudSaveTimestamp < 2500)) {
                if (snapshot.exists()) {
                    const data = snapshot.data();
                    if (data.username && data.username !== currentTrainerUsername) {
                        currentTrainerUsername = data.username;
                        const span = authStatusContainer ? authStatusContainer.querySelector('span') : null;
                        if (span) {
                            span.textContent = `Trainer: ${data.username}`;
                        }
                    }
                }
                return;
            }

            if (snapshot.exists()) {
                const data = snapshot.data();
                if (data.username) {
                    currentTrainerUsername = data.username;
                    const span = authStatusContainer ? authStatusContainer.querySelector('span') : null;
                    if (span) {
                        span.textContent = `Trainer: ${data.username}`;
                    }
                }
                
                // Keep local state updated from cloud database in real-time (ignore if inspecting friend's pokedex)
                if (!friendViewModeActive) {
                    const cloudCaught = data.caught || [];
                    const cloudCandies = data.candies || {};
                    const cloudTransferred = data.transferred || [];
                    const cloudQuests = data.completedQuests || [];
                    caughtPokemon = new Set(cloudCaught.map(x => (isNaN(Number(x)) ? x : Number(x))));
                    userCandies = cloudCandies;
                    transferredPokemon = new Set(cloudTransferred.map(x => (isNaN(Number(x)) ? x : Number(x))));
                    completedBuddyQuests = new Set(cloudQuests.map(x => String(x)));

                    const cloudCategories = data.categories || {};
                    Object.keys(caughtCategoryPokemon).forEach(cat => {
                        const cloudCatArray = cloudCategories[cat] || [];
                        const set = new Set(cloudCatArray.map(x => (isNaN(Number(x)) ? x : Number(x))));
                        caughtCategoryPokemon[cat] = set;
                        localStorage.setItem(`pogo_caught_${cat}`, JSON.stringify(Array.from(set)));
                    });

                    localStorage.setItem('pogo_caught_pokemon', JSON.stringify(Array.from(caughtPokemon).map(x => (isNaN(Number(x)) ? x : Number(x)))));
                    localStorage.setItem('pogo_user_candies', JSON.stringify(userCandies));
                    localStorage.setItem('pogo_transferred_pokemon', JSON.stringify(Array.from(transferredPokemon).map(x => (isNaN(Number(x)) ? x : Number(x)))));
                    localStorage.setItem('pogo_completed_buddy_quests', JSON.stringify(Array.from(completedBuddyQuests).map(x => String(x))));
                }

                // Sync redeemed promo codes from cloud in real-time
                const cloudRedeemed = data.redeemedPromoCodes || [];
                redeemedPromoCodes = new Set(cloudRedeemed);
                try { localStorage.setItem(PROMO_CLICKED_KEY, JSON.stringify([...redeemedPromoCodes])); } catch {}
                updatePromoCodesBadge();
                
                renderPokedex();
                const isVisible = (paneId) => {
                    const el = document.getElementById(paneId);
                    return el && !el.classList.contains('hidden');
                };
                if (isVisible('hunt-grid') && typeof renderMissingSummary === 'function') renderMissingSummary();
                if (isVisible('candies-pane') && typeof renderCandiesPane === 'function') renderCandiesPane();
                updateDashboardStats();
                updateRegionStatsBadge();
                
                // Refresh Friends Tab details in real-time
                renderFriendsPaneFromData(data);
            }
        });
    } else {
        currentUser = null;
        activeFriendUid = null;
        activeFriendEmail = null;
        if (authStatusContainer) {
            authStatusContainer.innerHTML = `
                <button class="bulk-btn" id="auth-trigger-btn" title="Sign In or Sign Up" style="background: rgba(99, 102, 241, 0.05); border: 1px solid rgba(99, 102, 241, 0.15); color: #818cf8; padding: 8px 14px; font-size: 0.8rem; font-weight: 700; border-radius: 8px; cursor: pointer; display: flex; align-items: center; gap: 0.4rem; transition: background 0.2s, transform 0.1s; height: 38px;">
                    <i class="fa-solid fa-user"></i> Login / Register
                </button>
            `;
            
            // Bind click to open login modal
            document.getElementById('auth-trigger-btn').addEventListener('click', openAuthModal);
        }
        renderFriendsPane();
        const badge = document.getElementById('friends-badge');
        if (badge) badge.classList.add('hidden');
        const navStatsBadge = document.getElementById('nav-stats-badge');
        if (navStatsBadge) navStatsBadge.style.display = 'none';
    }
});

// ==========================================================================
// AUTH MODAL HANDLERS
// ==========================================================================
const authModal = document.getElementById('auth-modal');
const authCloseBtn = document.getElementById('auth-close-btn');
const authForm = document.getElementById('auth-form');
const authEmailInput = document.getElementById('auth-email');
const authPasswordInput = document.getElementById('auth-password');
const authConfirmPasswordInput = document.getElementById('auth-confirm-password');
const authConfirmPasswordContainer = document.getElementById('auth-confirm-password-container');
const authForgotContainer = document.getElementById('auth-forgot-container');
const authForgotLink = document.getElementById('auth-forgot-link');
const authSubmitBtn = document.getElementById('auth-submit-btn');
const authErrorMsg = document.getElementById('auth-error-msg');
const authSwitchLink = document.getElementById('auth-switch-link');
const authSwitchText = document.getElementById('auth-switch-text');
const authModalTitle = document.getElementById('auth-modal-title');

let authMode = 'login'; // 'login' | 'register'

function openAuthModal() {
    if (authModal) {
        authModal.classList.remove('hidden');
        authEmailInput.value = '';
        authPasswordInput.value = '';
        if (authConfirmPasswordInput) authConfirmPasswordInput.value = '';
        authErrorMsg.style.display = 'none';
        setAuthMode('login');
    }
}

function closeAuthModal() {
    if (authModal) {
        authModal.classList.add('hidden');
    }
}

function setAuthMode(mode) {
    authMode = mode;
    authErrorMsg.style.display = 'none';
    if (mode === 'login') {
        authModalTitle.textContent = "Trainer Sign In";
        authSubmitBtn.textContent = "Sign In";
        authSwitchText.textContent = "Don't have an account?";
        authSwitchLink.textContent = "Create Account";
        if (authConfirmPasswordContainer) authConfirmPasswordContainer.classList.add('hidden');
        if (authConfirmPasswordInput) authConfirmPasswordInput.required = false;
        if (authForgotContainer) authForgotContainer.style.display = 'block';
    } else {
        authModalTitle.textContent = "Trainer Sign Up";
        authSubmitBtn.textContent = "Create Account";
        authSwitchText.textContent = "Already have an account?";
        authSwitchLink.textContent = "Sign In";
        if (authConfirmPasswordContainer) authConfirmPasswordContainer.classList.remove('hidden');
        if (authConfirmPasswordInput) authConfirmPasswordInput.required = true;
        if (authForgotContainer) authForgotContainer.style.display = 'none';
    }
}

// Bind auth modal close buttons and background clicks
if (authCloseBtn) {
    authCloseBtn.addEventListener('click', closeAuthModal);
}
if (authModal) {
    authModal.addEventListener('click', (e) => {
        if (e.target === authModal) {
            closeAuthModal();
        }
    });
}

if (authSwitchLink) {
    authSwitchLink.addEventListener('click', (e) => {
        e.preventDefault();
        setAuthMode(authMode === 'login' ? 'register' : 'login');
    });
}

if (authForgotLink) {
    authForgotLink.addEventListener('click', async (e) => {
        e.preventDefault();
        const email = authEmailInput.value.trim();
        authErrorMsg.style.display = 'none';
        
        if (!email) {
            authErrorMsg.style.color = '#ef4444';
            authErrorMsg.textContent = "Please enter your Email Address to recover password.";
            authErrorMsg.style.display = 'block';
            return;
        }
        
        try {
            await sendPasswordResetEmail(auth, email);
            authErrorMsg.style.color = '#34d399';
            authErrorMsg.textContent = "Password recovery email sent! Check your inbox.";
            authErrorMsg.style.display = 'block';
        } catch (err) {
            console.error("Password reset error:", err);
            authErrorMsg.style.color = '#ef4444';
            authErrorMsg.textContent = "Failed to send reset email. Verify your email address.";
            authErrorMsg.style.display = 'block';
        }
    });
}

if (authForm) {
    authForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = authEmailInput.value.trim();
        const password = authPasswordInput.value;
        
        authErrorMsg.style.color = '#ef4444';
        authErrorMsg.style.display = 'none';
        
        if (authMode === 'register') {
            const confirmPassword = authConfirmPasswordInput.value;
            if (password !== confirmPassword) {
                authErrorMsg.textContent = "Passwords do not match.";
                authErrorMsg.style.display = 'block';
                return;
            }
        }
        
        authSubmitBtn.disabled = true;
        authSubmitBtn.textContent = authMode === 'login' ? "Signing In..." : "Creating Account...";
        
        try {
            if (authMode === 'login') {
                await signInWithEmailAndPassword(auth, email, password);
            } else {
                await createUserWithEmailAndPassword(auth, email, password);
            }
            closeAuthModal();
        } catch (err) {
            console.error("Auth error:", err);
            let userMsg = "Authentication failed. Please check your credentials.";
            if (err.code === 'auth/invalid-credential' || err.code === 'auth/wrong-password' || err.code === 'auth/user-not-found') {
                userMsg = "Incorrect email or password.";
            } else if (err.code === 'auth/email-already-in-use') {
                userMsg = "This email address is already in use.";
            } else if (err.code === 'auth/weak-password') {
                userMsg = "Password should be at least 6 characters.";
            }
            authErrorMsg.textContent = userMsg;
            authErrorMsg.style.display = 'block';
        } finally {
            authSubmitBtn.disabled = false;
            authSubmitBtn.textContent = authMode === 'login' ? "Sign In" : "Create Account";
        }
    });
}

const googleAuthBtn = document.getElementById('google-auth-btn');
if (googleAuthBtn) {
    googleAuthBtn.addEventListener('click', async () => {
        authErrorMsg.style.color = '#ef4444';
        authErrorMsg.style.display = 'none';
        const provider = new GoogleAuthProvider();
        
        // UA alone misses phones in "desktop mode", so also treat coarse-pointer touch devices as mobile
        const isTouchPrimary = (navigator.maxTouchPoints || 0) > 0 && window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
        const isMobileDevice = isTouchPrimary || /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
        
        if (isMobileDevice) {
            try {
                await signInWithRedirect(auth, provider);
            } catch (err) {
                console.error("Google redirect auth error:", err);
                authErrorMsg.textContent = "Google sign-in failed. Please try again.";
                authErrorMsg.style.display = 'block';
            }
        } else {
            try {
                await signInWithPopup(auth, provider);
                closeAuthModal();
            } catch (err) {
                console.error("Google auth error:", err);
                // Fallback to redirect if popup is blocked, closed, or unsupported
                const fallbackCodes = ['auth/popup-blocked', 'auth/popup-closed-by-user', 'auth/operation-not-supported-in-this-environment'];
                if (fallbackCodes.includes(err.code)) {
                    try {
                        await signInWithRedirect(auth, provider);
                    } catch (redirectErr) {
                        console.error("Google redirect fallback auth error:", redirectErr);
                        authErrorMsg.textContent = "Google sign-in failed. Please try again.";
                        authErrorMsg.style.display = 'block';
                    }
                } else {
                    authErrorMsg.textContent = "Google sign-in failed. Please try again.";
                    authErrorMsg.style.display = 'block';
                }
            }
        }
    });
}


// Pokédex entry (and regional form, if any) that evolves into a Pokémon. This is asked thousands of times per
// render, so all evolutions are indexed once, and again only when the data is reloaded.
const evolutionSources = new Map();
let evolutionSourcesRaw = null;
let evolutionSourcesDb = null;

function findEvolutionSource(idName) {
    if (evolutionSourcesRaw !== rawPokedexData || evolutionSourcesDb !== pokemonDatabase) {
        evolutionSources.clear();
        evolutionSourcesRaw = rawPokedexData;
        evolutionSourcesDb = pokemonDatabase;
        const byId = new Map(pokemonDatabase.map(x => [x.id, x]));
        // The first match wins: Pokédex order, base form before regional forms (so Persian comes from the
        // standard Meowth, and Perrserker from the Galarian one)
        for (const p of rawPokedexData) {
            const parent = byId.get(String(p.dexNr));
            if (!parent) continue;
            for (const rf of [null, ...Object.values(p.regionForms || {})]) {
                for (const match of (rf ? rf.evolutions : p.evolutions) || []) {
                    for (const id of [match.id, match.formId]) {
                        const key = id && id.toLowerCase();
                        if (key && !evolutionSources.has(key)) evolutionSources.set(key, { p, rf, match, parent });
                    }
                }
            }
        }
    }
    return evolutionSources.get(idName.toLowerCase()) || null;
}

function getEvolutionParentInfo(poke) {
    if (poke.id === "902" || (poke.idName && poke.idName.toLowerCase() === "basculegion")) {
        const basePoke = pokemonDatabase.find(x => x.id === "550");
        if (basePoke) {
            return {
                parent: basePoke,
                name: "White-Striped Basculin",
                img: `${POKE_SPRITE_BASE_URL}/10247.png`,
                candies: 50,
                item: null,
                quests: []
            };
        }
    }

    if (!rawPokedexData) return null;

    const source = findEvolutionSource(poke.idName);
    if (!source) return null;
    const { p, rf, match, parent } = source;

    let name = p.names.English;
    let imgId = p.dexNr;
    if (rf) {
        // Not cached: the PokeAPI ids can arrive after the first render
        const displayName = getRegionalFormDisplayName(rf) || p.names.English;
        const rKey = getRegionalFormKey(rf);
        name = displayName;
        imgId = (rKey ? (pokeApiIdMapping[rKey] || regionalFormPokeApiIds[rKey]) : null) || getRegionalFormPokeApiId(displayName) || getRegionalFormPokeApiId(rf.formId) || p.dexNr;
    }
    return {
        parent,
        name,
        img: `${POKE_SPRITE_BASE_URL}/${imgId}.png`,
        candies: match.candies || 50,
        item: match.item || null,
        quests: match.quests || []
    };
}

function getEvolutionParentAndCandies(poke) {
    const parentInfo = getEvolutionParentInfo(poke);
    if (parentInfo) {
        return {
            parent: parentInfo.parent,
            candies: parentInfo.candies,
            quests: parentInfo.quests || []
        };
    }
    return null;
}

function getCandyCount(baseId, candiesMap = null) {
    const candies = candiesMap || userCandies;
    if (!candies) return 0;
    if (candies[baseId] !== undefined) return Number(candies[baseId]);
    if (candies[Number(baseId)] !== undefined) return Number(candies[Number(baseId)]);
    if (candies[String(baseId)] !== undefined) return Number(candies[String(baseId)]);
    return 0;
}

function familyNeedsCandies(poke, ctx = null) {
    if (!poke) return false;
    const chain = findEvolutionChain(poke);
    if (!chain || chain.length <= 1) return false;

    const basePoke = chain[0];
    const baseId = basePoke.id;

    const caught = (ctx && ctx.caught) || caughtPokemon;
    const candies = (ctx && ctx.candies) || userCandies;

    // Check if any member in the family is missing and needs evolution candies
    let totalNeeded = 0;
    let hasMissingEvolution = false;

    chain.forEach(member => {
        const isMemberCaught = caught.has(member.id) || caught.has(Number(member.id));
        if (!isMemberCaught) {
            const parentInfo = getEvolutionParentAndCandies(member);
            if (parentInfo) {
                totalNeeded += (parentInfo.candies || 50);
                hasMissingEvolution = true;
            }
        }
    });

    if (!hasMissingEvolution) return false;

    const currentCandies = getCandyCount(baseId, candies);
    return currentCandies < totalNeeded;
}

function getCumulativeCandiesToEvolve(targetPoke, chain, caughtSet = null) {
    if (!targetPoke || !chain || chain.length <= 1) return 0;
    const targetIdx = chain.findIndex(p => String(p.id) === String(targetPoke.id));
    if (targetIdx <= 0) return 0;

    const caught = caughtSet || caughtPokemon;

    // Find the closest ancestor in the chain that is currently caught
    let caughtAncestorIdx = -1;
    for (let i = targetIdx - 1; i >= 0; i--) {
        if (caught.has(chain[i].id) || caught.has(Number(chain[i].id))) {
            caughtAncestorIdx = i;
            break;
        }
    }
    if (caughtAncestorIdx === -1) return 0;

    // Sum all candies required from that caught ancestor up to targetPoke
    let total = 0;
    for (let i = caughtAncestorIdx; i < targetIdx; i++) {
        const stagePoke = chain[i + 1];
        const pInfo = getEvolutionParentAndCandies(stagePoke);
        total += (pInfo ? pInfo.candies : 50);
    }
    return total;
}

function needsCandies(poke, ctx = null) {
    if (!poke || poke.unreleased) return false;
    const caught = (ctx && ctx.caught) || caughtPokemon;
    const transferred = (ctx && ctx.transferred) || transferredPokemon;
    const candies = (ctx && ctx.candies) || userCandies;
    const quests = (ctx && ctx.quests) || completedBuddyQuests;

    // If poke itself is caught, it is NEVER yellow
    const isCaught = caught.has(poke.id) || caught.has(Number(poke.id));
    if (isCaught) return false;

    // Green has priority! If it is ready to evolve, it's green, not yellow
    if (isReadyToEvolve(poke, ctx)) return false;

    const chain = findEvolutionChain(poke);
    if (!chain || chain.length <= 1) return false;

    const basePoke = chain[0];
    const baseId = basePoke.id;
    // If poke is the base pokemon itself, it's just a missing base
    if (String(poke.id) === String(baseId)) return false;

    const isBaseCaught = caught.has(basePoke.id) || caught.has(Number(basePoke.id));
    if (!isBaseCaught) return false;

    // If the base pokemon is transferred, evolutions do NOT show yellow
    if (isPokemonTransferred(basePoke, transferred)) return false;

    const currentCandies = getCandyCount(baseId, candies);
    const requiredCandies = getCumulativeCandiesToEvolve(poke, chain, caught);
    if (requiredCandies <= 0) return false;

    if (currentCandies < requiredCandies) return true;

    // Check if any ancestor is caught
    const targetIdx = chain.findIndex(p => String(p.id) === String(poke.id));
    if (targetIdx <= 0) return false;

    let caughtAncestorIdx = -1;
    for (let i = targetIdx - 1; i >= 0; i--) {
        if (caught.has(chain[i].id) || caught.has(Number(chain[i].id))) {
            caughtAncestorIdx = i;
            break;
        }
    }
    if (caughtAncestorIdx === -1) return false;

    // If we have enough candies and a caught ancestor, but buddy quest is incomplete, show yellow!
    for (let i = caughtAncestorIdx; i < targetIdx; i++) {
        const stagePoke = chain[i + 1];
        const pInfo = getEvolutionParentAndCandies(stagePoke);
        if (pInfo && pInfo.quests && pInfo.quests.length > 0) {
            const questKey = String(stagePoke.id);
            if (!quests.has(questKey)) {
                return true;
            }
        }
    }

    return false;
}

const parentToEvolutionsMap = new Map();
const pokeToFamilyBaseIdMap = new Map();

function buildStaticEvolutionMaps() {
    parentToEvolutionsMap.clear();
    pokeToFamilyBaseIdMap.clear();
    
    if (!pokemonDatabase || pokemonDatabase.length === 0) return;
    
    pokemonDatabase.forEach(poke => {
        // Cache family base ID
        const chain = findEvolutionChain(poke);
        if (chain && chain.length > 0) {
            pokeToFamilyBaseIdMap.set(poke.id, chain[0].id);
        }
        
        // Cache evolution parent info
        const parentInfo = getEvolutionParentAndCandies(poke);
        if (parentInfo && parentInfo.parent) {
            const parentId = String(parentInfo.parent.id);
            if (!parentToEvolutionsMap.has(parentId)) {
                parentToEvolutionsMap.set(parentId, []);
            }
            parentToEvolutionsMap.get(parentId).push({
                childId: poke.id,
                candies: parentInfo.candies
            });
        }
    });
}

function isReadyToEvolve(poke, ctx = null) {
    if (!poke || poke.unreleased) return false;
    const caught = (ctx && ctx.caught) || caughtPokemon;
    const transferred = (ctx && ctx.transferred) || transferredPokemon;
    const candies = (ctx && ctx.candies) || userCandies;
    const quests = (ctx && ctx.quests) || completedBuddyQuests;

    // The target pokemon itself must NOT be caught
    const isCaught = caught.has(poke.id) || caught.has(Number(poke.id));
    if (isCaught) return false;

    const chain = findEvolutionChain(poke);
    if (!chain || chain.length <= 1) return false;

    // Find the closest ancestor in the chain that is currently caught
    const targetIdx = chain.findIndex(p => String(p.id) === String(poke.id));
    if (targetIdx <= 0) return false;

    let caughtAncestorIdx = -1;
    for (let i = targetIdx - 1; i >= 0; i--) {
        if (caught.has(chain[i].id) || caught.has(Number(chain[i].id))) {
            caughtAncestorIdx = i;
            break;
        }
    }
    // If no ancestor in the chain is caught, cannot evolve to this pokemon
    if (caughtAncestorIdx === -1) return false;

    // Base pokemon of the family must not be transferred
    const basePoke = chain[0];
    if (isPokemonTransferred(basePoke, transferred)) return false;

    // Get family base ID and current candies
    const baseId = basePoke.id || pokeToFamilyBaseIdMap.get(poke.id);
    if (!baseId) return false;
    const currentCandies = getCandyCount(baseId, candies);

    // Calculate cumulative candies needed from closest caught ancestor up to poke
    const requiredCandies = getCumulativeCandiesToEvolve(poke, chain, caught);
    if (requiredCandies <= 0) return false;

    if (currentCandies < requiredCandies) return false;

    // Check buddy quests for any stage between caught ancestor and target
    for (let i = caughtAncestorIdx; i < targetIdx; i++) {
        const stagePoke = chain[i + 1];
        const pInfo = getEvolutionParentAndCandies(stagePoke);
        if (pInfo && pInfo.quests && pInfo.quests.length > 0) {
            const questKey = String(stagePoke.id);
            if (!quests.has(questKey)) {
                return false;
            }
        }
    }

    return true;
}

function getBuddyDistanceForFamily(family) {
    if (!family || !family.base) return undefined;
    const candidates = [
        family.base.id,
        Number(family.base.id),
        String(family.base.id),
        safeLower(family.base.name)
    ];
    if (Array.isArray(family.members)) {
        family.members.forEach(member => {
            candidates.push(member.id, Number(member.id), String(member.id), safeLower(member.name));
        });
    }
    for (const cand of candidates) {
        if (cand !== undefined && cand !== null && buddyDistances[cand] !== undefined) {
            return buddyDistances[cand];
        }
    }
    return undefined;
}

function isSpecialVersion(member) {
    const nameLower = member.name.toLowerCase();
    if (nameLower.includes('alolan') || nameLower.includes('galarian') || nameLower.includes('hisuian') || nameLower.includes('paldean')) {
        return true;
    }
    const specialIds = ["901", "903", "904", "URSALUNA", "SNEASLER", "OVERQWIL"];
    if (specialIds.includes(member.id) || specialIds.includes(member.idName)) {
        return true;
    }
    const parentInfo = getEvolutionParentInfo(member);
    if (parentInfo && (parentInfo.name.toLowerCase().includes('hisuian') || parentInfo.name.toLowerCase().includes('alolan') || parentInfo.name.toLowerCase().includes('galarian') || parentInfo.name.toLowerCase().includes('paldean') || parentInfo.name.toLowerCase().includes('white-striped'))) {
        return true;
    }
    return false;
}

function renderCandiesPane() {
    if (isPaneHidden('candies-pane')) return;
    const gridReady = document.getElementById('grid-ready-evolve');
    const gridNeedQuest = document.getElementById('grid-need-quest');
    const gridNeed = document.getElementById('grid-need-candies');
    const gridMissing = document.getElementById('grid-missing-base');
    const gridUnreleased = document.getElementById('grid-unreleased-base');
    const gridTransferred = document.getElementById('grid-transferred-base');
    const candiesSortSelect = document.getElementById('candies-sort');
    
    if (!gridReady || !gridNeed || !gridMissing || !gridTransferred) return;
    
    gridReady.innerHTML = '';
    if (gridNeedQuest) gridNeedQuest.innerHTML = '';
    gridNeed.innerHTML = '';
    gridMissing.innerHTML = '';
    if (gridUnreleased) gridUnreleased.innerHTML = '';
    gridTransferred.innerHTML = '';

    const sortOrder = candiesSortSelect ? candiesSortSelect.value : 'num-asc';
    
    // For categories that apply to full pokedex (normal, shiny, lucky, hundo, xxl, xxs, shadow, purified), use their activeSet.
    // For specialized/incomplete dex categories (mega, gmax), fall back to normal dex for Candies evolution tracking.
    const isSpecializedDex = ['mega', 'gmax'].includes(currentDexType);
    const effectiveDexType = isSpecializedDex ? 'normal' : currentDexType;
    const activeSet = (effectiveDexType === 'normal') ? caughtPokemon : (caughtCategoryPokemon[effectiveDexType] || caughtPokemon);

    // Group database by family
    const families = {};
    pokemonDatabase.forEach(poke => {
        const chain = findEvolutionChain(poke);
        const basePoke = chain[0];
        if (!families[basePoke.id]) {
            families[basePoke.id] = {
                base: basePoke,
                members: []
            };
        }
        if (!families[basePoke.id].members.some(m => m.id === poke.id)) {
            families[basePoke.id].members.push(poke);
        }
    });

    // Filter families that MUST have at least one evolution (hasEvolution) and either missing members or unreleased members
    let evolutionFamilies = Object.values(families).filter(f => {
        const hasEvolution = f.members.length > 1;
        const hasUnreleasedMember = Boolean(f.base.unreleased || f.base.releasingSoon) || f.members.some(m => Boolean(m.unreleased || m.releasingSoon));
        const hasMissingMember = f.members.some(member => !activeSet.has(member.id) && !activeSet.has(Number(member.id)) && !activeSet.has(String(member.id)));
        if (!hasEvolution || (!hasUnreleasedMember && !hasMissingMember)) return false;

        // If all evolutions (non-base stages) are already caught in activeSet, do not include in Candies pane even if base is missing
        const nonBaseMembers = f.members.filter(m => String(m.id) !== String(f.base.id));
        if (nonBaseMembers.length > 0) {
            const hasMissingEvolution = nonBaseMembers.some(m => !activeSet.has(m.id) && !activeSet.has(Number(m.id)) && !activeSet.has(String(m.id)));
            if (!hasMissingEvolution) {
                return false;
            }
        }

        return true;
    });

    // Filter by Region (currentGenFilter) if active
    if (currentGenFilter !== 'all') {
        const genNum = parseFloat(currentGenFilter);
        evolutionFamilies = evolutionFamilies.filter(f => {
            return f.base.gen === genNum || f.members.some(m => m.gen === genNum);
        });
    }

    // Filter by search query if active
    if (currentSearchQuery) {
        evolutionFamilies = evolutionFamilies.filter(f => {
            return f.members.some(member => 
                (member.name || '').toLowerCase().includes(currentSearchQuery) ||
                (member.num || '').includes(currentSearchQuery) ||
                (member.types || []).some(t => t.toLowerCase().includes(currentSearchQuery))
            );
        });
    }

    // Compute metrics for each family
    const familyDataList = evolutionFamilies.map(family => {
        const baseId = family.base.id;
        const currentCandies = (userCandies[baseId] !== undefined) ? userCandies[baseId] : ((userCandies[Number(baseId)] !== undefined) ? userCandies[Number(baseId)] : 0);
        
        let totalNeeded = 0;
        let hasPendingQuestEvolution = false;
        let pendingQuestCount = 0;

        family.members.forEach(member => {
            const isMemberCaught = activeSet.has(member.id) || activeSet.has(Number(member.id)) || activeSet.has(String(member.id));
            if (!isMemberCaught) {
                const parentInfo = getEvolutionParentAndCandies(member);
                if (parentInfo) {
                    totalNeeded += parentInfo.candies;
                    if (parentInfo.quests && parentInfo.quests.length > 0) {
                        const questDone = completedBuddyQuests.has(String(member.id));
                        if (!questDone) {
                            hasPendingQuestEvolution = true;
                            pendingQuestCount++;
                        }
                    }
                }
            }
        });
        
        const remaining = Math.max(0, totalNeeded - currentCandies);
        const baseIsCaught = activeSet.has(baseId) || activeSet.has(Number(baseId)) || activeSet.has(String(baseId));
        const buddyDist = getBuddyDistanceForFamily(family);
        const km = (buddyDist !== undefined) ? remaining * buddyDist : 0;
        
        return {
            family,
            baseId,
            currentCandies,
            totalNeeded,
            remaining,
            hasPendingQuestEvolution,
            pendingQuestCount,
            baseIsCaught,
            buddyDist,
            km
        };
    });

    // Calculate totals for summary bar
    let grandTotalKm = 0;
    let grandTotalCandies = 0;
    familyDataList.forEach(d => {
        grandTotalKm += d.km;
        grandTotalCandies += d.remaining;
    });

    const totalKmEl = document.getElementById('candies-total-km');
    const totalCandiesEl = document.getElementById('candies-total-candies');
    if (totalKmEl) totalKmEl.textContent = `${grandTotalKm.toFixed(1)} km`;
    if (totalCandiesEl) totalCandiesEl.textContent = grandTotalCandies;

    // Apply sorting
    familyDataList.sort((a, b) => {
        if (sortOrder === 'num-asc') {
            return a.family.base.id - b.family.base.id;
        } else if (sortOrder === 'name-asc') {
            return a.family.base.name.localeCompare(b.family.base.name);
        } else if (sortOrder === 'needed-desc') {
            return b.remaining - a.remaining;
        } else if (sortOrder === 'needed-asc') {
            return a.remaining - b.remaining;
        } else if (sortOrder === 'km-desc') {
            return b.km - a.km;
        } else if (sortOrder === 'km-asc') {
            return a.km - b.km;
        }
        return 0;
    });

    // Distribute into categories
    let readyCount = 0;
    let questCount = 0;
    let needCount = 0;
    let missingCount = 0;
    let unreleasedCount = 0;
    let transferredCount = 0;

    familyDataList.forEach(data => {
        const family = data.family;
        const baseId = data.baseId;
        const currentCandies = data.currentCandies;
        const totalNeeded = data.totalNeeded;
        const remaining = data.remaining;
        const baseIsCaught = data.baseIsCaught;
        const hasPendingQuest = data.hasPendingQuestEvolution;
        const hasUnreleasedMember = Boolean(family.base.unreleased || family.base.releasingSoon) || family.members.some(m => Boolean(m.unreleased || m.releasingSoon));
        const hasReleasingSoon = Boolean(family.base.releasingSoon) || family.members.some(m => Boolean(m.releasingSoon));
        
        const buddyDist = data.buddyDist;
        
        let kmText = '';
        let kmClass = 'km-success';
        if (totalNeeded === 0) {
            kmText = 'Already Fully Evolved/Caught';
            kmClass = 'km-complete';
        } else if (remaining === 0) {
            if (hasPendingQuest) {
                kmText = 'Candies ready! Complete buddy quest to evolve.';
                kmClass = 'km-quest';
            } else {
                kmText = 'Enough candies to evolve!';
                kmClass = 'km-success';
            }
        } else {
            if (buddyDist === undefined) {
                kmText = '⚠️ Distance unknown (not in API)';
                kmClass = 'km-warning';
            } else {
                const km = (remaining * buddyDist).toFixed(1);
                kmText = `Walk ${km} km (${remaining} candies needed, ${buddyDist} km each)`;
                kmClass = 'km-walk';
            }
        }

        let displayImg = family.base.img;
        let displayTitle = family.base.name;
        family.members.forEach(member => {
            const parentInfo = getEvolutionParentInfo(member);
            if (parentInfo && parentInfo.parent.id === family.base.id && parentInfo.name !== family.base.name) {
                displayImg = parentInfo.img;
                displayTitle = parentInfo.name;
            }
        });

        const isShinyView = (currentDexType === 'shiny');
        if (isShinyView) {
            const basePokeApiId = getRegionalFormPokeApiId(displayTitle) || (Number(family.base.id) === 999 ? 10263 : family.base.id);
            displayImg = `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/shiny/${basePokeApiId}.png`;
        }

        const card = document.createElement('div');
        card.className = hasReleasingSoon ? 'candy-family-card releasing-soon' : (hasUnreleasedMember ? 'candy-family-card unreleased' : 'candy-family-card');
        const isTransf = transferredPokemon.has(baseId) || transferredPokemon.has(Number(baseId)) || transferredPokemon.has(String(baseId));
        card.innerHTML = `
            <div class="family-header">
                <div class="family-header-interactive" style="display: flex; align-items: center; gap: 0.75rem; flex-grow: 1; cursor: pointer;" title="View ${displayTitle} details">
                    <img src="${thumb(displayImg)}" alt="${displayTitle}" loading="lazy" class="family-base-img" onerror="this.src='${family.base.img}'">
                    <div class="family-info">
                        <h3 class="family-title">
                            ${displayTitle}
                            ${hasReleasingSoon ? `<span class="releasing-soon-badge-tag" style="margin-left: 6px; vertical-align: middle; color: #ff8c66; font-size: 0.85rem;" title="Upcoming Debut: ${family.base.releaseDate || 'Soon'}"><i class="fa-solid fa-hourglass-half"></i></span>` : (hasUnreleasedMember ? `<span class="unreleased-badge-tag" style="margin-left: 6px; vertical-align: middle;" title="Unreleased"><i class="fa-solid fa-lock"></i></span>` : '')}
                            ${isShinyView && !canPokemonBeShiny(family.base) ? `<span class="no-shiny-available-badge" title="Shiny not available in Pokémon GO"><i class="fa-solid fa-lock"></i> No Shiny</span>` : ''}
                            <i class="fa-solid fa-arrow-up-right-from-square" style="font-size: 0.65rem; opacity: 0.4; margin-left: 3px;"></i>
                        </h3>
                        <div class="family-buddy-dist">${buddyDist !== undefined ? `Buddy: ${buddyDist} km/candy` : 'Buddy distance: Unknown'}</div>
                    </div>
                </div>
                <div class="candy-input-wrapper">
                    <img src="https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/rare-candy.png" class="candy-icon">
                    <input type="number" min="0" value="${currentCandies}" class="candy-count-input" data-family-id="${baseId}" placeholder="0">
                </div>
            </div>
            
            <div class="family-stages">
                ${family.members.map(member => {
                    const isCaught = activeSet.has(member.id) || activeSet.has(Number(member.id)) || activeSet.has(String(member.id));
                    const isMemberTransf = transferredPokemon.has(member.id) || transferredPokemon.has(Number(member.id)) || transferredPokemon.has(String(member.id));
                    const parentInfo = getEvolutionParentAndCandies(member);
                    const candyCost = parentInfo ? parentInfo.candies : 0;
                    const hasQuest = parentInfo && parentInfo.quests && parentInfo.quests.length > 0;
                    const isQuestDone = completedBuddyQuests.has(String(member.id));
                    const questText = hasQuest ? formatQuestName(parentInfo.quests[0]) : '';
                    const isReleasingSoonMember = Boolean(member.releasingSoon);
                    const isUnreleasedMember = Boolean(member.unreleased || member.releasingSoon);
                    
                    const isBase = member.id === family.base.id;
                    const actionButton = (isBase && isCaught) ? `
                        <button class="transferred-inline-toggle" title="Toggle Transferred Status" style="margin-left: auto; margin-right: 0.25rem; background: ${isMemberTransf ? 'rgba(59, 130, 246, 0.15)' : 'rgba(255,255,255,0.04)'}; border: 1px solid ${isMemberTransf ? 'rgba(59, 130, 246, 0.4)' : 'rgba(255,255,255,0.1)'}; color: ${isMemberTransf ? '#60a5fa' : '#94a3b8'}; border-radius: 4px; padding: 2px 6px; font-size: 0.62rem; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 3px; transition: all 0.2s; outline: none; text-decoration: none !important;" data-family-id="${baseId}">
                            <i class="fa-solid fa-right-left"></i>
                            <span>Transferred</span>
                        </button>
                    ` : '';

                    const questButton = (!isCaught && hasQuest) ? `
                        <button class="quest-inline-toggle ${isQuestDone ? 'done' : 'pending'}" title="${isQuestDone ? 'Buddy Quest complete: ' + questText : 'Buddy Quest pending: ' + questText}" style="margin-left: auto; margin-right: 0.25rem; background: ${isQuestDone ? 'rgba(16, 185, 129, 0.18)' : 'rgba(255,255,255,0.04)'}; border: 1px solid ${isQuestDone ? 'rgba(16, 185, 129, 0.5)' : 'rgba(255,255,255,0.12)'}; color: ${isQuestDone ? 'var(--accent-green)' : '#94a3b8'}; border-radius: 4px; padding: 2px 6px; font-size: 0.62rem; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 3px; transition: all 0.2s; outline: none;" data-poke-id="${member.id}">
                            <i class="fa-solid ${isQuestDone ? 'fa-check' : 'fa-scroll'}"></i>
                            <span>${isQuestDone ? 'Quest Done' : 'Quest'}</span>
                        </button>
                    ` : '';
                    
                    let stageDisplayName = isBase ? displayTitle : member.name;
                    const stageCanShiny = canPokemonBeShiny(member);
                    const shinyWarningTag = (isShinyView && !stageCanShiny) ? `<span class="no-shiny-available-badge" style="margin-left: 4px; font-size: 0.58rem; padding: 1px 4px;" title="Shiny not available in Pokémon GO"><i class="fa-solid fa-lock"></i> No Shiny</span>` : '';

                    const stageClass = isReleasingSoonMember ? 'releasing-soon-stage' : (isUnreleasedMember ? 'unreleased-stage' : '');
                    const stageIcon = isMemberTransf ? 'fa-right-left' : (isCaught ? 'fa-circle-check' : (isReleasingSoonMember ? 'fa-hourglass-half' : (isUnreleasedMember ? 'fa-lock' : 'fa-circle-xmark')));

                    return `
                        <div class="family-stage-item ${isCaught ? 'caught' : 'missing'} ${stageClass}" data-poke-id="${member.id}" style="${isMemberTransf ? 'opacity: 0.45; filter: grayscale(40%); text-decoration: none !important;' : ''}" title="View ${member.name} details">
                            <span class="stage-caught-status">
                                <i class="fa-solid ${stageIcon}"></i>
                            </span>
                            <span class="stage-name" style="${isBase && isCaught ? 'flex-grow: 0;' : ''}">${stageDisplayName}</span>
                            ${shinyWarningTag}
                            ${actionButton}
                            ${questButton}
                            ${candyCost > 0 ? `<span class="stage-cost" style="${actionButton || questButton ? '' : 'margin-left: auto;'}"><i class="fa-solid fa-candy-cane"></i> ${candyCost}</span>` : ''}
                        </div>
                    `;
                }).join('')}
            </div>

            <div class="family-calculation-result ${kmClass}">
                ${kmText}
            </div>
        `;

        const inlineToggles = card.querySelectorAll('.transferred-inline-toggle');
        inlineToggles.forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                const wasActive = transferredPokemon.has(baseId) || transferredPokemon.has(Number(baseId));
                if (!wasActive) {
                    transferredPokemon.add(baseId);
                    transferredPokemon.add(Number(baseId));
                } else {
                    transferredPokemon.delete(baseId);
                    transferredPokemon.delete(Number(baseId));
                    transferredPokemon.delete(String(baseId));
                }
                saveTransferredState();
                renderPokedex();
                renderMissingSummary();
                renderCandiesPane();
                updateDashboardStats();
                updateRegionStatsBadge();
            });
        });

        // Quest completion toggle button
        const questToggles = card.querySelectorAll('.quest-inline-toggle');
        questToggles.forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                const pokeId = String(btn.getAttribute('data-poke-id'));
                if (completedBuddyQuests.has(pokeId)) {
                    completedBuddyQuests.delete(pokeId);
                } else {
                    completedBuddyQuests.add(pokeId);
                }
                saveBuddyQuestState();
                renderPokedex();
                renderMissingSummary();
                renderCandiesPane();
            });
        });

        // Click header (image/name) to open base Pokemon modal
        const headerInteractive = card.querySelector('.family-header-interactive');
        if (headerInteractive) {
            headerInteractive.addEventListener('click', () => {
                openModal(family.base.id);
            });
        }

        // Click individual evolution stages to open that specific Pokemon modal
        const stageItems = card.querySelectorAll('.family-stage-item[data-poke-id]');
        stageItems.forEach(stg => {
            stg.addEventListener('click', (e) => {
                // Ignore if clicked on the inline toggle or quest button
                if (e.target.closest('.transferred-inline-toggle') || e.target.closest('.quest-inline-toggle')) return;
                const pokeId = stg.getAttribute('data-poke-id');
                if (pokeId) openModal(pokeId);
            });
        });

        const input = card.querySelector('.candy-count-input');
        if (friendViewModeActive && input) {
            input.disabled = true;
            input.title = "Read-Only in Friend View Mode";
        }
        
        input.addEventListener('input', (e) => {
            const val = parseInt(e.target.value) || 0;
            userCandies[baseId] = val;
            saveCandyState(true);
        });
        
        input.addEventListener('blur', () => {
            saveCandyState(false);
            renderCandiesPane();
            renderPokedex(true);
        });
        
        input.addEventListener('change', () => {
            saveCandyState(false);
            renderCandiesPane();
            renderPokedex(true);
        });

        // Append to appropriate grid
        if (isTransf) {
            gridTransferred.appendChild(card);
            transferredCount++;
        } else if (hasUnreleasedMember) {
            if (gridUnreleased) {
                gridUnreleased.appendChild(card);
                unreleasedCount++;
            } else {
                gridMissing.appendChild(card);
                missingCount++;
            }
        } else if (!baseIsCaught) {
            gridMissing.appendChild(card);
            missingCount++;
        } else if (remaining === 0) {
            if (hasPendingQuest && gridNeedQuest) {
                gridNeedQuest.appendChild(card);
                questCount++;
            } else {
                gridReady.appendChild(card);
                readyCount++;
            }
        } else if (data.isLevel4Locked && gridLevel4Locked) {
            gridLevel4Locked.appendChild(card);
            level4LockedCount++;
        } else {
            gridNeed.appendChild(card);
            needCount++;
        }
    });

    // Hide/Show category sections based on count
    document.getElementById('cat-ready-evolve').style.display = readyCount > 0 ? 'block' : 'none';
    const catNeedQuest = document.getElementById('cat-need-quest');
    if (catNeedQuest) catNeedQuest.style.display = questCount > 0 ? 'block' : 'none';
    document.getElementById('cat-need-candies').style.display = needCount > 0 ? 'block' : 'none';
    document.getElementById('cat-missing-base').style.display = missingCount > 0 ? 'block' : 'none';
    const catUnreleased = document.getElementById('cat-unreleased-base');
    if (catUnreleased) catUnreleased.style.display = unreleasedCount > 0 ? 'block' : 'none';
    document.getElementById('cat-transferred-base').style.display = transferredCount > 0 ? 'block' : 'none';
}

// ==========================================================================

// ==========================================================================
// MEGA TYPE COVERAGE HELPER
// ==========================================================================
function updateMegaTypeCoverage(allMegaForms) {
    const badgeEl = document.getElementById('mega-coverage-badge');
    const uncoveredCountEl = document.getElementById('mega-uncovered-count');
    const coveredCountEl = document.getElementById('mega-covered-count');
    const uncoveredListEl = document.getElementById('mega-uncovered-types-list');
    const coveredListEl = document.getElementById('mega-covered-types-list');
    const filterFavsBtn = document.getElementById('btn-filter-mega-favorites');

    if (filterFavsBtn) {
        if (megaFavoritesOnly) {
            filterFavsBtn.classList.add('active');
            filterFavsBtn.style.background = 'rgba(251, 191, 36, 0.25)';
            filterFavsBtn.style.borderColor = 'rgba(251, 191, 36, 0.6)';
            filterFavsBtn.style.color = '#fbbf24';
        } else {
            filterFavsBtn.classList.remove('active');
            filterFavsBtn.style.background = '';
            filterFavsBtn.style.borderColor = '';
            filterFavsBtn.style.color = '';
        }
    }

    if (!badgeEl || !uncoveredListEl || !coveredListEl) return;

    // Find all types covered by favorited Megas
    // Map of type -> array of favorite mega forms that cover it
    const coveredTypeMap = {};
    ALL_POKEMON_TYPES.forEach(t => { coveredTypeMap[t] = []; });

    allMegaForms.forEach(form => {
        const isFav = userMegaFavorites.has(form.formStateId) || userMegaFavorites.has(String(form.basePoke.id));
        if (isFav) {
            megaBoostTypes(form.name, form.types).forEach(t => {
                const lower = t.toLowerCase();
                if (coveredTypeMap[lower]) {
                    coveredTypeMap[lower].push(form);
                }
            });
        }
    });

    const coveredTypes = ALL_POKEMON_TYPES.filter(t => coveredTypeMap[t].length > 0);
    const uncoveredTypes = ALL_POKEMON_TYPES.filter(t => coveredTypeMap[t].length === 0);

    badgeEl.textContent = `${coveredTypes.length} / ${ALL_POKEMON_TYPES.length}`;
    if (coveredTypes.length === ALL_POKEMON_TYPES.length) {
        badgeEl.style.background = 'rgba(16, 185, 129, 0.25)';
        badgeEl.style.color = 'var(--accent-green)';
    } else {
        badgeEl.style.background = 'rgba(236, 72, 153, 0.2)';
        badgeEl.style.color = '#ec4899';
    }

    if (uncoveredCountEl) uncoveredCountEl.textContent = uncoveredTypes.length;
    if (coveredCountEl) coveredCountEl.textContent = coveredTypes.length;

    // Render Uncovered Badges (compact)
    if (uncoveredTypes.length === 0) {
        uncoveredListEl.innerHTML = '<span style="color: var(--accent-green); font-size: 0.72rem; font-weight: 600;"><i class="fa-solid fa-trophy"></i> All 18 Types Covered!</span>';
    } else {
        uncoveredListEl.innerHTML = uncoveredTypes.map(t => `
            <span class="type-badge type-${t}" style="font-size: 0.62rem; padding: 2px 6px; border-radius: 4px; text-transform: capitalize; opacity: 0.9; line-height: 1.1;">
                ${t}
            </span>
        `).join('');
    }

    // Render Covered Badges (compact)
    if (coveredTypes.length === 0) {
        coveredListEl.innerHTML = '<span style="color: #64748b; font-size: 0.72rem; font-style: italic;">None yet (click ★ on Megas)</span>';
    } else {
        coveredListEl.innerHTML = coveredTypes.map(t => {
            const megas = coveredTypeMap[t];
            const tooltipNames = megas.map(m => m.name).join(', ');
            return `
                <span class="type-badge type-${t}" title="Covered by: ${tooltipNames}" style="font-size: 0.62rem; padding: 2px 6px; border-radius: 4px; text-transform: capitalize; display: inline-flex; align-items: center; gap: 3px; line-height: 1.1; border: 1px solid rgba(16, 185, 129, 0.8);">
                    <i class="fa-solid fa-check" style="font-size: 0.55rem; color: #10b981;"></i>
                    <span>${t}</span>
                    ${megas.length > 1 ? `<span style="background: rgba(0,0,0,0.35); font-size: 0.55rem; padding: 0 3px; border-radius: 6px;">${megas.length}</span>` : ''}
                </span>
            `;
        }).join('');
    }
}

// MEGA ENERGY & MEGA LEVEL 4 CALCULATOR
// ==========================================================================
function renderMegaEnergyPane() {
    if (isPaneHidden('candies-pane')) return;
    const gridReady = document.getElementById('grid-mega-ready-unlock');
    const gridNeed = document.getElementById('grid-mega-need-energy');
    const gridLevel4Locked = document.getElementById('grid-mega-level4-locked');
    const gridMissing = document.getElementById('grid-mega-missing');
    const gridCompleted = document.getElementById('grid-mega-completed');
    const gridUnreleased = document.getElementById('grid-mega-unreleased');
    const megaSortSelect = document.getElementById('mega-sort');

    if (!gridReady || !gridNeed || !gridMissing || !gridCompleted) return;

    gridReady.innerHTML = '';
    gridNeed.innerHTML = '';
    if (gridLevel4Locked) gridLevel4Locked.innerHTML = '';
    gridMissing.innerHTML = '';
    gridCompleted.innerHTML = '';
    if (gridUnreleased) gridUnreleased.innerHTML = '';

    const sortOrder = megaSortSelect ? megaSortSelect.value : 'num-asc';

    // 1. Gather all Mega / Primal forms from rawPokedexData or pokemonDatabase fallback
    const megaForms = [];
    const processedKeys = new Set();

    if (rawPokedexData && Array.isArray(rawPokedexData)) {
        rawPokedexData.forEach(rawP => {
            if (rawP.megaEvolutions && typeof rawP.megaEvolutions === 'object' && !Array.isArray(rawP.megaEvolutions)) {
                const baseDbPoke = pokemonDatabase.find(p => Number(p.id) === Number(rawP.dexNr)) || {
                    id: String(rawP.dexNr),
                    num: String(rawP.dexNr).padStart(3, '0'),
                    name: rawP.names?.English || `Pokemon #${rawP.dexNr}`,
                    img: `${POKE_SPRITE_BASE_URL}/${rawP.dexNr}.png`,
                    gen: rawP.generation || 1
                };

                Object.keys(rawP.megaEvolutions).forEach(megaKey => {
                    if (processedKeys.has(megaKey)) return;
                    processedKeys.add(megaKey);

                    const mData = rawP.megaEvolutions[megaKey] || {};
                    const sufMatch = megaKey.match(/_([A-Z])$/i);
                    const suffix = sufMatch ? sufMatch[1].toUpperCase() : megaKey.replace(/^.*_MEGA_?/, '');
                    const isPrimal = megaKey.includes('PRIMAL');
                    const defaultName = isPrimal ? `Primal ${baseDbPoke.name}` : `Mega ${baseDbPoke.name}${suffix ? ' ' + suffix : ''}`;
                    const displayName = (mData.names && mData.names.English) || defaultName;

                    // Form state ID: e.g. "6_MEGA_X", "6_MEGA_Y", "150_MEGA_X", "150_MEGA_Y", "26_MEGA_X", "26_MEGA_Y", "3", "382", etc.
                    const formStateId = suffix ? `${baseDbPoke.id}_MEGA_${suffix}` : String(baseDbPoke.id);

                    // Lookup PokeAPI official artwork ID
                    const lookupKey = isPrimal
                        ? `${safeLower(baseDbPoke.name)}-primal`
                        : `${safeLower(baseDbPoke.name)}-mega${suffix ? '-' + suffix.toLowerCase() : ''}`;
                    
                    const mappedPokeApiId = getMegaPokeApiIdFallback(lookupKey) || getMegaPokeApiIdFallback(`${safeLower(baseDbPoke.name)}-mega`);
                    const isShinyView = (currentDexType === 'shiny');

                    let formImg = '';
                    if (mappedPokeApiId) {
                        formImg = isShinyView
                            ? `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/shiny/${mappedPokeApiId}.png`
                            : `${POKE_SPRITE_BASE_URL}/${mappedPokeApiId}.png`;
                    } else if (mData.assets && mData.assets.image) {
                        formImg = (isShinyView && mData.assets.shinyImage) ? mData.assets.shinyImage : mData.assets.image;
                    } else {
                        formImg = isShinyView
                            ? `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/shiny/${baseDbPoke.id}.png`
                            : `${POKE_SPRITE_BASE_URL}/${baseDbPoke.id}.png`;
                    }

                    // Buddy distance for base pokemon
                    let buddyDist = buddyDistances[baseDbPoke.id] ?? buddyDistances[Number(baseDbPoke.id)] ?? buddyDistances[String(baseDbPoke.id)] ?? buddyDistances[safeLower(baseDbPoke.name)];
                    if (buddyDist === undefined) {
                        const chain = findEvolutionChain(baseDbPoke);
                        if (chain && chain[0]) {
                            const baseF = chain[0];
                            buddyDist = buddyDistances[baseF.id] ?? buddyDistances[Number(baseF.id)] ?? buddyDistances[safeLower(baseF.name)];
                        }
                    }
                    if (buddyDist === undefined) {
                        buddyDist = 3;
                    }

                    // Energy gained per candy = Buddy km * 5
                    const energyPerWalk = Math.max(5, buddyDist * 5);

                    // Check Mega Evolution Attack info from Bulbapedia mapping
                    const cleanKey = displayName.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
                    const attackInfo = megaAttacksDatabase[formStateId] || megaAttacksDatabase[cleanKey] || megaAttacksDatabase[String(baseDbPoke.id)] || null;
                    const megaAttackName = attackInfo ? attackInfo.attack : null;
                    const isLevel4Locked = isPrimal ? true : (attackInfo ? Boolean(attackInfo.isAttackNA) : false);

                    // Mega Types
                    const formTypes = [
                        mData.primaryType && mData.primaryType.names ? mData.primaryType.names.English.toLowerCase() : (mData.primaryType && mData.primaryType.type ? mData.primaryType.type.replace('POKEMON_TYPE_', '').toLowerCase() : null),
                        mData.secondaryType && mData.secondaryType.names ? mData.secondaryType.names.English.toLowerCase() : (mData.secondaryType && mData.secondaryType.type ? mData.secondaryType.type.replace('POKEMON_TYPE_', '').toLowerCase() : null)
                    ].filter(Boolean);

                    megaForms.push({
                        formStateId,
                        megaKey,
                        suffix,
                        basePoke: baseDbPoke,
                        dexNr: Number(rawP.dexNr),
                        name: displayName,
                        types: formTypes.length > 0 ? formTypes : (baseDbPoke.types || []),
                        img: formImg,
                        buddyDist,
                        energyPerWalk,
                        energyCost: mData.energyCost || 200,
                        isPrimal,
                        megaAttack: megaAttackName,
                        isLevel4Locked,
                        isUnreleased: Boolean(baseDbPoke.unreleased || baseDbPoke.releasingSoon)
                    });
                });
            }
        });
    }

    // Fallback if rawPokedexData not yet ready
    if (megaForms.length === 0 && pokemonDatabase) {
        pokemonDatabase.filter(p => p.mega).forEach(p => {
            const buddyDist = buddyDistances[p.id] ?? 3;
            const energyPerWalk = buddyDist * 5;
            const isShinyView = (currentDexType === 'shiny');
            const isPrimal = p.name.toLowerCase().includes('kyogre') || p.name.toLowerCase().includes('groudon');
            const lookupKey = isPrimal ? `${safeLower(p.name)}-primal` : `${safeLower(p.name)}-mega`;
            const mappedId = getMegaPokeApiIdFallback(lookupKey) || p.id;
            const formImg = isShinyView
                ? `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/shiny/${mappedId}.png`
                : `${POKE_SPRITE_BASE_URL}/${mappedId}.png`;

            const fallbackName = isPrimal ? `Primal ${p.name}` : `Mega ${p.name}`;
            const cleanKeyFallback = fallbackName.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
            const attackInfoFallback = megaAttacksDatabase[String(p.id)] || megaAttacksDatabase[cleanKeyFallback] || null;
            const fallbackAttack = attackInfoFallback ? attackInfoFallback.attack : null;
            const fallbackL4Locked = isPrimal ? true : (attackInfoFallback ? Boolean(attackInfoFallback.isAttackNA) : false);

            megaForms.push({
                formStateId: String(p.id),
                megaKey: `${p.name.toUpperCase()}_MEGA`,
                suffix: '',
                basePoke: p,
                dexNr: Number(p.id),
                name: fallbackName,
                types: p.types || [],
                img: formImg,
                buddyDist,
                energyPerWalk,
                energyCost: 200,
                isPrimal: isPrimal,
                megaAttack: fallbackAttack,
                isLevel4Locked: fallbackL4Locked,
                isUnreleased: Boolean(p.unreleased)
            });
        });
    }

    // 2. Filter by Search Query
    let filteredList = megaForms;
    if (currentSearchQuery) {
        filteredList = filteredList.filter(m =>
            m.name.toLowerCase().includes(currentSearchQuery) ||
            m.basePoke.name.toLowerCase().includes(currentSearchQuery) ||
            String(m.dexNr).includes(currentSearchQuery) ||
            (m.types && m.types.some(t => t.toLowerCase().includes(currentSearchQuery)))
        );
    }

    // 3. Compute Metrics for each Mega Form
    const GOAL_ENERGY = 5000;
    const megaCaughtSet = caughtCategoryPokemon.mega || new Set();

    const megaDataList = filteredList.map(item => {
        // Current Energy: keyed by formStateId or baseId
        const currentEnergy = userMegaEnergy[item.formStateId] ?? userMegaEnergy[item.basePoke.id] ?? 0;
        const hasLevel3 = userMegaLevel3.has(item.formStateId) || userMegaLevel3.has(String(item.basePoke.id));
        const hasLevel4 = userMegaLevel4.has(item.formStateId) || userMegaLevel4.has(String(item.basePoke.id));

        // Is caught in Mega Dex? Check specific form ID, baseId, or generic mega prefix
        let isCaughtMega = megaCaughtSet.has(item.formStateId) || megaCaughtSet.has(Number(item.formStateId)) ||
            megaCaughtSet.has(item.basePoke.id) || megaCaughtSet.has(Number(item.basePoke.id)) ||
            megaCaughtSet.has(String(item.basePoke.id)) || megaCaughtSet.has(item.megaKey);
        if (!isCaughtMega && item.suffix) {
            isCaughtMega = megaCaughtSet.has(`${item.basePoke.id}_MEGA_${item.suffix}`);
        }

        const isFavorite = userMegaFavorites.has(item.formStateId) || userMegaFavorites.has(String(item.basePoke.id));
        const energyNeeded = Math.max(0, GOAL_ENERGY - currentEnergy);
        const walksNeeded = Math.ceil(energyNeeded / item.energyPerWalk);
        const kmNeeded = energyNeeded > 0 ? (walksNeeded * item.buddyDist) : 0;

        return {
            ...item,
            isFavorite,
            currentEnergy,
            hasLevel3,
            hasLevel4,
            isCaughtMega,
            energyNeeded,
            walksNeeded,
            kmNeeded
        };
    });

    // Update Mega Type Coverage UI (computed across all mega forms)
    updateMegaTypeCoverage(megaForms);

    // Filter by Favorites Only if toggled
    const displayMegaList = megaFavoritesOnly ? megaDataList.filter(m => m.isFavorite) : megaDataList;

    // 4. Calculate Totals for Summary Bar
    let totalMegaKm = 0;
    let totalMegaEnergyNeeded = 0;
    let completedCount = 0;

    megaDataList.forEach(d => {
        if (d.hasLevel4) {
            completedCount++;
        } else {
            totalMegaKm += d.kmNeeded;
            totalMegaEnergyNeeded += d.energyNeeded;
        }
    });

    const totalKmEl = document.getElementById('mega-total-km');
    const totalEnergyNeededEl = document.getElementById('mega-total-energy-needed');
    const totalCompletedEl = document.getElementById('mega-total-completed');

    if (totalKmEl) totalKmEl.textContent = `${totalMegaKm.toFixed(1)} km`;
    if (totalEnergyNeededEl) totalEnergyNeededEl.textContent = totalMegaEnergyNeeded.toLocaleString();
    if (totalCompletedEl) totalCompletedEl.textContent = `${completedCount} / ${megaDataList.length}`;

    // 5. Apply Sorting
    displayMegaList.sort((a, b) => {
        if (sortOrder === 'num-asc') {
            return a.dexNr - b.dexNr;
        } else if (sortOrder === 'name-asc') {
            return a.name.localeCompare(b.name);
        } else if (sortOrder === 'energy-needed-desc') {
            return b.energyNeeded - a.energyNeeded;
        } else if (sortOrder === 'energy-needed-asc') {
            return a.energyNeeded - b.energyNeeded;
        } else if (sortOrder === 'km-desc') {
            return b.kmNeeded - a.kmNeeded;
        } else if (sortOrder === 'km-asc') {
            return a.kmNeeded - b.kmNeeded;
        }
        return 0;
    });

    // 6. Distribute into Categories
    const gridNeedLevel3 = document.getElementById('grid-mega-need-level3');
    if (gridNeedLevel3) gridNeedLevel3.innerHTML = '';

    let readyCount = 0;
    let needLevel3Count = 0;
    let needCount = 0;
    let level4LockedCount = 0;
    let missingCount = 0;
    let completedSectionCount = 0;
    let unreleasedCount = 0;

    displayMegaList.forEach(data => {
        const card = document.createElement('div');
        card.className = data.isUnreleased ? 'candy-family-card mega-family-card unreleased' : 'candy-family-card mega-family-card';
        card.style.position = 'relative';

        // Calculation message
        let kmText = '';
        let kmClass = 'km-walk';
        const formNoun = data.isPrimal ? 'Primal' : 'Mega';
        if (data.hasLevel4) {
            kmText = `🏆 ${formNoun} Level 4 Complete (Goal Mastered!)`;
            kmClass = 'km-complete';
        } else if (data.energyNeeded === 0) {
            if (!data.hasLevel3) {
                kmText = `Energy ready! Reach ${formNoun} Level 3 to proceed.`;
                kmClass = 'km-quest';
            } else {
                kmText = `Enough ${formNoun} Energy to unlock Level 4!`;
                kmClass = 'km-success';
            }
        } else {
            kmText = `Walk ${data.kmNeeded.toFixed(1)} km (${data.energyNeeded} energy needed, +${data.energyPerWalk} per ${data.buddyDist} km)`;
            kmClass = 'km-walk';
        }

        const isShinyView = (currentDexType === 'shiny');

        card.innerHTML = `
            <div class="family-header">
                <div class="family-header-interactive" style="display: flex; align-items: center; gap: 0.75rem; flex-grow: 1; cursor: pointer;" title="View details for ${data.name}">
                    <img src="${thumb(data.img)}" alt="${data.name}" loading="lazy" class="family-base-img" onerror="this.src='${POKE_SPRITE_BASE_URL}/${data.basePoke.id}.png'">
                    <div class="family-info">
                        <h3 class="family-title">
                            ${data.name.replace(/^Mega\s+/i, '')}
                            ${data.isUnreleased ? `<span class="unreleased-badge-tag" style="margin-left: 6px; vertical-align: middle;" title="Unreleased"><i class="fa-solid fa-lock"></i></span>` : ''}
                            <i class="fa-solid fa-arrow-up-right-from-square" style="font-size: 0.65rem; opacity: 0.4; margin-left: 3px;"></i>
                        </h3>
                        <div class="family-buddy-dist" style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-top: 3px;">
                            <span style="flex-basis: 100%;">Buddy: ${data.buddyDist} km</span>
                            <div class="types-container" style="display: inline-flex; gap: 4px; width: auto; justify-content: flex-start;">
                                ${(data.types || []).map(t => `<span class="type-badge type-${t}" style="font-size: 0.6rem; padding: 2px 6px; border-radius: 4px;">${t}</span>`).join('')}${megaBoostTypes(data.name, data.types).filter(t => !(data.types || []).map(x => safeLower(x)).includes(t)).map(t => `<span class="type-badge type-${t}" title="Bonus type" style="font-size: 0.6rem; padding: 2px 6px; border-radius: 4px; opacity: 0.75; border: 1px dashed rgba(255,255,255,0.6);">+${t}</span>`).join('')}
                            </div>
                        </div>
                    </div>
                </div>
                <!-- Discreet Top-Right Corner Favorite Star Button -->
                <button class="mega-favorite-btn ${data.isFavorite ? 'favorited' : ''}" data-form-id="${data.formStateId}" title="${data.isFavorite ? 'Favorited Mega (click to unfavorite)' : 'Favorite Mega (click to cover types)'}">
                    <i class="fa-${data.isFavorite ? 'solid' : 'regular'} fa-star"></i>
                </button>

                <div class="candy-input-wrapper mega-energy-input-wrapper">
                    <img src="https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/rare-candy.png" class="candy-icon" style="filter: hue-rotate(290deg);" title="${formNoun} Energy">
                    <input type="number" min="0" max="9999" value="${data.currentEnergy}" class="candy-count-input mega-energy-count-input" data-form-id="${data.formStateId}" placeholder="0" style="color: #ec4899;">
                </div>
            </div>

            <!-- Stages list styled exactly like Candies Calculator -->
            <div class="family-stages">
                <!-- Stage 1: Mega/Primal Form Caught Status in Mega Dex -->
                <div class="family-stage-item ${data.isCaughtMega ? 'caught' : 'missing'}" style="cursor: pointer;" title="${formNoun} Dex Registration">
                    <span class="stage-caught-status">
                        <i class="fa-solid ${data.isCaughtMega ? 'fa-circle-check' : 'fa-circle-xmark'}"></i>
                    </span>
                    <span class="stage-name">${data.isCaughtMega ? `${formNoun} Form Caught` : `Missing in ${formNoun} Dex`}</span>
                </div>

                <!-- Stage 2: Level 3 Milestone -->
                <div class="family-stage-item ${data.hasLevel3 ? 'caught' : 'missing'}" style="cursor: default;">
                    <span class="stage-caught-status">
                        <i class="fa-solid ${data.hasLevel3 ? 'fa-circle-check' : 'fa-circle'}"></i>
                    </span>
                    <span class="stage-name">${formNoun} Level 3 Achieved</span>
                    <button class="quest-inline-toggle mega-l3-btn ${data.hasLevel3 ? 'done' : 'pending'}" style="margin-left: auto; background: ${data.hasLevel3 ? 'rgba(16, 185, 129, 0.18)' : 'rgba(255,255,255,0.04)'}; border: 1px solid ${data.hasLevel3 ? 'rgba(16, 185, 129, 0.5)' : 'rgba(255,255,255,0.12)'}; color: ${data.hasLevel3 ? 'var(--accent-green)' : '#94a3b8'}; border-radius: 4px; padding: 2px 6px; font-size: 0.62rem; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 3px;" data-form-id="${data.formStateId}">
                        <i class="fa-solid ${data.hasLevel3 ? 'fa-check' : 'fa-circle-up'}"></i>
                        <span>${data.hasLevel3 ? 'Has Level 3' : 'Level 3'}</span>
                    </button>
                </div>

                ${data.isLevel4Locked ? `
                    <!-- Level 4 Not Released / Not Applicable -->
                    <div style="margin-top: 4px; padding: 5px 8px; border-radius: 6px; background: rgba(245, 158, 11, 0.12); border: 1px solid rgba(245, 158, 11, 0.3); display: flex; align-items: center; justify-content: space-between; font-size: 0.68rem; font-weight: 800; color: #f59e0b;">
                        <span><i class="fa-solid fa-lock"></i> ${data.isPrimal ? 'Primal Level 4 Not Applicable' : 'Mega Level 4 Not Released'}</span>
                        <span style="opacity: 0.8; font-size: 0.62rem; font-weight: 600;">${data.isPrimal ? 'No Plus Move' : 'Attack N/A'}</span>
                    </div>
                ` : `
                    <!-- Stage 3: Level 4 Milestone (Ultimate Goal) -->
                    <div class="family-stage-item ${data.hasLevel4 ? 'caught' : 'missing'}" style="cursor: default;">
                        <span class="stage-caught-status">
                            <i class="fa-solid ${data.hasLevel4 ? 'fa-award' : 'fa-circle'}"></i>
                        </span>
                        <span class="stage-name" style="font-weight: 700;">${formNoun} Level 4 (Max)</span>
                        <span class="stage-cost" style="margin-left: auto; background: rgba(236, 72, 153, 0.15); color: #ec4899; font-weight: 700; border: 1px solid rgba(236, 72, 153, 0.3);">
                            <i class="fa-solid fa-dna"></i> 5000
                        </span>
                    </div>

                    <!-- Stage 4: Set Level 4 Full Width Button -->
                    <div style="margin-top: 2px;">
                        <button class="transferred-inline-toggle mega-l4-btn" style="width: 100%; justify-content: center; padding: 6px 10px; font-size: 0.72rem; font-weight: 700; border-radius: 6px; cursor: pointer; display: flex; align-items: center; gap: 6px; transition: all 0.2s ease; background: ${data.hasLevel4 ? 'rgba(96, 165, 250, 0.22)' : 'rgba(255,255,255,0.05)'}; border: 1px solid ${data.hasLevel4 ? 'rgba(96, 165, 250, 0.6)' : 'rgba(255,255,255,0.12)'}; color: ${data.hasLevel4 ? '#60a5fa' : '#94a3b8'};" data-form-id="${data.formStateId}">
                            <i class="fa-solid ${data.hasLevel4 ? 'fa-trophy' : 'fa-flag-checkered'}"></i>
                            <span>${data.hasLevel4 ? 'Level 4 Completed' : 'Set Level 4'}</span>
                        </button>
                    </div>
                `}
            </div>

            <!-- Calculation result box styled exactly like Candies Calculator -->
            <div class="family-calculation-result ${kmClass}">
                ${kmText}
            </div>
        `;

        // Click header image/name to open base Pokemon modal
        const headerInteractive = card.querySelector('.family-header-interactive');
        if (headerInteractive) {
            headerInteractive.addEventListener('click', () => {
                openModal(data.basePoke.id);
            });
        }

        // Mega Energy input listener
        const energyInput = card.querySelector('.mega-energy-count-input');
        if (friendViewModeActive && energyInput) {
            energyInput.disabled = true;
            energyInput.title = "Read-Only in Friend View Mode";
        }
        if (energyInput) {
            energyInput.addEventListener('input', (e) => {
                const val = parseInt(e.target.value) || 0;
                userMegaEnergy[data.formStateId] = val;
                saveMegaEnergyState(true);
            });
            energyInput.addEventListener('blur', () => {
                saveMegaEnergyState(false);
                renderMegaEnergyPane();
            });
            energyInput.addEventListener('change', () => {
                saveMegaEnergyState(false);
                renderMegaEnergyPane();
            });
        }

        // Favorite star button toggle
        const favBtn = card.querySelector('.mega-favorite-btn');
        if (friendViewModeActive && favBtn) favBtn.disabled = true;
        if (favBtn) {
            favBtn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (userMegaFavorites.has(data.formStateId)) {
                    userMegaFavorites.delete(data.formStateId);
                    userMegaFavorites.delete(String(data.basePoke.id));
                } else {
                    userMegaFavorites.add(data.formStateId);
                }
                saveMegaFavoritesState();
                renderMegaEnergyPane();
            });
        }

        // Level 3 button toggle
        const l3Btn = card.querySelector('.mega-l3-btn');
        if (friendViewModeActive && l3Btn) l3Btn.disabled = true;
        if (l3Btn) {
            l3Btn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (userMegaLevel3.has(data.formStateId)) {
                    userMegaLevel3.delete(data.formStateId);
                } else {
                    userMegaLevel3.add(data.formStateId);
                }
                saveMegaLevelState();
                renderMegaEnergyPane();
            });
        }

        // Level 4 button toggle
        const l4Btn = card.querySelector('.mega-l4-btn');
        if (friendViewModeActive && l4Btn) l4Btn.disabled = true;
        if (l4Btn) {
            l4Btn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (userMegaLevel4.has(data.formStateId)) {
                    userMegaLevel4.delete(data.formStateId);
                } else {
                    userMegaLevel4.add(data.formStateId);
                    userMegaLevel3.add(data.formStateId); // Level 4 implies Level 3
                }
                saveMegaLevelState();
                renderMegaEnergyPane();
            });
        }

        // Append to appropriate grid section
        if (data.isUnreleased) {
            if (gridUnreleased) {
                gridUnreleased.appendChild(card);
                unreleasedCount++;
            } else {
                gridMissing.appendChild(card);
                missingCount++;
            }
        } else if (data.isLevel4Locked && gridLevel4Locked) {
            gridLevel4Locked.appendChild(card);
            level4LockedCount++;
        } else if (data.hasLevel4) {
            gridCompleted.appendChild(card);
            completedSectionCount++;
        } else if (!data.isCaughtMega) {
            gridMissing.appendChild(card);
            missingCount++;
        } else if (data.energyNeeded === 0) {
            if (!data.hasLevel3 && gridNeedLevel3) {
                gridNeedLevel3.appendChild(card);
                needLevel3Count++;
            } else {
                gridReady.appendChild(card);
                readyCount++;
            }
        } else {
            gridNeed.appendChild(card);
            needCount++;
        }
    });

    // Hide/Show category sections based on count
    document.getElementById('cat-mega-ready-unlock').style.display = readyCount > 0 ? 'block' : 'none';
    const catNeedLevel3 = document.getElementById('cat-mega-need-level3');
    if (catNeedLevel3) catNeedLevel3.style.display = needLevel3Count > 0 ? 'block' : 'none';
    document.getElementById('cat-mega-need-energy').style.display = needCount > 0 ? 'block' : 'none';
    const catLevel4Locked = document.getElementById('cat-mega-level4-locked');
    if (catLevel4Locked) catLevel4Locked.style.display = level4LockedCount > 0 ? 'block' : 'none';
    document.getElementById('cat-mega-missing').style.display = missingCount > 0 ? 'block' : 'none';
    document.getElementById('cat-mega-completed').style.display = completedSectionCount > 0 ? 'block' : 'none';
    const catMegaUnreleased = document.getElementById('cat-mega-unreleased');
    if (catMegaUnreleased) catMegaUnreleased.style.display = unreleasedCount > 0 ? 'block' : 'none';
}

// Setup Buddy Walk subnavigation listeners
function setupBuddyWalkSubnav() {
    const subnavCandiesBtn = document.getElementById('btn-buddy-subnav-candies');
    const subnavMegaBtn = document.getElementById('btn-buddy-subnav-mega');
    const subviewCandies = document.getElementById('buddy-subview-candies');
    const subviewMega = document.getElementById('buddy-subview-mega');
    const megaSortSelect = document.getElementById('mega-sort');

    if (!subnavCandiesBtn || !subnavMegaBtn || !subviewCandies || !subviewMega) return;

    subnavCandiesBtn.addEventListener('click', () => {
        currentBuddyWalkSubTab = 'candies';
        subnavCandiesBtn.classList.add('active');
        subnavMegaBtn.classList.remove('active');
        subviewCandies.style.display = 'block';
        subviewMega.style.display = 'none';
        renderCandiesPane();
    });

    subnavMegaBtn.addEventListener('click', () => {
        currentBuddyWalkSubTab = 'mega-energy';
        subnavMegaBtn.classList.add('active');
        subnavCandiesBtn.classList.remove('active');
        subviewCandies.style.display = 'none';
        subviewMega.style.display = 'block';
        renderMegaEnergyPane();
    });

    if (megaSortSelect) {
        megaSortSelect.addEventListener('change', () => {
            renderMegaEnergyPane();
        });
    }

    const filterFavsBtn = document.getElementById('btn-filter-mega-favorites');
    if (filterFavsBtn) {
        filterFavsBtn.addEventListener('click', () => {
            megaFavoritesOnly = !megaFavoritesOnly;
            renderMegaEnergyPane();
        });
    }
}

// Friends system state variables
let activeFriendUid = null;
let activeFriendEmail = null;

async function renderFriendsPane() {
    const authWarning = document.getElementById('friends-auth-warning');
    const mainContent = document.getElementById('friends-main-content');
    
    if (!currentUser) {
        authWarning.classList.remove('hidden');
        mainContent.classList.add('hidden');
        return;
    }
    
    authWarning.classList.add('hidden');
    mainContent.classList.remove('hidden');
    
    try {
        const docRef = doc(db, "users_data", currentUser.uid);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
            renderFriendsPaneFromData(docSnap.data());
        }
    } catch (e) {
        console.error("Error rendering friends pane:", e);
    }
}

function renderFriendsPaneFromData(data) {
    const friendsListDiv = document.getElementById('friends-list');
    const pendingSection = document.getElementById('pending-requests-section');
    const pendingCountSpan = document.getElementById('pending-requests-count');
    const pendingListDiv = document.getElementById('pending-requests-list');
    const badge = document.getElementById('friends-badge');
    const navStatsBadge = document.getElementById('nav-stats-badge');
    
    const friends = data.friends || [];
    const incomingRequests = data.incomingRequests || [];
    
    // 1. Update Notification Badge
    if (badge) {
        if (incomingRequests.length > 0) {
            badge.textContent = incomingRequests.length;
            badge.classList.remove('hidden');
        } else {
            badge.classList.add('hidden');
        }
    }
    // 1b. Mirror badge on nav button
    if (navStatsBadge) {
        if (incomingRequests.length > 0) {
            navStatsBadge.textContent = incomingRequests.length;
            navStatsBadge.style.display = 'flex';
        } else {
            navStatsBadge.style.display = 'none';
        }
    }
    
    // 2. Render Pending Requests
    if (incomingRequests.length > 0) {
        if (pendingSection) pendingSection.classList.remove('hidden');
        if (pendingCountSpan) pendingCountSpan.textContent = incomingRequests.length;
        if (pendingListDiv) {
            pendingListDiv.innerHTML = '';
            incomingRequests.forEach(req => {
                const reqItem = document.createElement('div');
                reqItem.style.display = 'flex';
                reqItem.style.justifyContent = 'space-between';
                reqItem.style.alignItems = 'center';
                reqItem.style.padding = '12px 14px';
                reqItem.style.background = 'var(--bg-tertiary)';
                reqItem.style.border = '1px solid var(--border-color)';
                reqItem.style.borderRadius = '10px';
                reqItem.style.width = '100%';
                reqItem.style.boxSizing = 'border-box';
                
                reqItem.innerHTML = `
                    <div style="display: flex; flex-direction: column; gap: 2px;">
                        <span style="font-weight: 700; font-size: 0.85rem; color: var(--text-primary);">${req.username}</span>
                        <span style="font-size: 0.7rem; color: #64748b;">wants to be friends</span>
                    </div>
                    <div style="display: flex; gap: 0.4rem;">
                        <button class="accept-btn" style="background: #10b981; color: white; border: none; border-radius: 6px; width: 28px; height: 28px; display: flex; align-items: center; justify-content: center; cursor: pointer; font-size: 0.8rem;" title="Accept"><i class="fa-solid fa-check"></i></button>
                        <button class="decline-btn" style="background: #ef4444; color: white; border: none; border-radius: 6px; width: 28px; height: 28px; display: flex; align-items: center; justify-content: center; cursor: pointer; font-size: 0.8rem;" title="Decline"><i class="fa-solid fa-xmark"></i></button>
                    </div>
                `;
                
                reqItem.querySelector('.accept-btn').addEventListener('click', () => acceptFriendRequest(req));
                reqItem.querySelector('.decline-btn').addEventListener('click', () => declineFriendRequest(req));
                pendingListDiv.appendChild(reqItem);
            });
        }
    } else {
        if (pendingSection) pendingSection.classList.add('hidden');
    }
    
    // 3. Render Friends List (Horizontal Chips Selector)
    if (friendsListDiv) {
        friendsListDiv.innerHTML = '';
        if (friends.length === 0) {
            friendsListDiv.innerHTML = '<p style="color: #64748b; font-size: 0.88rem; padding: 0.5rem 0;">No friends added yet.</p>';
        } else {
            // Show loading placeholder initially
            friendsListDiv.innerHTML = '<p style="color: #64748b; font-size: 0.88rem; padding: 0.5rem 0;">Loading friends list...</p>';

            // 1. Fetch data for all friends concurrently
            Promise.all(friends.map(async (friend) => {
                let friendName = friend.displayName || friend.email.split('@')[0];
                let teamColor = '#94a3b8';
                let teamIcon = 'fa-user';
                let caughtCount = 0;

                try {
                    const friendDocRef = doc(db, "users_data", friend.uid);
                    const friendSnap = await getDoc(friendDocRef);
                    if (friendSnap.exists()) {
                        const fd = friendSnap.data();
                        if (fd.displayName || fd.username) {
                            friendName = fd.displayName || fd.username;
                        }
                        caughtCount = (fd.caught || []).length;

                        const userProfileRef = doc(db, "users", friend.uid);
                        const userProfileSnap = await getDoc(userProfileRef);
                        if (userProfileSnap.exists()) {
                            const up = userProfileSnap.data();
                            if (up.displayName || up.username) {
                                friendName = up.displayName || up.username;
                            }
                            const tm = (up.pogoTeam || up.team || '').toLowerCase();
                            if (tm === 'instinct') { teamColor = '#f5a623'; teamIcon = 'fa-bolt'; }
                            else if (tm === 'mystic') { teamColor = '#60a5fa'; teamIcon = 'fa-snowflake'; }
                            else if (tm === 'valor') { teamColor = '#f87171'; teamIcon = 'fa-fire'; }
                        }
                    }
                } catch(e) {}

                const totalPokes = pokemonDatabase.length || 1024;
                const pct = Math.round((caughtCount / totalPokes) * 100);

                return {
                    friend,
                    friendName,
                    teamColor,
                    teamIcon,
                    pct
                };
            })).then(friendDataArray => {
                // 2. Sort resolved friends alphabetically by their loaded friendName
                friendDataArray.sort((a, b) => a.friendName.toLowerCase().localeCompare(b.friendName.toLowerCase()));

                // 3. Clear placeholder and render sorted chips
                friendsListDiv.innerHTML = '';
                friendDataArray.forEach(itemData => {
                    const { friend, friendName, teamColor, teamIcon, pct } = itemData;

                    const item = document.createElement('div');
                    const isSelected = activeFriendUid === friend.uid;
                    item.className = `friend-chip ${isSelected ? 'active-friend' : ''}`;

                    item.innerHTML = `
                        <div style="width: 28px; height: 28px; border-radius: 50%; background: rgba(255,255,255,0.08); border: 1.5px solid ${teamColor}; display: flex; align-items: center; justify-content: center; color: ${teamColor}; font-size: 0.85rem; flex-shrink: 0;">
                            <i class="fa-solid ${teamIcon}"></i>
                        </div>
                        <span style="font-weight: 700; font-size: 0.88rem; color: var(--text-primary); white-space: nowrap;">${friendName}</span>
                        <span style="font-size: 0.72rem; color: ${teamColor}; font-weight: 800; background: rgba(0,0,0,0.3); padding: 2px 7px; border-radius: 10px;">${pct}%</span>
                    `;

                    item.addEventListener('click', () => {
                        activeFriendUid = friend.uid;
                        activeFriendEmail = friend.email;

                        if (friendsListDiv) {
                            friendsListDiv.querySelectorAll('.friend-chip').forEach(el => el.classList.remove('active-friend'));
                        }
                        item.classList.add('active-friend');
                        compareFriendsCollections(friend);
                    });
                    friendsListDiv.appendChild(item);
                });
            });
        }
    }
    
    if (activeFriendUid) {
        const currentActive = friends.find(f => f.uid === activeFriendUid);
        if (currentActive) {
            compareFriendsCollections(currentActive);
        } else {
            activeFriendUid = null;
            activeFriendEmail = null;
            document.getElementById('comparison-empty-state').classList.remove('hidden');
            document.getElementById('comparison-content').classList.add('hidden');
        }
    }
}

async function acceptFriendRequest(request) {
    if (!currentUser) return;
    try {
        const userDocRef = doc(db, "users_data", currentUser.uid);
        const friendDocRef = doc(db, "users_data", request.uid);
        
        const friendSnap = await getDoc(friendDocRef);
        let friendDisplayName = request.username;
        let friendEmail = request.email;
        if (friendSnap.exists()) {
            const fd = friendSnap.data();
            friendDisplayName = fd.username || fd.displayName || request.username;
            friendEmail = fd.email || request.email;
        }
        
        const mySnap = await getDoc(userDocRef);
        if (mySnap.exists()) {
            const myData = mySnap.data();
            const myDisplayName = myData.username || myData.displayName || currentUser.email.split('@')[0];
            
            // Update my friends list and incoming requests
            const myUpdatedFriends = [...(myData.friends || [])];
            if (!myUpdatedFriends.some(f => f.uid === request.uid)) {
                myUpdatedFriends.push({ uid: request.uid, email: friendEmail, displayName: friendDisplayName });
            }
            const myUpdatedRequests = (myData.incomingRequests || []).filter(r => r.uid !== request.uid);
            
            // Update friend's friends list and sent requests
            const friendData = friendSnap.data();
            const friendUpdatedFriends = [...(friendData.friends || [])];
            if (!friendUpdatedFriends.some(f => f.uid === currentUser.uid)) {
                friendUpdatedFriends.push({ uid: currentUser.uid, email: currentUser.email, displayName: myDisplayName });
            }
            const friendUpdatedSent = (friendData.sentRequests || []).filter(r => r.uid !== currentUser.uid);
            
            const batch = writeBatch(db);
            batch.update(userDocRef, {
                friends: myUpdatedFriends,
                incomingRequests: myUpdatedRequests
            });
            batch.update(friendDocRef, {
                friends: friendUpdatedFriends,
                sentRequests: friendUpdatedSent
            });
            
            await batch.commit();
        }
    } catch (e) {
        console.error("Error accepting friend request:", e);
    }
}

async function declineFriendRequest(request) {
    if (!currentUser) return;
    try {
        const userDocRef = doc(db, "users_data", currentUser.uid);
        const friendDocRef = doc(db, "users_data", request.uid);
        
        const mySnap = await getDoc(userDocRef);
        const friendSnap = await getDoc(friendDocRef);
        
        const batch = writeBatch(db);
        let runBatch = false;
        
        if (mySnap.exists()) {
            const myData = mySnap.data();
            const myUpdatedRequests = (myData.incomingRequests || []).filter(r => r.uid !== request.uid);
            batch.update(userDocRef, {
                incomingRequests: myUpdatedRequests
            });
            runBatch = true;
        }
        
        if (friendSnap.exists()) {
            const friendData = friendSnap.data();
            const friendUpdatedSent = (friendData.sentRequests || []).filter(r => r.uid !== currentUser.uid);
            batch.update(friendDocRef, {
                sentRequests: friendUpdatedSent
            });
            runBatch = true;
        }
        
        if (runBatch) {
            await batch.commit();
        }
    } catch (e) {
        console.error("Error declining friend request:", e);
    }
}

async function compareFriendsCollections(friend) {
    const emptyState = document.getElementById('comparison-empty-state');
    const content = document.getElementById('comparison-content');
    
    emptyState.classList.add('hidden');
    content.classList.remove('hidden');
    
    const friendName = friend.displayName || friend.email.split('@')[0];
    
    const giveGrid = document.getElementById('friends-give-grid');
    const getGrid = document.getElementById('friends-get-grid');
    const statsContainer = document.getElementById('friends-stats-container');
    
    giveGrid.innerHTML = '<p style="color: #64748b; font-size: 0.9rem; grid-column: 1 / -1;">Loading trade data...</p>';
    getGrid.innerHTML = '<p style="color: #64748b; font-size: 0.9rem; grid-column: 1 / -1;">Loading trade data...</p>';
    if (statsContainer) {
        statsContainer.innerHTML = '<p style="color: #64748b; font-size: 0.9rem;">Loading comparison stats...</p>';
    }
    
    // the tab open stays open when switching friends (Categories the first time, as in the HTML)

    try {
        const docRef = doc(db, "users_data", friend.uid);
        const docSnap = await getDoc(docRef);
        
        let friendData = docSnap.exists() ? docSnap.data() : {};
        let friendCaught = friendData.caught || [];

        // Also fetch user profile doc if available
        let userProfileData = {};
        try {
            const userRef = doc(db, "users", friend.uid);
            const userSnap = await getDoc(userRef);
            if (userSnap.exists()) {
                userProfileData = userSnap.data();
            }
        } catch (err) {
            // Ignore permission error
        }
        
        // Render Friend's Trainer Profile Card
        renderFriendProfileCard(friend, friendData, userProfileData);
        
        const friendCaughtSet = new Set(friendCaught.map(x => (isNaN(Number(x)) ? x : Number(x))));
        
        // Render stats comparison
        renderComparisonStats(friendCaught, friendName);
        
        // 1. You can give them: I have caught, they haven't
        const giveList = [];
        pokemonDatabase.forEach(poke => {
            if ((caughtPokemon.has(poke.id) || caughtPokemon.has(Number(poke.id))) && !friendCaughtSet.has(poke.id) && !friendCaughtSet.has(Number(poke.id))) {
                giveList.push(poke);
            }
        });
        
        // 2. They can give you: They have caught, I haven't
        const getList = [];
        pokemonDatabase.forEach(poke => {
            if (!caughtPokemon.has(poke.id) && !caughtPokemon.has(Number(poke.id)) && (friendCaughtSet.has(poke.id) || friendCaughtSet.has(Number(poke.id)))) {
                getList.push(poke);
            }
        });
        
        // Render You can give them
        renderGroupedTradeGrid(giveGrid, giveList);
        
        // Render They can give you
        renderGroupedTradeGrid(getGrid, getList);
    } catch (e) {
        console.error("Error comparing collections:", e);
        giveGrid.innerHTML = '<p style="color: #ef4444; font-size: 0.9rem; grid-column: 1 / -1;">Failed to load trade matches.</p>';
        getGrid.innerHTML = '<p style="color: #ef4444; font-size: 0.9rem; grid-column: 1 / -1;">Failed to load trade matches.</p>';
        if (statsContainer) {
            statsContainer.innerHTML = '<p style="color: #ef4444; font-size: 0.9rem;">Failed to load comparison stats.</p>';
        }
    }
}

function renderFriendOverviewDetails(friendCaughtSet, friendCategories = {}) {
    const categoriesContainer = document.getElementById('friend-categories-list');
    const regionsContainer = document.getElementById('friend-regions-grid');

    if (!categoriesContainer || !regionsContainer) return;

    const shinyIconSvg = `<svg viewBox="0 0 24 24" fill="currentColor" style="width: 16px; height: 16px; color: #f5a623; filter: drop-shadow(0 0 3px rgba(245, 166, 35, 0.6));"><path d="M12 2l1.6 3.9 3.9 1.6-3.9 1.6-1.6 3.9-1.6-3.9-3.9-1.6 3.9-1.6zM6 14l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1zM18 13l0.8 2 2 0.8-2 0.8-0.8 2-0.8-2-2-0.8 2-0.8z"/></svg>`;

    // 1. PokéDex Categories Progress
    const categories = [
        { key: 'normal', name: 'Standard PokéDex', iconHtml: '<i class="fa-solid fa-gamepad"></i>', color: '#f5a623' },
        { key: 'shiny', name: 'Shiny PokéDex', iconHtml: shinyIconSvg, color: '#fbbf24' },
        { key: 'lucky', name: 'Lucky PokéDex', iconHtml: '<i class="fa-solid fa-clover"></i>', color: '#34d399' },
        { key: 'shadow', name: 'Shadow PokéDex', iconHtml: '<i class="fa-solid fa-skull"></i>', color: '#a855f7' },
        { key: 'purified', name: 'Purified PokéDex', iconHtml: '<i class="fa-solid fa-feather-pointed"></i>', color: '#38bdf8' },
        { key: 'hundo', name: '100% IV (Hundo)', iconHtml: '<i class="fa-solid fa-award"></i>', color: '#ec4899' },
        { key: 'gmax', name: 'Gigantamax / Mega', iconHtml: '<i class="fa-solid fa-bolt"></i>', color: '#f97316' }
    ];

    const catList = categories.map(cat => {
        let count = 0;
        let total = pokemonDatabase.length;

        const has = set => p => set.has(p.id) || set.has(String(p.id)) || set.has(Number(p.id));
        if (cat.key === 'normal') {
            count = pokemonDatabase.filter(has(friendCaughtSet)).length;
        } else {
            const pool = (cat.key === 'shadow' || cat.key === 'purified') ? getBaseListForDexType(cat.key) : pokemonDatabase;
            total = pool.length;
            count = pool.filter(has(new Set(friendCategories[cat.key] || []))).length;
        }

        const pct = total > 0 ? Math.round((count / total) * 100) : 0;

        return `
            <div style="padding: 1rem 1.25rem; border-bottom: 1px solid var(--border-color); display: flex; align-items: center; justify-content: space-between; gap: 1rem;">
                <div style="display: flex; align-items: center; gap: 0.85rem; flex: 1; min-width: 180px;">
                    <div style="width: 36px; height: 36px; border-radius: 8px; background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); display: flex; align-items: center; justify-content: center; color: ${cat.color}; font-size: 1rem; flex-shrink: 0;">
                        ${cat.iconHtml}
                    </div>
                    <div>
                        <span style="font-weight: 700; font-size: 0.92rem; color: var(--text-primary); display: block;">${cat.name}</span>
                        <span style="font-size: 0.72rem; color: #64748b;">${count} of ${total} registered</span>
                    </div>
                </div>

                <div style="display: flex; align-items: center; gap: 1rem; flex: 1; max-width: 320px;">
                    <div style="flex: 1; height: 8px; background: rgba(255,255,255,0.08); border-radius: 4px; overflow: hidden;">
                        <div style="width: ${pct}%; height: 100%; background: ${cat.color}; border-radius: 4px; transition: width 0.3s ease;"></div>
                    </div>
                    <span style="font-weight: 800; font-size: 0.9rem; color: ${cat.color}; min-width: 42px; text-align: right;">${pct}%</span>
                </div>
            </div>
        `;
    }).join('');

    categoriesContainer.innerHTML = catList;

    // 2. Regional Distribution Cards with Vibrant Distinct Region Colors
    const regionsMeta = [
        { gen: 1, name: 'Kanto', color: '#ef4444' },
        { gen: 2, name: 'Johto', color: '#f5a623' },
        { gen: 3, name: 'Hoenn', color: '#10b981' },
        { gen: 4, name: 'Sinnoh', color: '#3b82f6' },
        { gen: 5, name: 'Unova', color: '#8b5cf6' },
        { gen: 6, name: 'Kalos', color: '#ec4899' },
        { gen: 7, name: 'Alola', color: '#06b6d4' },
        { gen: 8, name: 'Galar', color: '#f97316' },
        { gen: 8.5, name: 'Hisui', color: '#14b8a6' },
        { gen: 9, name: 'Paldea', color: '#a855f7' }
    ];

    const regionCards = regionsMeta.map(reg => {
        const genPokes = pokemonDatabase.filter(p => p.gen === reg.gen);
        const total = genPokes.length;
        if (total === 0) return '';

        const caught = genPokes.filter(p => friendCaughtSet.has(p.id) || friendCaughtSet.has(Number(p.id))).length;
        const pct = Math.round((caught / total) * 100);

        return `
            <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 12px; padding: 1.1rem 1.25rem; display: flex; flex-direction: column; gap: 0.75rem; box-shadow: 0 4px 12px rgba(0,0,0,0.15);">
                <div style="display: flex; align-items: center; justify-content: space-between;">
                    <div style="display: flex; align-items: center; gap: 0.5rem;">
                        <div style="width: 10px; height: 10px; border-radius: 50%; background: ${reg.color};"></div>
                        <span style="font-weight: 800; color: #fff; font-size: 0.95rem;">${reg.name} (Gen ${reg.gen})</span>
                    </div>
                    <span style="font-weight: 800; color: ${reg.color}; font-size: 0.9rem;">${caught} / ${total}</span>
                </div>

                <div style="width: 100%; height: 8px; background: rgba(255,255,255,0.08); border-radius: 4px; overflow: hidden;">
                    <div style="height: 100%; width: ${pct}%; background: ${reg.color}; border-radius: 4px; transition: width 0.3s;"></div>
                </div>

                <div style="display: flex; justify-content: space-between; font-size: 0.75rem; color: #94a3b8;">
                    <span>Completion: <strong style="color: #fff;">${pct}%</strong></span>
                    <span>Remaining: <strong style="color: #f87171;">${total - caught}</strong></span>
                </div>
            </div>
        `;
    }).join('');

    regionsContainer.innerHTML = regionCards;
}

function renderFriendProfileCard(friend, friendData, userProfileData) {
    const container = document.getElementById('friend-profile-card-container');
    if (!container) return;

    const friendName = friend.displayName || friendData.username || friendData.displayName || friend.email.split('@')[0];
    const friendCode = userProfileData.friendCode || friendData.friendCode || '';
    const cleanCode = (friendCode || '').replace(/\D/g, '');

    const rawTeam = (userProfileData.pogoTeam || userProfileData.team || friendData.pogoTeam || friendData.team || 'none').toLowerCase();

    const teamThemeMap = {
        instinct: {
            name: 'Instinct',
            icon: 'fa-bolt',
            color: '#f5a623',
            bg: 'linear-gradient(135deg, rgba(245, 166, 35, 0.18) 0%, var(--bg-tertiary) 100%)',
            border: 'rgba(245, 166, 35, 0.4)'
        },
        mystic: {
            name: 'Mystic',
            icon: 'fa-snowflake',
            color: '#60a5fa',
            bg: 'linear-gradient(135deg, rgba(59, 130, 246, 0.18) 0%, var(--bg-tertiary) 100%)',
            border: 'rgba(59, 130, 246, 0.4)'
        },
        valor: {
            name: 'Valor',
            icon: 'fa-fire',
            color: '#f87171',
            bg: 'linear-gradient(135deg, rgba(239, 68, 68, 0.18) 0%, var(--bg-tertiary) 100%)',
            border: 'rgba(239, 68, 68, 0.4)'
        }
    };

    const teamInfo = teamThemeMap[rawTeam] || {
        name: 'No team',
        icon: 'fa-user',
        color: '#94a3b8',
        bg: 'var(--bg-tertiary)',
        border: 'var(--border-color)'
    };

    const qrUrl = cleanCode.length === 12
        ? `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(`https://pokemon-go.onelink.me/nBRb?af_dp=pokemongo://&deep_link_value=dl_action%3DAddFriend%2CDlId%3D${cleanCode}`)}`
        : null;

    // Friend Calculations
    const friendCaughtArray = friendData.caught || [];
    const friendCaughtSet = new Set(friendCaughtArray.map(x => (isNaN(Number(x)) ? x : Number(x))));
    const friendTransferredArray = friendData.transferred || [];
    const friendTransferredSet = new Set(friendTransferredArray.map(x => (isNaN(Number(x)) ? x : Number(x))));
    const friendCandiesObj = friendData.candies || {};
    const friendQuestsArray = friendData.completedQuests || [];
    const friendQuestsSet = new Set(friendQuestsArray.map(x => String(x)));

    const friendCtx = {
        caught: friendCaughtSet,
        transferred: friendTransferredSet,
        candies: friendCandiesObj,
        quests: friendQuestsSet
    };

    const totalAll = pokemonDatabase.length;
    const caughtAll = pokemonDatabase.filter(p => friendCaughtSet.has(p.id) || friendCaughtSet.has(Number(p.id))).length;
    const pctAll = totalAll > 0 ? Math.round((caughtAll / totalAll) * 100) : 0;

    let readyCount = 0;
    let candyCount = 0;
    let fullyMissingCount = 0;
    let unreleasedCount = 0;

    pokemonDatabase.forEach(p => {
        const isCaught = friendCaughtSet.has(p.id) || friendCaughtSet.has(Number(p.id));
        if (p.unreleased) {
            unreleasedCount++;
        } else if (isCaught) {
            // Already caught by friend
        } else if (isReadyToEvolve(p, friendCtx)) {
            readyCount++;
        } else if (needsCandies(p, friendCtx)) {
            candyCount++;
        } else {
            fullyMissingCount++;
        }
    });

    // Populate Friend's Overview Tab Details (Categories & Regions)
    renderFriendOverviewDetails(friendCaughtSet, friendData.categories || {});

    container.innerHTML = `
        <!-- Main Friend Profile Header Card -->
        <div style="background: ${teamInfo.bg}; border: 1px solid ${teamInfo.border}; border-radius: 12px; padding: 1.5rem; position: relative; overflow: hidden; display: flex; flex-direction: column; gap: 1.25rem; box-shadow: var(--shadow-md); margin-bottom: 1.5rem;">
            <div style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 1.25rem;">
                <div style="display: flex; gap: 1.25rem; align-items: center; flex: 1; min-width: 260px;">
                    ${qrUrl ? `
                    <div style="display: flex; flex-direction: column; align-items: center; gap: 4px; flex-shrink: 0;">
                        <img src="${qrUrl}" alt="Friend QR Code" style="width: 110px; height: 110px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.2); background: #fff; padding: 5px; box-shadow: 0 4px 10px rgba(0,0,0,0.3);">
                        <span style="font-size: 0.68rem; color: #94a3b8; font-weight: 700; text-transform: uppercase;">QR Code</span>
                    </div>
                    ` : `
                    <div style="width: 70px; height: 70px; border-radius: 50%; background: rgba(255,255,255,0.06); border: 2px solid ${teamInfo.color}; display: flex; align-items: center; justify-content: center; color: ${teamInfo.color}; font-size: 2rem; flex-shrink: 0;">
                        <i class="fa-solid ${teamInfo.icon}"></i>
                    </div>
                    `}
                    <div style="display: flex; flex-direction: column; gap: 0.4rem; flex: 1;">
                        <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
                            <span style="background: rgba(0,0,0,0.4); border: 1px solid ${teamInfo.border}; color: ${teamInfo.color}; font-size: 0.78rem; font-weight: 800; padding: 3px 12px; border-radius: 20px; display: inline-flex; align-items: center; gap: 6px;">
                                <i class="fa-solid ${teamInfo.icon}"></i> Team ${teamInfo.name}
                            </span>
                        </div>
                        <h2 style="font-size: 1.6rem; font-weight: 800; color: #fff; margin: 0; letter-spacing: -0.3px;">${friendName}</h2>
                        ${friendCode ? `
                        <div style="display: flex; align-items: center; gap: 0.5rem; margin-top: 2px;">
                            <div style="font-size: 1rem; font-family: monospace; font-weight: 800; color: var(--accent-color); letter-spacing: 1px; background: rgba(17, 27, 46, 0.7); border: 1px solid var(--border-color); border-radius: 8px; padding: 4px 12px;">${friendCode}</div>
                            <button class="friend-copy-code-btn" data-code="${cleanCode}" title="Copy Friend Code" style="background: rgba(255, 255, 255, 0.08); border: 1px solid var(--border-color); color: #94a3b8; border-radius: 8px; width: 32px; height: 32px; display: flex; align-items: center; justify-content: center; cursor: pointer; transition: background 0.2s;">
                                <i class="fa-solid fa-copy" style="font-size: 0.85rem;"></i>
                            </button>
                        </div>
                        ` : '<div style="font-size: 0.8rem; color: #64748b; font-style: italic;">No Friend Code set</div>'}
                    </div>
                </div>

                <div style="display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap;">
                    <button class="friend-open-dex-btn bulk-btn" style="background: var(--accent-color); color: #0f172a; padding: 10px 18px; font-size: 0.88rem; border-radius: 8px; cursor: pointer; font-weight: 800; display: flex; align-items: center; gap: 8px; border: none; box-shadow: 0 4px 12px rgba(245, 166, 35, 0.3);">
                        <i class="fa-solid fa-border-all"></i> View PokéDex
                    </button>
                    <button id="remove-friend-btn" class="bulk-btn" style="background: rgba(239, 68, 68, 0.1); border: 1px solid rgba(239, 68, 68, 0.3); color: #f87171; padding: 10px 16px; font-size: 0.85rem; border-radius: 8px; cursor: pointer; font-weight: 700;">
                        Remove Friend
                    </button>
                </div>
            </div>

            <!-- Friend PokéDex Summary Stat Cards (5 Cards matching User Profile) -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 0.85rem; margin-top: 0.5rem;">
                <!-- Standard Dex -->
                <div style="background: rgba(17, 27, 46, 0.6); border: 1px solid var(--border-color); border-radius: 10px; padding: 1rem; display: flex; align-items: center; gap: 0.75rem;">
                    <div style="width: 40px; height: 40px; background: rgba(245, 166, 35, 0.15); border-radius: 10px; display: flex; align-items: center; justify-content: center; color: #f5a623; font-size: 1.2rem; flex-shrink: 0;">
                        <i class="fa-solid fa-gamepad"></i>
                    </div>
                    <div>
                        <div style="color: #94a3b8; font-size: 0.72rem; font-weight: 700; text-transform: uppercase;">Standard PokéDex</div>
                        <div style="font-size: 1.25rem; font-weight: 800; color: #fff; margin-top: 1px;">${caughtAll} / ${totalAll}</div>
                        <div style="font-size: 0.7rem; color: #34d399; font-weight: 700;">${pctAll}% Complete</div>
                    </div>
                </div>

                <!-- Ready to Evolve -->
                <div style="background: rgba(17, 27, 46, 0.6); border: 1px solid var(--border-color); border-radius: 10px; padding: 1rem; display: flex; align-items: center; gap: 0.75rem;">
                    <div style="width: 40px; height: 40px; background: rgba(16, 185, 129, 0.15); border-radius: 10px; display: flex; align-items: center; justify-content: center; color: #10b981; font-size: 1.2rem; flex-shrink: 0;">
                        <i class="fa-solid fa-angles-up"></i>
                    </div>
                    <div>
                        <div style="color: #94a3b8; font-size: 0.72rem; font-weight: 700; text-transform: uppercase;">Ready to Evolve</div>
                        <div style="font-size: 1.25rem; font-weight: 800; color: #10b981; margin-top: 1px;">${readyCount}</div>
                        <div style="font-size: 0.7rem; color: #64748b;">Can Evolve Now</div>
                    </div>
                </div>

                <!-- Needs Candies -->
                <div style="background: rgba(17, 27, 46, 0.6); border: 1px solid var(--border-color); border-radius: 10px; padding: 1rem; display: flex; align-items: center; gap: 0.75rem;">
                    <div style="width: 40px; height: 40px; background: rgba(245, 158, 11, 0.15); border-radius: 10px; display: flex; align-items: center; justify-content: center; color: #f59e0b; font-size: 1.2rem; flex-shrink: 0;">
                        <i class="fa-solid fa-candy-cane"></i>
                    </div>
                    <div>
                        <div style="color: #94a3b8; font-size: 0.72rem; font-weight: 700; text-transform: uppercase;">Needs Candies</div>
                        <div style="font-size: 1.25rem; font-weight: 800; color: #f59e0b; margin-top: 1px;">${candyCount}</div>
                        <div style="font-size: 0.7rem; color: #64748b;">Candies Needed</div>
                    </div>
                </div>

                <!-- Fully Missing -->
                <div style="background: rgba(17, 27, 46, 0.6); border: 1px solid var(--border-color); border-radius: 10px; padding: 1rem; display: flex; align-items: center; gap: 0.75rem;">
                    <div style="width: 40px; height: 40px; background: rgba(239, 68, 68, 0.15); border-radius: 10px; display: flex; align-items: center; justify-content: center; color: #ef4444; font-size: 1.2rem; flex-shrink: 0;">
                        <i class="fa-solid fa-circle-xmark"></i>
                    </div>
                    <div>
                        <div style="color: #94a3b8; font-size: 0.72rem; font-weight: 700; text-transform: uppercase;">Fully Missing</div>
                        <div style="font-size: 1.25rem; font-weight: 800; color: #ef4444; margin-top: 1px;">${fullyMissingCount}</div>
                        <div style="font-size: 0.7rem; color: #64748b;">Not Caught</div>
                    </div>
                </div>

                <!-- Unreleased -->
                <div style="background: rgba(17, 27, 46, 0.6); border: 1px solid var(--border-color); border-radius: 10px; padding: 1rem; display: flex; align-items: center; gap: 0.75rem;">
                    <div style="width: 40px; height: 40px; background: rgba(148, 163, 184, 0.15); border-radius: 10px; display: flex; align-items: center; justify-content: center; color: #94a3b8; font-size: 1.2rem; flex-shrink: 0;">
                        <i class="fa-solid fa-lock"></i>
                    </div>
                    <div>
                        <div style="color: #94a3b8; font-size: 0.72rem; font-weight: 700; text-transform: uppercase;">Unreleased</div>
                        <div style="font-size: 1.25rem; font-weight: 800; color: #94a3b8; margin-top: 1px;">${unreleasedCount}</div>
                        <div style="font-size: 0.7rem; color: #64748b;">Not in PoGo</div>
                    </div>
                </div>
            </div>
        </div>
    `;

    const openDexBtn = container.querySelector('.friend-open-dex-btn');
    if (openDexBtn) {
        openDexBtn.onclick = () => openFriendPokedex(friend);
    }

    const copyBtn = container.querySelector('.friend-copy-code-btn');
    if (copyBtn) {
        copyBtn.onclick = () => {
            const codeToCopy = copyBtn.getAttribute('data-code');
            if (codeToCopy) {
                navigator.clipboard.writeText(codeToCopy).then(() => {
                    copyBtn.innerHTML = '<i class="fa-solid fa-check" style="color: #34d399;"></i>';
                    setTimeout(() => { copyBtn.innerHTML = '<i class="fa-solid fa-copy"></i>'; }, 2000);
                });
            }
        };
    }

    const removeBtn = container.querySelector('#remove-friend-btn');
    if (removeBtn) {
        removeBtn.onclick = async () => {
            if (confirm(`Are you sure you want to remove ${friendName} from your friends list?`)) {
                try {
                    const userDocRef = doc(db, "users_data", currentUser.uid);
                    const friendDocRef = doc(db, "users_data", friend.uid);
                    
                    const mySnap = await getDoc(userDocRef);
                    const friendSnap = await getDoc(friendDocRef);
                    
                    const batch = writeBatch(db);
                    if (mySnap.exists()) {
                        const myFriends = (mySnap.data().friends || []).filter(f => f.uid !== friend.uid);
                        batch.update(userDocRef, { friends: myFriends });
                    }
                    if (friendSnap.exists()) {
                        const friendFriends = (friendSnap.data().friends || []).filter(f => f.uid !== currentUser.uid);
                        batch.update(friendDocRef, { friends: friendFriends });
                    }
                    await batch.commit();
                    activeFriendUid = null;
                    activeFriendEmail = null;
                    renderFriendsPane();
                } catch (err) {
                    console.error("Error removing friend:", err);
                }
            }
        };
    }
}

function renderComparisonStats(friendCaughtArray, friendName) {
    const container = document.getElementById('friends-stats-container');
    if (!container) return;
    
    // Normalize caught sets
    const friendSet = new Set(friendCaughtArray.map(x => (isNaN(Number(x)) ? x : Number(x))));
    const mySet = new Set(Array.from(caughtPokemon).map(x => (isNaN(Number(x)) ? x : Number(x))));
    
    const totalPokes = pokemonDatabase.length;
    const myTotalCaught = pokemonDatabase.filter(p => mySet.has(p.id) || mySet.has(Number(p.id))).length;
    const friendTotalCaught = pokemonDatabase.filter(p => friendSet.has(p.id) || friendSet.has(Number(p.id))).length;
    
    const myPercent = totalPokes > 0 ? ((myTotalCaught / totalPokes) * 100).toFixed(1) : 0;
    const friendPercent = totalPokes > 0 ? ((friendTotalCaught / totalPokes) * 100).toFixed(1) : 0;
    
    // Regional breakdown with distinct colors matching user profile
    const regionsMeta = [
        { gen: 1, name: 'Kanto', color: '#ef4444' },
        { gen: 2, name: 'Johto', color: '#f5a623' },
        { gen: 3, name: 'Hoenn', color: '#10b981' },
        { gen: 4, name: 'Sinnoh', color: '#3b82f6' },
        { gen: 5, name: 'Unova', color: '#8b5cf6' },
        { gen: 6, name: 'Kalos', color: '#ec4899' },
        { gen: 7, name: 'Alola', color: '#06b6d4' },
        { gen: 8, name: 'Galar', color: '#f97316' },
        { gen: 8.5, name: 'Hisui', color: '#14b8a6' },
        { gen: 9, name: 'Paldea', color: '#a855f7' }
    ];

    let genHtml = "";
    regionsMeta.forEach(reg => {
        const genPokes = pokemonDatabase.filter(p => p.gen === reg.gen);
        const genTotal = genPokes.length;
        if (genTotal === 0) return;
        
        const myGenCaught = genPokes.filter(p => mySet.has(p.id) || mySet.has(Number(p.id))).length;
        const friendGenCaught = genPokes.filter(p => friendSet.has(p.id) || friendSet.has(Number(p.id))).length;
        
        const myGenPercent = ((myGenCaught / genTotal) * 100).toFixed(0);
        const friendGenPercent = ((friendGenCaught / genTotal) * 100).toFixed(0);
        
        genHtml += `
            <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 12px; padding: 14px 18px; display: flex; flex-direction: column; gap: 10px; box-shadow: 0 4px 12px rgba(0,0,0,0.15);">
                <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid rgba(255,255,255,0.06); padding-bottom: 6px;">
                    <div style="display: flex; align-items: center; gap: 0.5rem;">
                        <div style="width: 10px; height: 10px; border-radius: 50%; background: ${reg.color};"></div>
                        <span style="font-weight: 800; font-size: 0.95rem; color: #fff;">${reg.name} (Gen ${reg.gen})</span>
                    </div>
                    <span style="font-size: 0.75rem; color: #64748b; font-weight: 700;">${genTotal} Total</span>
                </div>
                
                <!-- You Progress -->
                <div style="display: flex; flex-direction: column; gap: 4px;">
                    <div style="display: flex; justify-content: space-between; font-size: 0.78rem;">
                        <span style="color: #60a5fa; font-weight: 700;">You</span>
                        <span style="color: var(--text-primary); font-weight: 700;">${myGenCaught}/${genTotal} <span style="color: #60a5fa; font-size: 0.72rem;">(${myGenPercent}%)</span></span>
                    </div>
                    <div style="width: 100%; height: 7px; background: rgba(255,255,255,0.08); border-radius: 4px; overflow: hidden;">
                        <div style="width: ${myGenPercent}%; height: 100%; background: #60a5fa; border-radius: 4px;"></div>
                    </div>
                </div>
                
                <!-- Friend Progress -->
                <div style="display: flex; flex-direction: column; gap: 4px;">
                    <div style="display: flex; justify-content: space-between; font-size: 0.78rem;">
                        <span style="color: ${reg.color}; font-weight: 700;">${friendName}</span>
                        <span style="color: var(--text-primary); font-weight: 700;">${friendGenCaught}/${genTotal} <span style="color: ${reg.color}; font-size: 0.72rem;">(${friendGenPercent}%)</span></span>
                    </div>
                    <div style="width: 100%; height: 7px; background: rgba(255,255,255,0.08); border-radius: 4px; overflow: hidden;">
                        <div style="width: ${friendGenPercent}%; height: 100%; background: ${reg.color}; border-radius: 4px;"></div>
                    </div>
                </div>
            </div>
        `;
    });

    container.innerHTML = `
        <!-- Main head-to-head score card -->
        <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 12px; padding: 1.5rem; display: flex; flex-direction: column; gap: 1.25rem; box-shadow: var(--shadow-md); margin-bottom: 1.5rem;">
            <div style="display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid var(--border-color); padding-bottom: 0.75rem;">
                <h3 style="margin: 0; font-size: 1.1rem; font-weight: 800; color: var(--text-primary); display: flex; align-items: center; gap: 0.5rem;">
                    <i class="fa-solid fa-trophy" style="color: #f5a623;"></i> Overall PokéDex Completion
                </h3>
            </div>
            
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 1.25rem; width: 100%;">
                <!-- You -->
                <div style="background: rgba(96, 165, 250, 0.08); border: 1px solid rgba(96, 165, 250, 0.3); border-radius: 10px; padding: 1.25rem; display: flex; align-items: center; justify-content: space-between; gap: 1rem;">
                    <div>
                        <span style="font-weight: 800; font-size: 0.95rem; color: #60a5fa; display: block; margin-bottom: 4px;">You</span>
                        <span style="font-size: 0.75rem; color: #94a3b8; font-weight: 600;">${myTotalCaught} / ${totalPokes} Caught</span>
                    </div>
                    <div style="text-align: right;">
                        <span style="font-weight: 900; font-size: 1.8rem; color: #fff; line-height: 1;">${myPercent}%</span>
                    </div>
                </div>
                
                <!-- Friend -->
                <div style="background: rgba(245, 166, 35, 0.08); border: 1px solid rgba(245, 166, 35, 0.3); border-radius: 10px; padding: 1.25rem; display: flex; align-items: center; justify-content: space-between; gap: 1rem;">
                    <div>
                        <span style="font-weight: 800; font-size: 0.95rem; color: var(--accent-color); display: block; margin-bottom: 4px;">${friendName}</span>
                        <span style="font-size: 0.75rem; color: #94a3b8; font-weight: 600;">${friendTotalCaught} / ${totalPokes} Caught</span>
                    </div>
                    <div style="text-align: right;">
                        <span style="font-weight: 900; font-size: 1.8rem; color: #fff; line-height: 1;">${friendPercent}%</span>
                    </div>
                </div>
            </div>
        </div>

        <!-- Gen breakdowns -->
        <div>
            <h4 style="color: var(--text-primary); font-size: 1.05rem; margin-bottom: 1rem; display: flex; align-items: center; gap: 0.5rem; font-weight: 800;">
                <i class="fa-solid fa-earth-americas" style="color: var(--accent-color);"></i> Completion by Region
            </h4>
            <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 1rem;">
                ${genHtml}
            </div>
        </div>
    `;
}

function createTradePokemonCard(poke) {
    const card = document.createElement('div');
    card.className = `rotation-card-item theme-blue`;
    card.style.cssText = `
        cursor: pointer;
        padding: 12px;
        background: rgba(255, 255, 255, 0.03);
        border: 1px solid rgba(255, 255, 255, 0.05);
        border-radius: 12px;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 8px;
        transition: transform 0.2s ease, background 0.2s ease;
    `;
    card.addEventListener('mouseenter', () => {
        card.style.transform = 'translateY(-2px)';
        card.style.background = 'rgba(255, 255, 255, 0.06)';
        card.style.borderColor = 'rgba(255, 255, 255, 0.1)';
    });
    card.addEventListener('mouseleave', () => {
        card.style.transform = 'translateY(0)';
        card.style.background = 'rgba(255, 255, 255, 0.03)';
        card.style.borderColor = 'rgba(255, 255, 255, 0.05)';
    });
    card.innerHTML = `
        <img src="${thumb(poke.img)}" alt="${poke.name}" style="width: 54px; height: 54px; object-fit: contain;">
        <span style="font-size: 0.85rem; font-weight: 600; color: var(--text-primary); text-align: center;">${poke.name}</span>
        <span style="font-size: 0.72rem; color: var(--text-secondary); font-weight: 500;">#${poke.num}</span>
    `;
    card.addEventListener('click', () => openModal(poke.id));
    return card;
}

function renderGroupedTradeGrid(container, list) {
    container.innerHTML = '';
    if (list.length === 0) {
        container.innerHTML = '<p style="color: #64748b; font-size: 0.9rem; text-align: center; padding: 2rem 0; width: 100%;">No matches found.</p>';
        return;
    }

    const grouped = {};
    list.forEach(poke => {
        const gen = poke.gen || 1;
        if (!grouped[gen]) grouped[gen] = [];
        grouped[gen].push(poke);
    });

    const genNames = {
        1: "Generation 1 (Kanto)",
        2: "Generation 2 (Johto)",
        3: "Generation 3 (Hoenn)",
        4: "Generation 4 (Sinnoh)",
        5: "Generation 5 (Unova)",
        6: "Generation 6 (Kalos)",
        7: "Generation 7 (Alola)",
        8: "Generation 8 (Galar)",
        8.5: "Hisui Region",
        9: "Generation 9 (Paldea)",
        99: "Special / Unknown"
    };

    const sortedGens = Object.keys(grouped).sort((a, b) => Number(a) - Number(b));

    sortedGens.forEach(gen => {
        const sub = document.createElement('div');
        sub.style.cssText = "margin-bottom: 1.5rem; width: 100%;";
        
        const title = document.createElement('h4');
        title.style.cssText = "font-size: 0.9rem; font-weight: 700; color: var(--text-secondary); margin-bottom: 0.75rem; border-bottom: 1px solid rgba(255,255,255,0.05); padding-bottom: 4px; display: flex; align-items: center; gap: 6px;";
        title.innerHTML = `<i class="fa-solid fa-folder-open" style="font-size: 0.8rem; color: var(--accent-color);"></i> ${genNames[gen] || `Generation ${gen}`}`;
        sub.appendChild(title);

        const grid = document.createElement('div');
        grid.style.cssText = "display: grid; grid-template-columns: repeat(auto-fill, minmax(115px, 1fr)); gap: 10px; width: 100%;";
        
        grouped[gen].forEach(poke => {
            grid.appendChild(createTradePokemonCard(poke));
        });
        sub.appendChild(grid);
        container.appendChild(sub);
    });
}

function openUsernameSetupModal() {
    const modal = document.getElementById('username-setup-modal');
    if (modal) {
        modal.classList.remove('hidden');
        document.getElementById('setup-username').value = '';
        document.getElementById('username-setup-error').style.display = 'none';
    }
}

function setupUsernameSetupListener() {
    const setupForm = document.getElementById('username-setup-form');
    if (setupForm) {
        setupForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const input = document.getElementById('setup-username');
            const username = input.value.trim();
            const errorDiv = document.getElementById('username-setup-error');
            const btn = document.getElementById('username-setup-btn');
            
            if (username.length < 3) {
                errorDiv.style.display = 'block';
                errorDiv.textContent = 'Username must be at least 3 characters.';
                return;
            }
            if (!/^[a-zA-Z0-9_-]+$/.test(username)) {
                errorDiv.style.display = 'block';
                errorDiv.textContent = 'Usernames can only contain letters, numbers, underscores, and hyphens.';
                return;
            }
            
            errorDiv.style.display = 'none';
            btn.disabled = true;
            btn.textContent = 'Checking availability...';
            
            try {
                const q = query(collection(db, "users_data"), where("username_lowercase", "==", username.toLowerCase()));
                const querySnapshot = await getDocs(q);
                
                if (!querySnapshot.empty) {
                    const existingDoc = querySnapshot.docs[0];
                    if (existingDoc.id !== currentUser.uid) {
                        errorDiv.style.display = 'block';
                        errorDiv.textContent = 'Username already taken. Please try another one.';
                        btn.disabled = false;
                        btn.textContent = 'Confirm Username';
                        return;
                    }
                }
                
                currentTrainerUsername = username;
                await updateProfile(currentUser, { displayName: username });
                await saveUserDataToFirestore();
                
                document.getElementById('username-setup-modal').classList.add('hidden');
                
                // Refresh trainer header prefix
                const authStatusContainer = document.getElementById('auth-status-container');
                if (authStatusContainer) {
                    const span = authStatusContainer.querySelector('span');
                    if (span) {
                        span.textContent = `Trainer: ${username}`;
                    }
                }
                
                renderFriendsPane();
            } catch (err) {
                console.error("Error setting username:", err);
                errorDiv.style.display = 'block';
                errorDiv.textContent = 'Failed to save username. Please try again.';
            } finally {
                btn.disabled = false;
                btn.textContent = 'Confirm Username';
            }
        });
    }
}

function setupFriendsListeners() {
    const addFriendForm = document.getElementById('add-friend-form');
    const removeFriendBtn = document.getElementById('remove-friend-btn');
    const compTabBtns = document.querySelectorAll('.comp-tab-btn');
    const friendsLoginBtn = document.getElementById('friends-login-btn');
    
    if (friendsLoginBtn) {
        friendsLoginBtn.addEventListener('click', openAuthModal);
    }
    
    if (addFriendForm) {
        addFriendForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const usernameInput = document.getElementById('friend-username-input');
            const targetUsername = usernameInput.value.trim().toLowerCase();
            const msgDiv = document.getElementById('add-friend-msg');
            
            msgDiv.style.display = 'block';
            msgDiv.style.color = '#eab308';
            msgDiv.textContent = 'Searching...';
            
            if (!currentUser) {
                msgDiv.style.color = '#ef4444';
                msgDiv.textContent = 'You must be logged in to add friends.';
                return;
            }
            
            if (currentTrainerUsername && targetUsername === currentTrainerUsername.toLowerCase()) {
                msgDiv.style.color = '#ef4444';
                msgDiv.textContent = 'You cannot add yourself as a friend!';
                return;
            }
            
            try {
                const q = query(collection(db, "users_data"), where("username_lowercase", "==", targetUsername));
                const querySnapshot = await getDocs(q);
                
                if (querySnapshot.empty) {
                    msgDiv.style.color = '#ef4444';
                    msgDiv.textContent = 'No trainer found with this username.';
                    return;
                }
                
                const friendDoc = querySnapshot.docs[0];
                const friendUid = friendDoc.id;
                const friendData = friendDoc.data();
                const friendEmail = friendData.email;
                const friendDisplayName = friendData.displayName || friendData.username || '';
                
                const userDocRef = doc(db, "users_data", currentUser.uid);
                const userDocSnap = await getDoc(userDocRef);
                let friends = [];
                let sentRequests = [];
                let incomingRequests = [];
                if (userDocSnap.exists()) {
                    const myData = userDocSnap.data();
                    friends = myData.friends || [];
                    sentRequests = myData.sentRequests || [];
                    incomingRequests = myData.incomingRequests || [];
                }
                
                const targetIncoming = friendData.incomingRequests || [];
                const requestReceivedByFriend = targetIncoming.some(r => r.uid === currentUser.uid);
                
                if (friends.some(f => f.uid === friendUid)) {
                    msgDiv.style.color = '#ef4444';
                    msgDiv.textContent = 'You are already friends with this trainer!';
                    return;
                }
                
                if (sentRequests.some(r => r.uid === friendUid) && requestReceivedByFriend) {
                    msgDiv.style.color = '#ef4444';
                    msgDiv.textContent = 'Friend request already sent!';
                    return;
                }
                
                if (incomingRequests.some(r => r.uid === friendUid)) {
                    msgDiv.style.color = '#eab308';
                    msgDiv.textContent = 'This trainer already sent you a request! Accept it below.';
                    return;
                }
                
                const batch = writeBatch(db);
                
                // 1. Add to my sentRequests if not already present
                if (!sentRequests.some(r => r.uid === friendUid)) {
                    batch.update(userDocRef, {
                        sentRequests: arrayUnion({ uid: friendUid, email: friendEmail, username: friendDisplayName })
                    });
                }
                
                // 2. Add to target user's incomingRequests
                const myDisplayName = userDocSnap.data().username || userDocSnap.data().displayName || currentUser.email.split('@')[0];
                const friendDocRef = doc(db, "users_data", friendUid);
                batch.update(friendDocRef, {
                    incomingRequests: arrayUnion({ uid: currentUser.uid, email: currentUser.email, username: myDisplayName })
                });
                
                await batch.commit();
                
                usernameInput.value = '';
                msgDiv.style.color = '#34d399';
                msgDiv.textContent = 'Friend request sent successfully!';
                
                setTimeout(() => {
                    msgDiv.style.display = 'none';
                }, 3000);
            } catch (err) {
                console.error("Error adding friend:", err);
                msgDiv.style.color = '#ef4444';
                msgDiv.textContent = 'Error adding friend. Please try again.';
            }
        });
    }
    
    if (removeFriendBtn) {
        removeFriendBtn.addEventListener('click', async () => {
            if (!currentUser || !activeFriendUid) return;
            
            if (confirm("Are you sure you want to remove this friend?")) {
                try {
                    const userDocRef = doc(db, "users_data", currentUser.uid);
                    const friendDocRef = doc(db, "users_data", activeFriendUid);
                    
                    const userDocSnap = await getDoc(userDocRef);
                    const friendDocSnap = await getDoc(friendDocRef);
                    
                    const batch = writeBatch(db);
                    let runBatch = false;
                    
                    if (userDocSnap.exists()) {
                        const currentFriends = userDocSnap.data().friends || [];
                        const updatedFriends = currentFriends.filter(f => f.uid !== activeFriendUid);
                        batch.update(userDocRef, {
                            friends: updatedFriends
                        });
                        runBatch = true;
                    }
                    
                    if (friendDocSnap.exists()) {
                        const friendFriends = friendDocSnap.data().friends || [];
                        const updatedFriendFriends = friendFriends.filter(f => f.uid !== currentUser.uid);
                        batch.update(friendDocRef, {
                            friends: updatedFriendFriends
                        });
                        runBatch = true;
                    }
                    
                    if (runBatch) {
                        await batch.commit();
                    }
                    
                    activeFriendUid = null;
                    activeFriendEmail = null;
                    renderFriendsPane();
                } catch (err) {
                    console.error("Error removing friend:", err);
                }
            }
        });
    }
    
    compTabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            compTabBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            
            const targetTab = btn.dataset.tab;
            const panes = document.querySelectorAll('.comp-pane');
            panes.forEach(pane => {
                if (pane.id === `${targetTab}-pane`) {
                    pane.classList.remove('hidden');
                } else {
                    pane.classList.add('hidden');
                }
            });
        });
    });
}

// Run application
window.addEventListener('DOMContentLoaded', () => {
    loadCaughtState();
    loadCandyState();
    loadMegaEnergyState();
    loadBuddyQuestState();
    loadTransferredState();
    setupEventListeners();
    setupBuddyWalkSubnav();
    setupEventsTabListener();
    setupFriendsListeners();
    setupUsernameSetupListener();
    loadPokedex();

    // Bind initial Login/Register button (in case onAuthStateChanged fires late)
    const initialAuthBtn = document.getElementById('auth-trigger-btn');
    if (initialAuthBtn) {
        initialAuthBtn.addEventListener('click', openAuthModal);
    }

    // Ensure event modal close is always bound regardless of tab init order
    const evModalCloseBtn = document.getElementById('event-modal-close-btn');
    const evModal = document.getElementById('event-modal');
    if (evModalCloseBtn && evModal) {
        evModalCloseBtn.addEventListener('click', () => evModal.classList.add('hidden'));
        evModal.addEventListener('click', (e) => {
            if (e.target === evModal) evModal.classList.add('hidden');
        });
    }
});

// ==========================================================================
// EVENTS PANE
// ==========================================================================
function setupEventsTabListener() {
    const container = document.getElementById('rotations-events-section');
    if (container) {
        const tabs = container.querySelectorAll('.event-tab-btn');
        tabs.forEach(btn => {
            btn.addEventListener('click', () => {
                // Update active button visual state with inline styles
                tabs.forEach(b => {
                    b.classList.remove('active');
                    b.style.background = 'none';
                    b.style.color = '#94a3b8';
                });
                btn.classList.add('active');
                btn.style.background = 'var(--accent-color)';
                btn.style.color = '#000';
                currentEventTab = btn.dataset.tab;
                renderEventsList();
            });
        });

        // Set initial visual state
        const activeTab = container.querySelector('.event-tab-btn.active');
        if (activeTab) {
            activeTab.style.background = 'var(--accent-color)';
            activeTab.style.color = '#000';
        }

        // Location / Scope filter listener
        const locSelect = document.getElementById('events-location-select');
        if (locSelect && !locSelect.dataset.bound) {
            locSelect.dataset.bound = 'true';
            locSelect.addEventListener('change', () => {
                currentEventLocation = locSelect.value;
                localStorage.setItem('pogo_events_scope', currentEventLocation);
                renderEventsList();
            });
        }
    }
    // Note: event modal close listeners are now set in DOMContentLoaded for reliability
}

function getEventLocation(ev) {
    const title = ev.title || '';
    if (title.toLowerCase().includes('global')) return null;

    // Pattern matching in-person / city headers
    // Examples:
    // "Pokémon GO City Safari: Boston (Rescheduled)" -> "Boston"
    // "Pokémon GO Wild Area 2026: Sendai • Tohoku" -> "Sendai • Tohoku"
    // "Pokémon GO Wild Area 2026: Mexico City" -> "Mexico City"
    // "Pokémon GO Tour: Alola - Kaohsiung 2027" -> "Kaohsiung"
    // "Pokémon GO Tour: Alola - Los Angeles 2027" -> "Los Angeles"
    // "Pokémon Night Out 2026 - Los Angeles" -> "Los Angeles"
    // "Pokémon Night Out 2026 - London" -> "London"
    const match = title.match(/(?:city safari|safari zone|wild area(?:\s+\d{4})?|go fest(?:\s+\d{4})?|go tour(?::\s*[^:\-]+)?|night out(?:\s+\d{4})?)\s*[:\-–—]\s*([^(\d]+?)(?:\s+\d{4}|\s*\(|$)/i);
    if (match && match[1]) {
        let loc = match[1].trim().replace(/^[\-–—:\s]+|[\-–—:\s]+$/g, '');
        if (loc && loc.toLowerCase() !== 'global') {
            if (loc.toLowerCase() === 'la') loc = 'Los Angeles';
            return loc;
        }
    }
    return null;
}

function isEventMatchingLocation(ev) {
    const loc = getEventLocation(ev);
    if (currentEventLocation === 'all') return true;
    if (currentEventLocation === 'global') return loc === null;
    if (loc === currentEventLocation) return true;
    if (loc && currentEventLocation) {
        const normLoc = loc.toLowerCase().replace(/[^a-z0-9]/g, '');
        const normFilter = currentEventLocation.toLowerCase().replace(/[^a-z0-9]/g, '');
        if (normLoc === normFilter) return true;
        if ((normLoc === 'losangeles' || normLoc === 'la') && (normFilter === 'losangeles' || normFilter === 'la')) return true;
    }
    return false;
}

function updateEventsLocationDropdown() {
    const locSelect = document.getElementById('events-location-select');
    if (!locSelect || !Array.isArray(liveEvents)) return;

    // Collect all unique locations from active/upcoming events
    const locations = new Set();
    liveEvents.forEach(ev => {
        const loc = getEventLocation(ev);
        if (loc) locations.add(loc);
    });

    const savedVal = localStorage.getItem('pogo_events_scope') || currentEventLocation || 'all';
    locSelect.innerHTML = `
        <option value="all">🌍 All Events</option>
        <option value="global">🌐 Global Only</option>
    `;

    Array.from(locations).sort().forEach(loc => {
        const opt = document.createElement('option');
        opt.value = loc;
        opt.textContent = `📍 ${loc}`;
        locSelect.appendChild(opt);
    });

    // Restore selected value if still valid
    if (Array.from(locSelect.options).some(o => o.value === savedVal)) {
        locSelect.value = savedVal;
        currentEventLocation = savedVal;
    } else {
        locSelect.value = 'all';
        currentEventLocation = 'all';
        localStorage.setItem('pogo_events_scope', 'all');
    }
}

function renderEventsPane() {
    updateEventsLocationDropdown();
    renderEventsList();
}

function isTbaDate(dateVal) {
    if (!dateVal) return true;
    if (typeof dateVal === 'string') {
        const trimmed = dateVal.trim();
        if (!trimmed || trimmed.toLowerCase() === 'tba' || trimmed.toLowerCase() === 'null') return true;
        // LeekDuck placeholder where end date is set to 23:59 PDT/PST because official end hour was not announced
        if (trimmed.includes('23:59:00.000-0700') || trimmed.includes('23:59:00.000-0800')) return true;
    }
    const d = new Date(dateVal);
    return isNaN(d.getTime());
}

function formatEventDateRange(startVal, endVal) {
    const isStartTba = isTbaDate(startVal);
    const isEndTba = isTbaDate(endVal);

    if (isStartTba && isEndTba) return "TBA";

    const startD = isStartTba ? null : new Date(startVal);
    const endD = isEndTba ? null : new Date(endVal);

    if (isEndTba) {
        const startStr = startD.toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
        return `${startStr} - TBA`;
    }
    if (isStartTba) {
        const endStr = endD.toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
        return `TBA - ${endStr}`;
    }

    return startD.toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) + 
        " - " + endD.toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function formatEventTimeRange(startVal, endVal) {
    const isStartTba = isTbaDate(startVal);
    const isEndTba = isTbaDate(endVal);

    if (isStartTba && isEndTba) return "TBA";
    if (isEndTba) {
        const s = new Date(startVal);
        return s.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' - TBA';
    }
    if (isStartTba) {
        const e = new Date(endVal);
        return 'TBA - ' + e.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }

    const s = new Date(startVal);
    const e = new Date(endVal);
    return s.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' - ' + e.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function openEventModal(ev) {
    const modal = document.getElementById('event-modal');
    if (!modal) return;

    const bannerEl = document.getElementById('event-modal-banner');
    const categoryEl = document.getElementById('event-modal-category');
    const dateEl = document.getElementById('event-modal-date');
    const countdownEl = document.getElementById('event-modal-countdown');
    const titleEl = document.getElementById('event-modal-title');
    const descEl = document.getElementById('event-modal-desc');
    const bonusesEl = document.getElementById('event-modal-bonuses');
    const spawnsEl = document.getElementById('event-modal-spawns');
    const linkEl = document.getElementById('event-modal-link');

    // Banner image
    if (bannerEl) {
        if (ev.banner) {
            bannerEl.style.backgroundImage = `url(${ev.banner})`;
            bannerEl.style.display = 'block';
        } else {
            bannerEl.style.backgroundImage = 'none';
            bannerEl.style.background = 'linear-gradient(135deg, #1e293b, #0f172a)';
        }
    }

    // Category Badge (Readable contrast text)
    let categoryColor = '#60a5fa'; // Readable pastel blue
    let categoryBg = 'rgba(59, 130, 246, 0.2)';
    if (ev.category.includes('Spotlight')) {
        categoryColor = '#fcd34d'; // yellow
        categoryBg = 'rgba(245, 166, 35, 0.2)';
    } else if (ev.category.includes('Community')) {
        categoryColor = '#34d399'; // green
        categoryBg = 'rgba(16, 185, 129, 0.2)';
    } else if (ev.category.includes('Raid')) {
        categoryColor = '#f87171'; // red
        categoryBg = 'rgba(239, 68, 68, 0.2)';
    }
    if (categoryEl) {
        const modalLoc = getEventLocation(ev);
        const modalLocBadge = modalLoc ? `<span style="font-size: 0.65rem; font-weight: 800; color: #f43f5e; background: rgba(244, 63, 94, 0.2); border: 1px solid rgba(244, 63, 94, 0.5); padding: 4px 10px; border-radius: 6px; text-transform: uppercase; letter-spacing: 0.5px; display: inline-flex; align-items: center; gap: 4px;"><i class="fa-solid fa-location-dot"></i>${modalLoc}</span>` : '';
        categoryEl.innerHTML = `<span style="font-size: 0.65rem; font-weight: 800; color: ${categoryColor}; background: ${categoryBg}; border: 1px solid ${categoryColor}40; padding: 4px 10px; border-radius: 6px; text-transform: uppercase; letter-spacing: 0.5px; text-shadow: 0 1px 2px rgba(0,0,0,0.5);">${ev.category}</span> ${modalLocBadge} ${ev.rumorTag ? rumorBadgeHtml(ev.rumorTag, true) : ''}`;
    }

    // Dates
    const startD = isTbaDate(ev.start) ? null : new Date(ev.start);
    const endD = isTbaDate(ev.end) ? null : new Date(ev.end);
    const dateStr = formatEventDateRange(ev.start, ev.end);
    if (dateEl) dateEl.textContent = dateStr;

    // Countdown / Status
    const now = new Date();
    let timeLabel = '';
    if (!startD) {
        timeLabel = `<span style="font-size: 0.72rem; font-weight: 700; color: #94a3b8; background: rgba(148, 163, 184, 0.15); padding: 4px 10px; border-radius: 20px; display: inline-flex; align-items: center; gap: 4px;"><i class="fa-solid fa-clock"></i> Date TBA</span>`;
    } else if (!endD) {
        if (now >= startD) {
            timeLabel = `<span style="font-size: 0.72rem; font-weight: 700; color: #34d399; background: rgba(52, 211, 153, 0.15); padding: 4px 10px; border-radius: 20px; display: inline-flex; align-items: center; gap: 4px;"><i class="fa-solid fa-bolt"></i> Ongoing (End TBA)</span>`;
        } else {
            const diff = startD - now;
            const days = Math.floor(diff / (1000 * 60 * 60 * 24));
            const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
            const timeText = days > 0 ? `${days}d ${hours}h` : `${hours}h`;
            timeLabel = `<span style="font-size: 0.72rem; font-weight: 700; color: #34d399; background: rgba(52, 211, 153, 0.15); padding: 4px 10px; border-radius: 20px; display: inline-flex; align-items: center; gap: 4px;"><i class="fa-solid fa-calendar"></i> Starts in ${timeText}</span>`;
        }
    } else if (now >= startD && now <= endD) {
        const diff = endD - now;
        const days = Math.floor(diff / (1000 * 60 * 60 * 24));
        const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
        const timeText = days > 0 ? `${days}d ${hours}h` : `${hours}h`;
        timeLabel = `<span style="font-size: 0.72rem; font-weight: 700; color: #ef4444; background: rgba(239, 68, 68, 0.15); padding: 4px 10px; border-radius: 20px; display: inline-flex; align-items: center; gap: 4px;"><i class="fa-solid fa-clock"></i> Ends in ${timeText}</span>`;
    } else if (now < startD) {
        const diff = startD - now;
        const days = Math.floor(diff / (1000 * 60 * 60 * 24));
        const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
        const timeText = days > 0 ? `${days}d ${hours}h` : `${hours}h`;
        timeLabel = `<span style="font-size: 0.72rem; font-weight: 700; color: #34d399; background: rgba(52, 211, 153, 0.15); padding: 4px 10px; border-radius: 20px; display: inline-flex; align-items: center; gap: 4px;"><i class="fa-solid fa-calendar"></i> Starts in ${timeText}</span>`;
    } else {
        timeLabel = `<span style="font-size: 0.72rem; font-weight: 700; color: #94a3b8; background: rgba(148, 163, 184, 0.15); padding: 4px 10px; border-radius: 20px; display: inline-flex; align-items: center; gap: 4px;"><i class="fa-solid fa-check"></i> Concluded</span>`;
    }
    if (countdownEl) countdownEl.innerHTML = timeLabel;

    // Title and Desc
    if (titleEl) titleEl.textContent = ev.title;
    if (descEl) descEl.textContent = ev.desc;

    // Bonuses
    if (bonusesEl) {
        bonusesEl.innerHTML = '';
        if (ev.details && Array.isArray(ev.details.bonuses) && ev.details.bonuses.length > 0) {
            const listItems = ev.details.bonuses.map(b => `<li style="font-size: 0.82rem; color: var(--text-secondary); line-height: 1.4; margin-bottom: 5px;"><i class="fa-solid fa-gift" style="color: var(--accent-color); font-size: 0.72rem; margin-right: 6px;"></i> ${b}</li>`).join('');
            bonusesEl.innerHTML = `
                <span style="font-size: 0.78rem; font-weight: 800; color: var(--text-primary); text-transform: uppercase; letter-spacing: 0.5px; display: block; margin-bottom: 6px;">Active Bonuses</span>
                <ul style="margin: 0; padding: 0; list-style: none;">${listItems}</ul>
            `;
            bonusesEl.style.display = 'block';
        } else {
            bonusesEl.style.display = 'none';
        }
    }

    // Spawns
    if (spawnsEl) {
        spawnsEl.innerHTML = '';
        const allSpawns = [];
        if (ev.details) {
            if (Array.isArray(ev.details.spawns)) allSpawns.push(...ev.details.spawns);
            if (Array.isArray(ev.details.features)) allSpawns.push(...ev.details.features);
            // Merge shiny list into main list instead of pushing separately (avoids duplicates)
            if (Array.isArray(ev.details.shiny)) {
                ev.details.shiny.forEach(shinyEntry => {
                    const existing = allSpawns.find(s => s.name && shinyEntry.name && s.name.toLowerCase() === shinyEntry.name.toLowerCase());
                    if (existing) {
                        existing.shiny_available = true; // upgrade existing entry with shiny flag
                    } else {
                        allSpawns.push({ ...shinyEntry, shiny_available: true });
                    }
                });
            }
        }

        if (allSpawns.length > 0) {
            // Deduplicate by canonical name (case-insensitive), merging shiny flags
            const seen = new Map();
            allSpawns.forEach(s => {
                if (!s.name) return;
                const key = s.name.toLowerCase() + '|' + (s.form || '').toLowerCase() + '|' + (s.day || 0);
                if (seen.has(key)) {
                    if (s.shiny_available) seen.get(key).shiny_available = true;
                } else {
                    seen.set(key, { ...s });
                }
            });
            const uniqueSpawns = Array.from(seen.values());

            const spawnHtml = uniqueSpawns.map(spawn => {
                const matchedPoke = pokemonDatabase.find(p => p.name && spawn.name && p.name.toLowerCase() === spawn.name.toLowerCase());
                const isTransferred = matchedPoke && isPokemonTransferred(matchedPoke);
                const isMissing = matchedPoke && (isPokemonMissing(matchedPoke) || isTransferred);
                const isCandyNeeded = matchedPoke && (familyNeedsCandies(matchedPoke) || needsCandies(matchedPoke));

                // Format the raw API name into a readable display name
                const baseDisplayName = matchedPoke ? matchedPoke.name : formatSpawnName(spawn.name);
                const displayName = spawn.form ? `${baseDisplayName} (${spawn.form})` : baseDisplayName;

                let highlightStyle = 'border: 1px solid rgba(255,255,255,0.05);';
                if (matchedPoke) {
                    if (isTransferred) highlightStyle = 'border: 1px solid rgba(59, 130, 246, 0.3); background: rgba(59, 130, 246, 0.03);';
                    else if (isMissing) highlightStyle = 'border: 1px solid rgba(239, 68, 68, 0.3); background: rgba(239, 68, 68, 0.03);';
                    else if (isCandyNeeded) highlightStyle = 'border: 1px solid rgba(245, 166, 35, 0.3); background: rgba(245, 166, 35, 0.03);';
                }

                const shinySparkle = spawn.shiny_available ? `
                    <svg viewBox="0 0 24 24" fill="currentColor" title="Shiny Available" style="width: 10px; height: 10px; color: #f5a623; position: absolute; top: 2px; right: 2px; filter: drop-shadow(0 0 2px rgba(245, 166, 35, 0.8));">
                        <path d="M12 2l1.6 3.9 3.9 1.6-3.9 1.6-1.6 3.9-1.6-3.9-3.9-1.6 3.9-1.6zM6 14l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1zM18 13l0.8 2 2 0.8-2 0.8-0.8 2-0.8-2-2-0.8 2-0.8z"/>
                    </svg>
                ` : '';

                const matchedId = matchedPoke ? matchedPoke.id : '';
                // For matched Pokémon use PokeAPI official artwork.
                // For unmatched (Megas, alternate forms) fall back to spawn.asset_url from the events API.
                let pokeImgUrl;
                if (matchedPoke && spawn.form) {
                    pokeImgUrl = rumorFormImage(spawn.form, matchedPoke);
                } else if (matchedPoke) {
                    pokeImgUrl = getActivePokemonImageUrl(matchedPoke);
                } else {
                    // Forms ("Alolan Sandshrew", Megas): official artwork when PokeAPI has it, GO icon only as last resort
                    const basePoke = findPokemonByName(spawn.name);
                    pokeImgUrl = basePoke ? officialFormArt(spawn.name, basePoke, spawn.asset_url) : (spawn.asset_url || '');
                }

                let titleText = spawn.shiny_available ? `${displayName} (Shiny Available)` : displayName;
                if (spawn.rumorTag) {
                    titleText += ` - ${rumorTagStyle(spawn.rumorTag).label}, not confirmed`;
                    highlightStyle = `border: 1px dashed ${rumorTagStyle(spawn.rumorTag).color};`;
                }
                const rumorStrip = spawn.rumorTag ? `<span style="position: absolute; bottom: -7px; left: 50%; transform: translateX(-50%); font-size: 0.5rem; font-weight: 800; letter-spacing: 0.4px; text-transform: uppercase; color: ${rumorTagStyle(spawn.rumorTag).color}; background: #0b1322; border: 1px solid ${rumorTagStyle(spawn.rumorTag).color}88; padding: 0 4px; border-radius: 4px; white-space: nowrap;">${rumorTagStyle(spawn.rumorTag).label}</span>` : '';

                return `
                    <div ${matchedPoke ? `class="clickable-spawn-icon" data-id="${matchedId}"` : ''} title="${titleText}" style="position: relative; width: 54px; height: 54px; display: flex; align-items: center; justify-content: center; background: rgba(255,255,255,0.02); border-radius: 8px; ${highlightStyle} padding: 4px; cursor: ${matchedPoke ? 'pointer' : 'default'}; transition: transform 0.2s ease;">
                        ${shinySparkle}
                        <img src="${thumb(pokeImgUrl)}" alt="${displayName}" style="width: 100%; height: 100%; object-fit: contain;${spawn.rumorTag ? ' opacity: 0.8;' : ''}" onerror="this.style.display='none'">
                        ${rumorStrip}
                    </div>
                `;
            });

            // Multi-day events with per-day Pokémon: one row per day ("All days" first)
            const rowHtml = html => `<div style="display: flex; gap: 8px; flex-wrap: wrap; row-gap: 14px;">${html}</div>`;
            let spawnRows;
            if (uniqueSpawns.some(s => s.day)) {
                const dayOpts = eventDayOptions(ev.start, ev.end);
                const groups = [...new Set(uniqueSpawns.map(s => s.day || 0))].sort((a, b) => a - b);
                spawnRows = groups.map(g => {
                    const opt = dayOpts.find(o => o.idx === g);
                    const label = g === 0 ? 'All days' : (opt ? opt.label : `Day ${g}`);
                    const items = uniqueSpawns.map((s, i) => (s.day || 0) === g ? spawnHtml[i] : '').join('');
                    return `<div style="margin-bottom: 10px;"><span style="font-size: 0.68rem; font-weight: 800; color: var(--accent-color); text-transform: uppercase; letter-spacing: 0.4px; display: block; margin-bottom: 6px;">${label}</span>${rowHtml(items)}</div>`;
                }).join('');
            } else {
                spawnRows = rowHtml(spawnHtml.join(''));
            }

            spawnsEl.innerHTML = `
                <span style="font-size: 0.78rem; font-weight: 800; color: var(--text-primary); text-transform: uppercase; letter-spacing: 0.5px; display: block; margin-bottom: 8px;">Featured Pokémon</span>
                ${spawnRows}
            `;
            spawnsEl.style.display = 'block';

            {
                const toPoke = s => pokemonDatabase.find(p => p.name && s.name && p.name.toLowerCase() === s.name.toLowerCase());
                const days = [...new Set(uniqueSpawns.map(s => s.day || 0))].filter(d => d > 0).sort((a, b) => a - b);
                if (days.length > 1) {
                    // Multi-day Community Day: one recommendation per day (that day's Pokémon + all-days ones)
                    const dayOpts = eventDayOptions(ev.start, ev.end);
                    days.forEach(d => {
                        const opt = dayOpts.find(o => o.idx === d);
                        const pokes = uniqueSpawns.filter(s => !s.day || s.day === d).map(toPoke);
                        spawnsEl.insertAdjacentHTML('beforeend', renderEventRecommendedMegas(pokes, opt ? opt.label : `Day ${d}`));
                    });
                } else {
                    spawnsEl.insertAdjacentHTML('beforeend', renderEventRecommendedMegas(uniqueSpawns.map(toPoke)));
                }
                // Selecting a Mega highlights the featured Pokémon it boosts; click again to clear
                const megaCards = spawnsEl.querySelectorAll('.recommended-mega-card');
                // Small tags so the cards stay compact in the modal
                spawnsEl.querySelectorAll('.recommended-mega-card strong + span').forEach(t => { t.style.fontSize = '0.5rem'; t.style.padding = '0 4px'; t.style.borderRadius = '4px'; t.style.background = 'rgba(255,255,255,0.06)'; });
                megaCards.forEach(card => {
                    card.addEventListener('click', () => {
                        const wasSelected = card.classList.contains('selected');
                        megaCards.forEach(c => { c.classList.remove('selected'); c.style.outline = ''; });
                        const boosted = new Set(wasSelected ? [] : card.dataset.boosted.split(','));
                        if (!wasSelected) { card.classList.add('selected'); card.style.outline = '2px solid #ec4899'; }
                        spawnsEl.querySelectorAll('[title]').forEach(icon => {
                            if (!icon.querySelector('img') || icon.closest('.recommended-mega-card')) return;
                            const hit = boosted.has(icon.dataset.id || '');
                            icon.style.opacity = wasSelected || hit ? '' : '0.3';
                            icon.style.boxShadow = !wasSelected && hit ? '0 0 0 2px #ec4899' : '';
                        });
                    });
                });
            }

            spawnsEl.querySelectorAll('.clickable-spawn-icon').forEach(icon => {
                icon.addEventListener('click', () => {
                    const id = icon.dataset.id;
                    if (id) {
                        modal.classList.add('hidden'); // Close event modal
                        openModal(id); // Open pokemon modal
                    }
                });
            });
        } else {
            spawnsEl.style.display = 'none';
        }
    }

    // Infographic of this event
    const igBtn = document.getElementById('event-modal-infographic');
    if (igBtn) igBtn.onclick = () => window.openEventInfographic(ev);

    // External Link
    if (linkEl) {
        linkEl.href = ev.url || '';
        linkEl.style.display = ev.url ? 'inline-flex' : 'none';
    }

    modal.classList.remove('hidden');
}

function createEventCardElement(ev, now) {
    const card = document.createElement('div');
    card.className = 'event-card-item';
    card.style.cssText = `
        background: var(--bg-secondary);
        border: 1px solid var(--border-color);
        border-radius: 12px;
        overflow: hidden;
        display: flex;
        flex-direction: column;
        box-shadow: 0 4px 15px -3px rgba(0,0,0,0.2);
        transition: transform 0.2s ease, box-shadow 0.2s ease;
        cursor: pointer;
    `;
    card.addEventListener('mouseenter', () => {
        card.style.transform = 'translateY(-3px)';
        card.style.boxShadow = '0 10px 25px -5px rgba(0,0,0,0.3)';
    });
    card.addEventListener('mouseleave', () => {
        card.style.transform = 'translateY(0)';
        card.style.boxShadow = '0 4px 15px -3px rgba(0,0,0,0.2)';
    });

    const startD = isTbaDate(ev.start) ? null : new Date(ev.start);
    const endD = isTbaDate(ev.end) ? null : new Date(ev.end);
    const dateStr = formatEventDateRange(ev.start, ev.end);

    let timeLabel = '';
    if (!startD) {
        timeLabel = `<span style="font-size: 0.72rem; font-weight: 700; color: #94a3b8; background: rgba(148, 163, 184, 0.15); padding: 3px 8px; border-radius: 20px; display: inline-flex; align-items: center; gap: 4px;"><i class="fa-solid fa-clock"></i> Date TBA</span>`;
    } else if (!endD) {
        if (now >= startD) {
            timeLabel = `<span style="font-size: 0.72rem; font-weight: 700; color: #34d399; background: rgba(52, 211, 153, 0.15); padding: 3px 8px; border-radius: 20px; display: inline-flex; align-items: center; gap: 4px;"><i class="fa-solid fa-bolt"></i> Ongoing (End TBA)</span>`;
        } else {
            const diff = startD - now;
            const days = Math.floor(diff / (1000 * 60 * 60 * 24));
            const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
            const timeText = days > 0 ? `${days}d ${hours}h` : `${hours}h`;
            timeLabel = `<span style="font-size: 0.72rem; font-weight: 700; color: #34d399; background: rgba(52, 211, 153, 0.15); padding: 3px 8px; border-radius: 20px; display: inline-flex; align-items: center; gap: 4px;"><i class="fa-solid fa-calendar"></i> Starts in ${timeText}</span>`;
        }
    } else if (now >= startD && now <= endD) {
        const diff = endD - now;
        const days = Math.floor(diff / (1000 * 60 * 60 * 24));
        const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
        const timeText = days > 0 ? `${days}d ${hours}h` : `${hours}h`;
        timeLabel = `<span style="font-size: 0.72rem; font-weight: 700; color: #ef4444; background: rgba(239, 68, 68, 0.15); padding: 3px 8px; border-radius: 20px; display: inline-flex; align-items: center; gap: 4px;"><i class="fa-solid fa-clock"></i> Ends in ${timeText}</span>`;
    } else if (now < startD) {
        const diff = startD - now;
        const days = Math.floor(diff / (1000 * 60 * 60 * 24));
        const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
        const timeText = days > 0 ? `${days}d ${hours}h` : `${hours}h`;
        timeLabel = `<span style="font-size: 0.72rem; font-weight: 700; color: #34d399; background: rgba(52, 211, 153, 0.15); padding: 3px 8px; border-radius: 20px; display: inline-flex; align-items: center; gap: 4px;"><i class="fa-solid fa-calendar"></i> Starts in ${timeText}</span>`;
    } else {
        timeLabel = `<span style="font-size: 0.72rem; font-weight: 700; color: #94a3b8; background: rgba(148, 163, 184, 0.15); padding: 3px 8px; border-radius: 20px; display: inline-flex; align-items: center; gap: 4px;"><i class="fa-solid fa-check"></i> Concluded</span>`;
    }

    let categoryColor = '#60a5fa';
    let categoryBg = 'rgba(59, 130, 246, 0.15)';
    let categoryIcon = 'fa-calendar-days';
    const catLower = (ev.category || '').toLowerCase();
    if (catLower.includes('spotlight')) {
        categoryColor = '#fcd34d';
        categoryBg = 'rgba(245, 166, 35, 0.15)';
        categoryIcon = 'fa-star';
    } else if (catLower.includes('community')) {
        categoryColor = '#34d399';
        categoryBg = 'rgba(16, 185, 129, 0.15)';
        categoryIcon = 'fa-people-group';
    } else if (catLower.includes('raid')) {
        categoryColor = '#f87171';
        categoryBg = 'rgba(239, 68, 68, 0.15)';
        categoryIcon = 'fa-hand-fist';
    } else if (catLower.includes('battle league') || catLower.includes('gbl')) {
        categoryColor = '#818cf8';
        categoryBg = 'rgba(129, 140, 248, 0.15)';
        categoryIcon = 'fa-shield-halved';
    } else if (catLower.includes('season')) {
        categoryColor = '#38bdf8';
        categoryBg = 'rgba(56, 189, 248, 0.15)';
        categoryIcon = 'fa-sun';
    } else if (catLower.includes('max')) {
        categoryColor = '#fb923c';
        categoryBg = 'rgba(251, 146, 60, 0.15)';
        categoryIcon = 'fa-bolt';
    }

    const categoryBadge = `<span style="display: inline-flex; align-items: center; gap: 5px; font-size: 0.65rem; font-weight: 700; color: ${categoryColor}; background: rgba(11, 19, 34, 0.85); border: 1px solid ${categoryColor}55; padding: 3px 8px; border-radius: 6px; white-space: nowrap; backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px); box-shadow: 0 2px 8px rgba(0,0,0,0.5);"><i class="fa-solid ${categoryIcon}" style="font-size:0.58rem;"></i>${ev.category}</span>`;

    const evLocation = getEventLocation(ev);
    const locationBadge = evLocation ? `<span style="display: inline-flex; align-items: center; gap: 4px; font-size: 0.65rem; font-weight: 800; color: #f43f5e; background: rgba(11, 19, 34, 0.88); border: 1px solid rgba(244, 63, 94, 0.5); padding: 3px 8px; border-radius: 6px; white-space: nowrap; backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px); box-shadow: 0 2px 8px rgba(0,0,0,0.5);"><i class="fa-solid fa-location-dot" style="font-size:0.58rem;"></i>${evLocation}</span>` : '';

    const rumoredFeats = (ev.details && Array.isArray(ev.details.features)) ? ev.details.features.filter(f => f && f.rumorTag) : [];
    const cardRumorTag = ev.rumorTag || (rumoredFeats[0] && rumoredFeats[0].rumorTag) || null;
    const cardRumorBadge = cardRumorTag ? rumorBadgeHtml(cardRumorTag, false) : '';
    if (ev.rumorTag) card.style.border = `1px dashed ${rumorTagStyle(ev.rumorTag).color}88`;
    const bannerHtml = ev.banner ? `
        <div style="width: 100%; height: 130px; position: relative; overflow: hidden; background: #0b1322;">
            <img src="${ev.banner}" alt="${ev.title}" style="width: 100%; height: 100%; object-fit: cover;">
            <div style="position: absolute; bottom: 8px; left: 8px; z-index: 2; display: flex; gap: 6px; flex-wrap: wrap;">
                ${categoryBadge}
                ${locationBadge}
                ${cardRumorBadge}
            </div>
        </div>
    ` : `
        <div style="width: 100%; height: 50px; background: linear-gradient(135deg, #1e293b, #0f172a); position: relative; display: flex; align-items: center; padding-left: 8px; gap: 6px;">
            ${categoryBadge}
            ${locationBadge}
            ${cardRumorBadge}
        </div>
    `;
    card.innerHTML = `
        ${bannerHtml}
        <div style="padding: 1rem; display: flex; flex-direction: column; gap: 4px; flex-grow: 1; justify-content: space-between;">
            <div>
                <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; margin-bottom: 4px;">
                    <span style="font-size: 0.75rem; color: var(--text-secondary); font-weight: 500; display: flex; align-items: center; gap: 4px;">
                        <i class="fa-regular fa-calendar-days"></i> ${dateStr}
                    </span>
                    ${timeLabel}
                </div>
                <div style="display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-top: 2px;">
                    <h3 style="font-size: 1.05rem; font-weight: 700; color: var(--text-primary); margin: 0; line-height: 1.25;">
                        ${ev.title}
                    </h3>
                    <i class="fa-solid fa-arrow-up-right-from-square" style="color: var(--text-secondary); font-size: 0.85rem; opacity: 0.7;"></i>
                </div>
                ${rumoredFeats.length ? `<div style="margin-top: 6px; font-size: 0.75rem; color: var(--text-secondary); display: flex; align-items: center; gap: 5px;"><i class="fa-solid fa-circle-question" style="color: ${rumorTagStyle(cardRumorTag).color};"></i> Likely: ${rumorLikelyText(rumoredFeats)}</div>` : ''}
            </div>
        </div>
    `;

    card.addEventListener('click', () => {
        openEventModal(ev);
    });

    return card;
}

function getEventContext(ev) {
    const t = (ev.title || '').toLowerCase();
    let typeLabel = 'Event';
    let badgeColor = '#60a5fa';
    let badgeBg = 'rgba(59, 130, 246, 0.2)';
    let icon = 'fa-calendar-check';

    if (t.includes('spotlight hour')) {
        typeLabel = 'Spotlight Hour';
        badgeColor = '#fcd34d';
        badgeBg = 'rgba(245, 166, 35, 0.25)';
        icon = 'fa-star';
    } else if (t.includes('raid hour')) {
        typeLabel = 'Raid Hour';
        badgeColor = '#f87171';
        badgeBg = 'rgba(239, 68, 68, 0.25)';
        icon = 'fa-shield-halved';
    } else if (t.includes('community day')) {
        typeLabel = 'Community Day';
        badgeColor = '#34d399';
        badgeBg = 'rgba(16, 185, 129, 0.25)';
        icon = 'fa-people-group';
    } else if (t.includes('max monday')) {
        typeLabel = 'Max Monday';
        badgeColor = '#fb923c';
        badgeBg = 'rgba(251, 146, 60, 0.25)';
        icon = 'fa-bolt';
    } else if (t.includes('hatch day')) {
        typeLabel = 'Hatch Day';
        badgeColor = '#38bdf8';
        badgeBg = 'rgba(56, 189, 248, 0.25)';
        icon = 'fa-egg';
    } else if (t.includes('max battle day')) {
        typeLabel = 'Max Battle Day';
        badgeColor = '#f97316';
        badgeBg = 'rgba(249, 115, 22, 0.25)';
        icon = 'fa-bolt-lightning';
    } else if (t.includes('mega raid day')) {
        typeLabel = 'Super Mega Raid Day';
        badgeColor = '#e11d48';
        badgeBg = 'rgba(225, 29, 72, 0.25)';
        icon = 'fa-hand-fist';
    } else if (t.includes('raid day')) {
        typeLabel = 'Raid Day';
        badgeColor = '#f87171';
        badgeBg = 'rgba(239, 68, 68, 0.25)';
        icon = 'fa-hand-fist';
    }

    const timeStr = formatEventTimeRange(ev.start, ev.end);

    return { typeLabel, badgeColor, badgeBg, icon, timeStr };
}

function getEventFeaturedPokemonList(ev) {
    if (!pokemonDatabase || pokemonDatabase.length === 0) return [];
    const found = [];
    const seenPokeIds = new Set();
    // Only (Super) Mega Raid Days feature Mega forms; a plain "Raid Day" uses the regular artwork
    const isRaidDay = /mega raid day/i.test(ev.title || '') || /mega raid day/i.test(ev.category || '');

    // 1. Check if event details explicitly contain spawns or features
    if (ev.details) {
        const candidateList = [];
        if (Array.isArray(ev.details.spawns)) candidateList.push(...ev.details.spawns);
        if (Array.isArray(ev.details.features)) candidateList.push(...ev.details.features);
        // Raid Hours / Raid Days: the scraped raid bosses are the featured Pokémon
        if (!candidateList.length && Array.isArray(ev.details.raids)) candidateList.push(...ev.details.raids.slice(0, 12));
        for (const cand of candidateList) {
            if (!cand || !cand.name) continue;
            const candName = cand.name.toLowerCase();
            let matched = pokemonDatabase.find(p => p.name && p.name.toLowerCase() === candName);
            // Form names from LeekDuck ("Alolan Sandshrew", "Mega Gengar"): official artwork of that form
            if (!matched && !cand.form) {
                const basePoke = findPokemonByName(cand.name);
                if (basePoke && !seenPokeIds.has('n:' + candName)) {
                    seenPokeIds.add('n:' + candName);
                    seenPokeIds.add(basePoke.id);
                    found.push({ name: formatSpawnName(cand.name), id: basePoke.id, img: officialFormArt(cand.name, basePoke, cand.asset_url), rumorTag: cand.rumorTag || null, day: cand.day || 0 });
                }
                continue;
            }
            if (matched && cand.form) {
                const formKey = `${matched.id}|${cand.form}`;
                if (!seenPokeIds.has(formKey)) {
                    seenPokeIds.add(formKey);
                    seenPokeIds.add(matched.id);
                    found.push({ name: `${matched.name} (${cand.form})`, id: matched.id, img: rumorFormImage(cand.form, matched), rumorTag: cand.rumorTag || null, day: cand.day || 0 });
                }
                continue;
            }
            // the same Pokémon can be featured on more than one day of a multi-day event
            const dayKey = cand.day ? `${matched && matched.id}|d${cand.day}` : null;
            if (matched && (dayKey ? !seenPokeIds.has(dayKey) : !seenPokeIds.has(matched.id))) {
                if (dayKey) seenPokeIds.add(dayKey);
                let img = matched.img || cand.asset_url || `${POKE_SPRITE_BASE_URL}/${matched.id}.png`;
                let name = matched.name;
                if (isRaidDay) {
                    const megaImg = getPokemonImageUrl(`Mega ${matched.name}`, matched);
                    if (megaImg && megaImg !== matched.img) {
                        img = megaImg;
                        name = `Mega ${matched.name}`;
                    }
                }
                seenPokeIds.add(matched.id);
                found.push({
                    name: name,
                    id: matched.id,
                    img: img,
                    rumorTag: cand.rumorTag || null,
                    day: cand.day || 0
                });
            }
        }
    }

    // 2. Extract Pokemon name(s) and specific Form(s) from event title
    const cleanTitle = ' ' + (ev.title || '').toLowerCase().replace(/[^a-z0-9]/g, ' ') + ' ';
    const sortedDb = [...pokemonDatabase].sort((a, b) => (b.name ? b.name.length : 0) - (a.name ? a.name.length : 0));

    for (const p of sortedDb) {
        if (!p.name || p.name.length < 3) continue;
        if (seenPokeIds.has(p.id)) continue;

        const pNameLower = p.name.toLowerCase().replace(/[^a-z0-9]/g, ' ');
        if (cleanTitle.includes(' ' + pNameLower + ' ')) {
            let sprite = p.img || `${POKE_SPRITE_BASE_URL}/${p.id}.png`;
            let displayName = p.name;

            // Check raw forms in rawPokedexData if available
            let rawAssetForms = [];
            if (rawPokedexData && Array.isArray(rawPokedexData)) {
                const rawEntry = rawPokedexData.find(raw => String(raw.dexNr) === String(p.id));
                if (rawEntry && Array.isArray(rawEntry.assetForms)) {
                    rawAssetForms = rawEntry.assetForms;
                }
            }

            // Specific form detection and sprite matching
            if (cleanTitle.includes('origin') && rawAssetForms.some(a => a.form === 'ORIGIN')) {
                const f = rawAssetForms.find(a => a.form === 'ORIGIN');
                if (f && f.image) { sprite = officialFormArt('Origin ' + p.name, p, f.image); displayName += ' (Origin)'; }
            } else if (cleanTitle.includes('altered') && rawAssetForms.some(a => a.form === 'ALTERED')) {
                const f = rawAssetForms.find(a => a.form === 'ALTERED');
                if (f && f.image) { sprite = officialFormArt('Altered ' + p.name, p, f.image); displayName += ' (Altered)'; }
            } else if (cleanTitle.includes('dawn wings') && rawAssetForms.some(a => a.form === 'DAWN_WINGS')) {
                const f = rawAssetForms.find(a => a.form === 'DAWN_WINGS');
                if (f && f.image) { sprite = officialFormArt('Dawn Wings ' + p.name, p, f.image); displayName += ' (Dawn Wings)'; }
            } else if (cleanTitle.includes('dusk mane') && rawAssetForms.some(a => a.form === 'DUSK_MANE')) {
                const f = rawAssetForms.find(a => a.form === 'DUSK_MANE');
                if (f && f.image) { sprite = officialFormArt('Dusk Mane ' + p.name, p, f.image); displayName += ' (Dusk Mane)'; }
            } else if (cleanTitle.includes('alolan') && rawAssetForms.some(a => a.form === 'ALOLA')) {
                const f = rawAssetForms.find(a => a.form === 'ALOLA');
                if (f && f.image) { sprite = officialFormArt('Alolan ' + p.name, p, f.image); displayName += ' (Alolan)'; }
            } else if (cleanTitle.includes('galarian') && rawAssetForms.some(a => a.form === 'GALARIAN')) {
                const f = rawAssetForms.find(a => a.form === 'GALARIAN');
                if (f && f.image) { sprite = officialFormArt('Galarian ' + p.name, p, f.image); displayName += ' (Galarian)'; }
            } else if (cleanTitle.includes('hisuian') && rawAssetForms.some(a => a.form === 'HISUIAN')) {
                const f = rawAssetForms.find(a => a.form === 'HISUIAN');
                if (f && f.image) { sprite = officialFormArt('Hisuian ' + p.name, p, f.image); displayName += ' (Hisuian)'; }
            } else if (cleanTitle.includes('paldean') && rawAssetForms.some(a => a.form && a.form.startsWith('PALDEA'))) {
                const f = rawAssetForms.find(a => a.form && a.form.startsWith('PALDEA'));
                if (f && f.image) { sprite = officialFormArt('Paldean ' + p.name, p, f.image); displayName += ' (Paldean)'; }
            } else if (cleanTitle.includes('therian') && rawAssetForms.some(a => a.form === 'THERIAN')) {
                const f = rawAssetForms.find(a => a.form === 'THERIAN');
                if (f && f.image) { sprite = officialFormArt('Therian ' + p.name, p, f.image); displayName += ' (Therian)'; }
            } else if (cleanTitle.includes('incarnate') && rawAssetForms.some(a => a.form === 'INCARNATE')) {
                const f = rawAssetForms.find(a => a.form === 'INCARNATE');
                if (f && f.image) { sprite = officialFormArt('Incarnate ' + p.name, p, f.image); displayName += ' (Incarnate)'; }
            } else if (/ (gigantamax|g max|gmax) /.test(cleanTitle)) {
                const gmaxImg = getPokemonImageUrl(`Gigantamax ${p.name}`, p);
                if (gmaxImg) sprite = gmaxImg;
                displayName = 'Gigantamax ' + displayName;
            } else if (cleanTitle.includes('mega') && rawAssetForms.some(a => a.form === 'MEGA')) {
                const f = rawAssetForms.find(a => a.form === 'MEGA');
                if (f && f.image) { sprite = officialFormArt('Mega ' + p.name, p, f.image); displayName = 'Mega ' + displayName; }
            } else if (cleanTitle.includes('primal') && rawAssetForms.some(a => a.form === 'PRIMAL')) {
                const f = rawAssetForms.find(a => a.form === 'PRIMAL');
                if (f && f.image) { sprite = officialFormArt('Primal ' + p.name, p, f.image); displayName = 'Primal ' + displayName; }
            } else if (isRaidDay) {
                // If event is a Raid Day, prioritize Mega/Primal sprite if available
                const megaImg = getPokemonImageUrl(`Mega ${p.name}`, p);
                if (megaImg && megaImg !== p.img) {
                    sprite = megaImg;
                    displayName = 'Mega ' + displayName;
                } else {
                    const primalImg = getPokemonImageUrl(`Primal ${p.name}`, p);
                    if (primalImg && primalImg !== p.img) {
                        sprite = primalImg;
                        displayName = 'Primal ' + displayName;
                    }
                }
            }

            const matchIdx = cleanTitle.indexOf(' ' + pNameLower + ' ');

            seenPokeIds.add(p.id);
            found.push({
                name: displayName,
                id: p.id,
                img: sprite,
                matchIndex: matchIdx !== -1 ? matchIdx : 9999
            });
        }
    }

    // Sort found Pokemon by their appearance order in the event title
    found.sort((a, b) => a.matchIndex - b.matchIndex);

    // "Deoxys (Normal, Defense, Attack, and Speed Formes)" -> one entry per forme
    const formesMatch = (ev.title || '').match(/\(([^)]*?)\s+Formes?\)/i);
    const formes = formesMatch ? formesMatch[1].split(/,\s*|\s+and\s+/i).map(x => x.replace(/^and\s+/i, '').trim()).filter(Boolean) : [];
    if (found.length === 1 && formes.length > 1 && !found[0].name.includes('(')) {
        const base = found[0];
        const slug = base.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        const raw = rawPokedexData ? rawPokedexData.find(r => String(r.dexNr) === String(base.id)) : null;
        return formes.map(fm => {
            const fKey = fm.toUpperCase().replace(/[^A-Z0-9]+/g, '_');
            const asset = raw && Array.isArray(raw.assetForms) ? raw.assetForms.find(a => a.form === fKey && a.image) : null;
            const mapped = pokeApiIdMapping[`${slug}-${fm.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`];
            const img = mapped ? `${POKE_SPRITE_BASE_URL}/${mapped}.png` : asset ? asset.image : base.img;
            return { ...base, name: `${base.name} (${fm})`, img };
        });
    }

    return found;
}

function renderEventsCalendar(listContainer, now) {
    // Determine target month and year
    const targetDate = new Date(now.getFullYear(), now.getMonth() + calendarMonthOffset, 1);
    const targetYear = targetDate.getFullYear();
    const targetMonth = targetDate.getMonth();
    const monthName = targetDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

    // Calendar events (1 or 2 day events) for this month (excluding events with TBA dates)
    const calendarEvents = liveEvents.filter(ev => {
        if (!ev.start || !ev.end) return false;
        if (isTbaDate(ev.start) || isTbaDate(ev.end)) return false;
        const s = new Date(ev.start);
        const e = new Date(ev.end);
        if (isNaN(s.getTime()) || isNaN(e.getTime())) return false;

        const diffHours = (e.getTime() - s.getTime()) / (1000 * 60 * 60);

        // Maximum 48 hours for calendar events
        if (diffHours <= 0 || diffHours > 48.05) return false;

        // Apply location / regional filter
        if (!isEventMatchingLocation(ev)) return false;

        // Check if event overlaps the target month
        const monthStart = new Date(targetYear, targetMonth, 1);
        const monthEnd = new Date(targetYear, targetMonth + 1, 0, 23, 59, 59, 999);
        return e >= monthStart && s <= monthEnd;
    });

    // Debut Pokémon for this month
    const monthDebuts = [];
    if (Array.isArray(pokemonDatabase)) {
        pokemonDatabase.forEach(p => {
            if (!p.releaseDate) return;
            if (typeof p.releaseDate === 'string' && p.releaseDate.toLowerCase().includes('tba')) return;
            const d = new Date(p.releaseDate);
            if (isNaN(d.getTime())) return;
            if (d.getFullYear() === targetYear && d.getMonth() === targetMonth) {
                monthDebuts.push({
                    day: d.getDate(),
                    pokemon: p
                });
            }
        });
    }

    const calendarWrapper = document.createElement('div');
    calendarWrapper.style.cssText = `
        grid-column: 1 / -1;
        display: flex;
        flex-direction: column;
        gap: 1.25rem;
        background: var(--bg-secondary);
        border: 1px solid var(--border-color);
        border-radius: 14px;
        padding: 1.25rem;
        box-shadow: 0 4px 20px rgba(0,0,0,0.25);
    `;

    // Calendar Header with Navigation Controls
    const navHeader = document.createElement('div');
    navHeader.style.cssText = `
        display: flex;
        justify-content: space-between;
        align-items: center;
        flex-wrap: wrap;
        gap: 1rem;
        padding-bottom: 0.75rem;
        border-bottom: 1px solid var(--border-color);
    `;

    navHeader.innerHTML = `
        <div style="display: flex; align-items: center; gap: 0.75rem;">
            <i class="fa-regular fa-calendar-days" style="color: var(--accent-color); font-size: 1.2rem;"></i>
            <h3 style="margin: 0; font-size: 1.2rem; font-weight: 700; color: var(--text-primary);">${monthName}</h3>
        </div>
        <div style="display: flex; gap: 0.5rem; align-items: center;">
            <button id="cal-prev-month-btn" style="background: var(--bg-tertiary); border: 1px solid var(--border-color); color: var(--text-primary); padding: 6px 12px; border-radius: 6px; cursor: pointer; font-size: 0.85rem; font-weight: 600; display: flex; align-items: center; gap: 6px; transition: background 0.2s ease;">
                <i class="fa-solid fa-chevron-left"></i> Prev
            </button>
            <button id="cal-today-btn" style="background: var(--bg-tertiary); border: 1px solid var(--border-color); color: var(--text-primary); padding: 6px 12px; border-radius: 6px; cursor: pointer; font-size: 0.85rem; font-weight: 600; transition: background 0.2s ease;">
                Current Month
            </button>
            <button id="cal-next-month-btn" style="background: var(--bg-tertiary); border: 1px solid var(--border-color); color: var(--text-primary); padding: 6px 12px; border-radius: 6px; cursor: pointer; font-size: 0.85rem; font-weight: 600; display: flex; align-items: center; gap: 6px; transition: background 0.2s ease;">
                Next <i class="fa-solid fa-chevron-right"></i>
            </button>
        </div>
    `;

    calendarWrapper.appendChild(navHeader);

    // Days Grid Container
    const gridEl = document.createElement('div');
    gridEl.className = 'cal-grid';
    gridEl.style.cssText = `
        display: grid;
        grid-template-columns: repeat(7, minmax(0, 1fr));
        gap: 8px;
    `;

    // Weekday headers (Mon to Sun)
    const weekDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    weekDays.forEach(dayName => {
        const dayHeader = document.createElement('div');
        dayHeader.className = 'cal-weekday';
        dayHeader.style.cssText = `
            text-align: center;
            font-size: 0.75rem;
            font-weight: 700;
            color: var(--text-secondary);
            text-transform: uppercase;
            letter-spacing: 0.5px;
            padding: 4px 0;
        `;
        dayHeader.textContent = dayName;
        gridEl.appendChild(dayHeader);
    });

    // Calendar Days Calculation (Monday as first day of week: 0 = Mon, 6 = Sun)
    const rawFirstDay = new Date(targetYear, targetMonth, 1).getDay(); // 0 is Sunday, 1 is Monday, ...
    const firstDayIndex = (rawFirstDay + 6) % 7; // 0 is Monday, 6 is Sunday
    const daysInMonth = new Date(targetYear, targetMonth + 1, 0).getDate();
    const daysInPrevMonth = new Date(targetYear, targetMonth, 0).getDate();

    // Previous month padding cells
    for (let p = 0; p < firstDayIndex; p++) {
        const padDayNum = daysInPrevMonth - firstDayIndex + p + 1;
        const padCell = document.createElement('div');
        padCell.className = 'cal-pad';
        padCell.style.cssText = `
            min-height: 125px;
            background: rgba(0, 0, 0, 0.1);
            border: 1px dashed rgba(255, 255, 255, 0.05);
            border-radius: 10px;
            padding: 8px;
            opacity: 0.35;
        `;
        padCell.innerHTML = `<span style="font-size: 0.8rem; font-weight: 600; color: var(--text-secondary);">${padDayNum}</span>`;
        gridEl.appendChild(padCell);
    }

    // Current month cells
    for (let day = 1; day <= daysInMonth; day++) {
        const isToday = now.getFullYear() === targetYear && now.getMonth() === targetMonth && now.getDate() === day;
        
        // Find events that are active on this specific day (handles 1-day and 2-day events)
        const dayEvents = calendarEvents.filter(ev => {
            const s = new Date(ev.start);
            const e = new Date(ev.end);
            const currentDayDate = new Date(targetYear, targetMonth, day);
            const startDayDate = new Date(s.getFullYear(), s.getMonth(), s.getDate());
            const endDayDate = new Date(e.getFullYear(), e.getMonth(), e.getDate());
            return currentDayDate >= startDayDate && currentDayDate <= endDayDate;
        });

        // Find debuts on this day
        const dayDebuts = monthDebuts.filter(d => d.day === day).map(d => d.pokemon);

        const dayCell = document.createElement('div');
        dayCell.className = 'cal-day' + (dayEvents.length === 0 && dayDebuts.length === 0 ? ' cal-empty' : '') + (isToday ? ' cal-today' : '');
        dayCell.style.cssText = `
            min-height: 125px;
            background: ${isToday ? 'rgba(245, 166, 35, 0.07)' : 'rgba(255, 255, 255, 0.02)'};
            border: 1px solid ${isToday ? 'var(--accent-color)' : 'var(--border-color)'};
            border-radius: 10px;
            padding: 8px;
            display: flex;
            flex-direction: column;
            gap: 6px;
            overflow: hidden;
            transition: border-color 0.2s ease, background 0.2s ease;
        `;

        const dayNumberEl = document.createElement('div');
        dayNumberEl.className = 'cal-daynum';
        dayNumberEl.style.cssText = `
            display: flex;
            justify-content: space-between;
            align-items: center;
            font-size: 0.82rem;
            font-weight: 700;
            color: ${isToday ? 'var(--accent-color)' : 'var(--text-primary)'};
        `;
        dayNumberEl.innerHTML = `
            <span>${day}<span class="cal-dow">${weekDays[(firstDayIndex + day - 1) % 7]}</span></span>
            ${isToday ? '<span style="font-size: 0.62rem; font-weight: 800; background: var(--accent-color); color: #000; padding: 2px 7px; border-radius: 10px; text-transform: uppercase;">Today</span>' : ''}
        `;
        dayCell.appendChild(dayNumberEl);

        if (dayEvents.length > 0 || dayDebuts.length > 0) {
            const eventsListWrapper = document.createElement('div');
            eventsListWrapper.className = 'cal-events';
            eventsListWrapper.style.cssText = `
                display: flex;
                flex-direction: column;
                gap: 6px;
                flex: 1;
            `;

            // Render Debuts first or alongside events
            dayDebuts.forEach(poke => {
                const debutItem = document.createElement('div');
                debutItem.title = `${poke.name} Debut - Click to open details`;
                debutItem.style.cssText = `
                    display: flex;
                    flex-direction: column;
                    gap: 6px;
                    background: rgba(249, 115, 22, 0.08);
                    border: 1px solid rgba(249, 115, 22, 0.25);
                    border-radius: 8px;
                    padding: 6px 8px;
                    cursor: pointer;
                    overflow: hidden;
                    transition: transform 0.15s ease, background 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
                `;

                debutItem.addEventListener('mouseenter', () => {
                    debutItem.style.transform = 'translateY(-2px) scale(1.01)';
                    debutItem.style.background = 'rgba(249, 115, 22, 0.18)';
                    debutItem.style.borderColor = '#ff8c66';
                    debutItem.style.boxShadow = '0 4px 12px rgba(249, 115, 22, 0.25)';
                });
                debutItem.addEventListener('mouseleave', () => {
                    debutItem.style.transform = 'none';
                    debutItem.style.background = 'rgba(249, 115, 22, 0.08)';
                    debutItem.style.borderColor = 'rgba(249, 115, 22, 0.25)';
                    debutItem.style.boxShadow = 'none';
                });

                debutItem.addEventListener('click', (e) => {
                    e.stopPropagation();
                    openModal(poke.id);
                });

                // Line 1: Centered Debut Badge
                const badgeRow = document.createElement('div');
                badgeRow.style.cssText = `
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    width: 100%;
                `;
                badgeRow.innerHTML = `
                    <span style="display: inline-flex; align-items: center; justify-content: center; gap: 4px; font-size: 0.65rem; font-weight: 800; color: #ff8c66; background: rgba(249, 115, 22, 0.25); border: 1px solid rgba(249, 115, 22, 0.4); padding: 2px 8px; border-radius: 5px; white-space: nowrap;">
                        <i class="fa-solid fa-sparkles" style="font-size: 0.58rem; flex-shrink: 0;"></i>
                        <span>Debut</span>
                    </span>
                `;
                debutItem.appendChild(badgeRow);

                // Line 2: Pokémon Sprite
                const spriteRow = document.createElement('div');
                spriteRow.style.cssText = `
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    gap: 6px;
                    width: 100%;
                    padding: 4px 0;
                `;
                const imgEl = document.createElement('img');
                imgEl.src = thumb(getActivePokemonImageUrl(poke));
                imgEl.alt = poke.name;
                imgEl.title = poke.name;
                imgEl.style.cssText = `
                    width: 38px;
                    height: 38px;
                    object-fit: contain;
                    filter: drop-shadow(0 3px 4px rgba(0,0,0,0.55));
                    transition: transform 0.15s ease;
                `;
                imgEl.onerror = () => { imgEl.style.display = 'none'; };
                spriteRow.appendChild(imgEl);
                debutItem.appendChild(spriteRow);

                // Line 3: Pokémon Name
                const nameRow = document.createElement('div');
                nameRow.style.cssText = `
                    text-align: center;
                    font-size: 0.72rem;
                    font-weight: 700;
                    color: var(--text-primary);
                    white-space: nowrap;
                    overflow: hidden;
                    text-overflow: ellipsis;
                    width: 100%;
                    line-height: 1.2;
                `;
                nameRow.textContent = poke.name;
                debutItem.appendChild(nameRow);

                eventsListWrapper.appendChild(debutItem);
            });

            dayEvents.forEach(ev => {
                const calDayIdx = eventDayIndex(ev, new Date(targetYear, targetMonth, day));
                const pokeList = getEventFeaturedPokemonList(ev).filter(p => !p.day || p.day === calDayIdx);
                const ctx = getEventContext(ev);

                const evItem = document.createElement('div');
                evItem.title = `${ev.title} (${ctx.timeStr}) - Click for details`;
                evItem.style.cssText = `
                    display: flex;
                    flex-direction: column;
                    gap: 6px;
                    background: rgba(255, 255, 255, 0.04);
                    border: 1px solid rgba(255, 255, 255, 0.08);
                    border-radius: 8px;
                    padding: 6px 8px;
                    cursor: pointer;
                    overflow: hidden;
                    transition: transform 0.15s ease, background 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
                `;

                evItem.addEventListener('mouseenter', () => {
                    evItem.style.transform = 'translateY(-2px) scale(1.01)';
                    evItem.style.background = 'rgba(245, 166, 35, 0.12)';
                    evItem.style.borderColor = 'var(--accent-color)';
                    evItem.style.boxShadow = '0 4px 12px rgba(0,0,0,0.3)';
                });
                evItem.addEventListener('mouseleave', () => {
                    evItem.style.transform = 'none';
                    evItem.style.background = 'rgba(255, 255, 255, 0.04)';
                    evItem.style.borderColor = 'rgba(255, 255, 255, 0.08)';
                    evItem.style.boxShadow = 'none';
                });

                evItem.addEventListener('click', (e) => {
                    e.stopPropagation();
                    openEventModal(ev);
                });

                // Line 1: Centered Event Type & Location Badges
                const typeRow = document.createElement('div');
                typeRow.style.cssText = `
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    gap: 4px;
                    width: 100%;
                    flex-wrap: wrap;
                `;
                const calLoc = getEventLocation(ev);
                const calLocBadge = calLoc ? `<span style="display: inline-flex; align-items: center; justify-content: center; gap: 3px; font-size: 0.62rem; font-weight: 800; color: #f43f5e; background: rgba(244, 63, 94, 0.2); border: 1px solid rgba(244, 63, 94, 0.4); padding: 2px 6px; border-radius: 5px; white-space: nowrap;"><i class="fa-solid fa-location-dot" style="font-size: 0.55rem;"></i><span>${calLoc}</span></span>` : '';

                typeRow.innerHTML = `
                    <span style="display: inline-flex; align-items: center; justify-content: center; gap: 4px; font-size: 0.65rem; font-weight: 700; color: ${ctx.badgeColor}; background: ${ctx.badgeBg}; padding: 2px 8px; border-radius: 5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%;">
                        <i class="fa-solid ${ctx.icon}" style="font-size: 0.58rem; flex-shrink: 0;"></i>
                        <span style="overflow: hidden; text-overflow: ellipsis;">${ctx.typeLabel}</span>
                    </span>
                    ${calLocBadge}
                    ${(ev.rumorTag || pokeList.some(p => p.rumorTag)) ? rumorBadgeHtml(ev.rumorTag || pokeList.find(p => p.rumorTag).rumorTag, true) : ''}
                `;
                if (ev.rumorTag) evItem.style.border = `1px dashed ${rumorTagStyle(ev.rumorTag).color}88`;
                evItem.appendChild(typeRow);

                // Line 2: Centered Schedule / Time Range
                const timeRow = document.createElement('div');
                timeRow.style.cssText = `
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    gap: 4px;
                    width: 100%;
                    font-size: 0.64rem;
                    color: var(--text-secondary);
                    font-weight: 600;
                    letter-spacing: 0.2px;
                `;
                timeRow.innerHTML = `
                    <i class="fa-regular fa-clock" style="font-size: 0.58rem; opacity: 0.7;"></i>
                    <span>${ctx.timeStr}</span>
                `;
                evItem.appendChild(timeRow);

                // Line 3: Centered Pokémon sprites (larger, clear display)
                const spriteRow = document.createElement('div');
                spriteRow.style.cssText = `
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    flex-wrap: wrap;
                    gap: ${pokeList.length > 4 ? 2 : pokeList.length > 2 ? 3 : 6}px;
                    width: 100%;
                    padding: 4px 0;
                `;

                // Many featured Pokémon: smaller sprites that wrap so they all fit in the day cell
                const calSpriteSize = pokeList.length > 6 ? 20 : pokeList.length > 4 ? 24 : pokeList.length > 2 ? 30 : 38;
                if (pokeList.length > 0) {
                    pokeList.forEach(poke => {
                        const imgEl = document.createElement('img');
                        imgEl.src = thumb(getActivePokemonImageUrl(poke));
                        imgEl.alt = poke.name;
                        imgEl.title = poke.rumorTag ? `${poke.name} (${rumorTagStyle(poke.rumorTag).label} - not confirmed)` : poke.name;
                        imgEl.style.cssText = `
                            width: ${calSpriteSize}px;
                            height: ${calSpriteSize}px;
                            object-fit: contain;
                            filter: drop-shadow(0 3px 4px rgba(0,0,0,0.55));
                            transition: transform 0.15s ease;
                            ${poke.rumorTag ? `opacity: 0.75; outline: 1px dashed ${rumorTagStyle(poke.rumorTag).color}; outline-offset: 1px; border-radius: 6px;` : ''}
                        `;
                        imgEl.onerror = () => { imgEl.style.display = 'none'; };
                        spriteRow.appendChild(imgEl);
                    });
                } else {
                    const fallbackIcon = document.createElement('div');
                    fallbackIcon.style.cssText = `
                        width: 32px;
                        height: 32px;
                        display: flex;
                        align-items: center;
                        justify-content: center;
                        background: rgba(255, 255, 255, 0.05);
                        border-radius: 50%;
                        color: var(--accent-color);
                        font-size: 0.9rem;
                    `;
                    fallbackIcon.innerHTML = `<i class="fa-solid ${ctx.icon}"></i>`;
                    spriteRow.appendChild(fallbackIcon);
                }
                evItem.appendChild(spriteRow);

                // Line 4: Centered Pokémon names (or fallback event title)
                const nameRow = document.createElement('div');
                nameRow.style.cssText = `
                    text-align: center;
                    font-size: 0.72rem;
                    font-weight: 700;
                    color: var(--text-primary);
                    white-space: nowrap;
                    overflow: hidden;
                    text-overflow: ellipsis;
                    width: 100%;
                    line-height: 1.2;
                `;
                nameRow.textContent = pokeList.length > 0 ? pokeList.map(p => p.name).join(', ') : ev.title;
                evItem.appendChild(nameRow);

                eventsListWrapper.appendChild(evItem);
            });

            dayCell.appendChild(eventsListWrapper);
        }

        gridEl.appendChild(dayCell);
    }

    // Trailing padding cells to complete final week
    const totalRenderedCells = firstDayIndex + daysInMonth;
    const remainingCells = (7 - (totalRenderedCells % 7)) % 7;
    for (let r = 1; r <= remainingCells; r++) {
        const nextPadCell = document.createElement('div');
        nextPadCell.className = 'cal-pad';
        nextPadCell.style.cssText = `
            min-height: 125px;
            background: rgba(0, 0, 0, 0.1);
            border: 1px dashed rgba(255, 255, 255, 0.05);
            border-radius: 10px;
            padding: 8px;
            opacity: 0.35;
        `;
        nextPadCell.innerHTML = `<span style="font-size: 0.8rem; font-weight: 600; color: var(--text-secondary);">${r}</span>`;
        gridEl.appendChild(nextPadCell);
    }

    calendarWrapper.appendChild(gridEl);
    listContainer.appendChild(calendarWrapper);

    // Event listeners for month navigation
    const prevBtn = document.getElementById('cal-prev-month-btn');
    if (prevBtn) {
        prevBtn.addEventListener('click', () => {
            calendarMonthOffset--;
            renderEventsList();
        });
    }

    const nextBtn = document.getElementById('cal-next-month-btn');
    if (nextBtn) {
        nextBtn.addEventListener('click', () => {
            calendarMonthOffset++;
            renderEventsList();
        });
    }

    const todayBtn = document.getElementById('cal-today-btn');
    if (todayBtn) {
        todayBtn.addEventListener('click', () => {
            calendarMonthOffset = 0;
            renderEventsList();
        });
    }
}

function renderEventsList() {
    const listContainer = document.getElementById('events-list-container');
    if (!listContainer) return;
    listContainer.innerHTML = '';

    const now = new Date();

    if (currentEventTab === 'calendar') {
        renderEventsCalendar(listContainer, now);
        return;
    }

    // Filter active or upcoming events
    const filtered = liveEvents.filter(ev => {
        const start = isTbaDate(ev.start) ? null : new Date(ev.start);
        const end = isTbaDate(ev.end) ? null : new Date(ev.end);
        
        // If both start and end are TBA, do not show the event anywhere
        if (!start && !end) return false;

        // Check if event duration is <= 48 hours - these belong in "Calendar"
        let isCalendarEvent = false;
        if (start && end) {
            const diffHours = (end.getTime() - start.getTime()) / (1000 * 60 * 60);
            isCalendarEvent = diffHours > 0 && diffHours <= 48.05;
        }

        // Apply location / regional filter
        if (!isEventMatchingLocation(ev)) return false;

        if (currentEventTab === 'active') {
            // Exclude 1-2 day events (they belong in "Calendar")
            if (isCalendarEvent) return false;
            if (!start) return false;
            if (!end) return now >= start; // Ongoing event with end TBA
            return now >= start && now <= end;
        } else {
            // Upcoming tab
            if (isCalendarEvent) return false;
            if (!start) return true; // If start date is TBA, treat as upcoming (since end is not TBA)
            return now < start;
        }
    });

    if (filtered.length === 0) {
        listContainer.innerHTML = `<p style="grid-column: 1 / -1; color: var(--text-secondary); text-align: center; padding: 2rem 0; font-size: 0.95rem;">No ${currentEventTab} events found.</p>`;
        return;
    }

    filtered.forEach(ev => {
        listContainer.appendChild(createEventCardElement(ev, now));
    });
}



// Render Detailed Stats & Analytics Pane
function renderStatsPane() {
    const statsTotalCaughtEl = document.getElementById('stat-total-caught');
    const statsTotalPctEl = document.getElementById('stat-total-pct');
    const statsReadyEvolveEl = document.getElementById('stat-ready-evolve');
    const statsNeedsCandyEl = document.getElementById('stat-needs-candy');
    const statsTransferredEl = document.getElementById('stat-transferred');
    const statsCategoriesList = document.getElementById('stats-categories-list');
    const statsRegionsGrid = document.getElementById('stats-regions-grid');

    // 0. Profile Subnav & Tab Switching
    const profileSubnav = document.getElementById('profile-subnav');
    if (profileSubnav && !profileSubnav.dataset.bound) {
        profileSubnav.dataset.bound = 'true';
        profileSubnav.addEventListener('click', (e) => {
            const btn = e.target.closest('.event-tab-btn');
            if (!btn) return;

            profileSubnav.querySelectorAll('.event-tab-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');

            const targetSubtabId = btn.dataset.subtab;
            const overviewSub = document.getElementById('stats-overview-subpane');
            const friendsSub = document.getElementById('friends-subpane');

            if (targetSubtabId === 'friends-subpane') {
                if (overviewSub) overviewSub.classList.add('hidden');
                if (friendsSub) friendsSub.classList.remove('hidden');
                renderFriendsPane();
            } else {
                if (friendsSub) friendsSub.classList.add('hidden');
                if (overviewSub) overviewSub.classList.remove('hidden');
                renderStatsPane();
            }
        });
    }

    // 1. Trainer Profile & Name Editing Toggle
    const trainerNameDisplayText = document.getElementById('trainer-name-display-text');
    const trainerNameDisplayWrapper = document.getElementById('trainer-name-display-wrapper');
    const trainerNameEditWrapper = document.getElementById('trainer-name-edit-wrapper');
    const toggleEditNameBtn = document.getElementById('toggle-edit-name-btn');
    const cancelTrainerNameBtn = document.getElementById('cancel-trainer-name-btn');
    const editTrainerNameInput = document.getElementById('edit-trainer-name-input');
    const saveTrainerNameBtn = document.getElementById('save-trainer-name-btn');
    const friendCodeInput = document.getElementById('friend-code-input');
    const saveFriendCodeBtn = document.getElementById('save-friend-code-btn');
    const friendCodeMsg = document.getElementById('friend-code-msg');
    const qrImg = document.getElementById('trainer-qr-img');
    const qrPlaceholder = document.getElementById('qr-placeholder');
    const trainerProfileCard = document.getElementById('trainer-profile-card');

    const defaultName = currentTrainerUsername || (currentUser ? currentUser.email.split('@')[0] : 'Guest Trainer');
    const savedCustomName = localStorage.getItem('trainer_custom_username') || defaultName;

    if (trainerNameDisplayText) {
        trainerNameDisplayText.textContent = savedCustomName;
    }

    if (editTrainerNameInput && !editTrainerNameInput.value) {
        editTrainerNameInput.value = savedCustomName;
    }

    if (toggleEditNameBtn && !toggleEditNameBtn.dataset.bound) {
        toggleEditNameBtn.dataset.bound = 'true';
        toggleEditNameBtn.addEventListener('click', () => {
            if (trainerNameDisplayWrapper) trainerNameDisplayWrapper.classList.add('hidden');
            if (trainerNameEditWrapper) trainerNameEditWrapper.classList.remove('hidden');
            if (editTrainerNameInput) {
                editTrainerNameInput.value = localStorage.getItem('trainer_custom_username') || defaultName;
                editTrainerNameInput.focus();
            }
        });
    }

    if (cancelTrainerNameBtn && !cancelTrainerNameBtn.dataset.bound) {
        cancelTrainerNameBtn.dataset.bound = 'true';
        cancelTrainerNameBtn.addEventListener('click', () => {
            if (trainerNameEditWrapper) trainerNameEditWrapper.classList.add('hidden');
            if (trainerNameDisplayWrapper) trainerNameDisplayWrapper.classList.remove('hidden');
        });
    }

    if (saveTrainerNameBtn && !saveTrainerNameBtn.dataset.bound) {
        saveTrainerNameBtn.dataset.bound = 'true';
        saveTrainerNameBtn.addEventListener('click', () => {
            const newName = editTrainerNameInput.value.trim();
            if (!newName) return;
            localStorage.setItem('trainer_custom_username', newName);
            currentTrainerUsername = newName;

            if (trainerNameDisplayText) {
                trainerNameDisplayText.textContent = newName;
            }

            if (trainerNameEditWrapper) trainerNameEditWrapper.classList.add('hidden');
            if (trainerNameDisplayWrapper) trainerNameDisplayWrapper.classList.remove('hidden');

            if (currentUser) {
                const userRef = doc(db, 'users', currentUser.uid);
                setDoc(userRef, { username: newName }, { merge: true }).catch(err => console.error('Failed to save username to Firestore:', err));
            }

            if (friendCodeMsg) {
                friendCodeMsg.style.color = '#34d399';
                friendCodeMsg.textContent = 'Trainer Name updated successfully!';
                friendCodeMsg.style.display = 'block';
                setTimeout(() => { friendCodeMsg.style.display = 'none'; }, 2500);
            }
        });
    }

    const formatFriendCode = (val) => {
        const digits = (val || '').replace(/\D/g, '').slice(0, 12);
        let formatted = '';
        for (let i = 0; i < digits.length; i++) {
            if (i > 0 && i % 4 === 0) formatted += ' ';
            formatted += digits[i];
        }
        return formatted;
    };

    const friendCodeDisplayWrapper = document.getElementById('friend-code-display-wrapper');
    const friendCodeEditText = document.getElementById('friend-code-display-text');
    const friendCodeEditWrapper = document.getElementById('friend-code-edit-wrapper');
    const toggleEditCodeBtn = document.getElementById('toggle-edit-code-btn');
    const cancelFriendCodeBtn = document.getElementById('cancel-friend-code-btn');
    const copyMyCodeBtn = document.getElementById('copy-my-code-btn');

    const savedFriendCode = localStorage.getItem('trainer_friend_code') || '';
    const formattedSavedCode = formatFriendCode(savedFriendCode);

    if (friendCodeEditText) {
        friendCodeEditText.textContent = formattedSavedCode || 'Not Set (Click Edit)';
    }

    if (friendCodeInput && !friendCodeInput.value) {
        friendCodeInput.value = formattedSavedCode;
    }

    if (toggleEditCodeBtn && !toggleEditCodeBtn.dataset.bound) {
        toggleEditCodeBtn.dataset.bound = 'true';
        toggleEditCodeBtn.addEventListener('click', () => {
            if (friendCodeDisplayWrapper) friendCodeDisplayWrapper.classList.add('hidden');
            if (friendCodeEditWrapper) friendCodeEditWrapper.classList.remove('hidden');
            if (friendCodeInput) {
                friendCodeInput.value = formatFriendCode(localStorage.getItem('trainer_friend_code') || '');
                friendCodeInput.focus();
            }
        });
    }

    if (cancelFriendCodeBtn && !cancelFriendCodeBtn.dataset.bound) {
        cancelFriendCodeBtn.dataset.bound = 'true';
        cancelFriendCodeBtn.addEventListener('click', () => {
            if (friendCodeEditWrapper) friendCodeEditWrapper.classList.add('hidden');
            if (friendCodeDisplayWrapper) friendCodeDisplayWrapper.classList.remove('hidden');
        });
    }

    if (copyMyCodeBtn && !copyMyCodeBtn.dataset.bound) {
        copyMyCodeBtn.dataset.bound = 'true';
        copyMyCodeBtn.addEventListener('click', () => {
            const codeToCopy = (localStorage.getItem('trainer_friend_code') || '').replace(/\D/g, '');
            if (!codeToCopy) {
                alert('No Friend Code set yet!');
                return;
            }
            navigator.clipboard.writeText(codeToCopy).then(() => {
                const origHtml = copyMyCodeBtn.innerHTML;
                copyMyCodeBtn.innerHTML = '<i class="fa-solid fa-check" style="color: #34d399;"></i>';
                setTimeout(() => { copyMyCodeBtn.innerHTML = origHtml; }, 2000);
            }).catch(e => console.error('Copy failed:', e));
        });
    }

    if (friendCodeInput && !friendCodeInput.dataset.boundFormat) {
        friendCodeInput.dataset.boundFormat = 'true';
        friendCodeInput.addEventListener('input', (e) => {
            const cursorPosition = e.target.selectionStart;
            const prevLen = e.target.value.length;
            const formatted = formatFriendCode(e.target.value);
            e.target.value = formatted;
            
            // Adjust cursor position if space was added
            if (formatted.length > prevLen && (cursorPosition === 5 || cursorPosition === 10)) {
                e.target.setSelectionRange(cursorPosition + 1, cursorPosition + 1);
            }
        });
    }

    const updateQrDisplay = (code) => {
        const cleanCode = (code || '').replace(/\D/g, '');
        if (cleanCode && cleanCode.length === 12 && qrImg && qrPlaceholder) {
            const pogoDeepLink = `https://pokemon-go.onelink.me/nBRb?af_dp=pokemongo://&deep_link_value=dl_action%3DAddFriend%2CDlId%3D${cleanCode}`;
            qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(pogoDeepLink)}`;
            qrImg.style.display = 'block';
            qrPlaceholder.style.display = 'none';
        } else if (qrImg && qrPlaceholder) {
            qrImg.style.display = 'none';
            qrPlaceholder.style.display = 'block';
        }
    };

    updateQrDisplay(friendCodeInput ? friendCodeInput.value : savedFriendCode);

    if (saveFriendCodeBtn && !saveFriendCodeBtn.dataset.bound) {
        saveFriendCodeBtn.dataset.bound = 'true';
        saveFriendCodeBtn.addEventListener('click', () => {
            const rawVal = friendCodeInput.value.trim();
            const clean = rawVal.replace(/\D/g, '');
            if (clean.length !== 12) {
                if (friendCodeMsg) {
                    friendCodeMsg.style.color = '#ef4444';
                    friendCodeMsg.textContent = 'Friend code must contain exactly 12 digits (e.g. 1234 5678 9012).';
                    friendCodeMsg.style.display = 'block';
                }
                return;
            }
            const formattedCode = formatFriendCode(clean);
            friendCodeInput.value = formattedCode;
            localStorage.setItem('trainer_friend_code', formattedCode);
            if (friendCodeEditText) friendCodeEditText.textContent = formattedCode;
            updateQrDisplay(formattedCode);
            
            if (friendCodeEditWrapper) friendCodeEditWrapper.classList.add('hidden');
            if (friendCodeDisplayWrapper) friendCodeDisplayWrapper.classList.remove('hidden');

            // Save to Firestore user doc if logged in
            if (currentUser) {
                const userRef = doc(db, 'users', currentUser.uid);
                setDoc(userRef, { friendCode: formattedCode }, { merge: true }).catch(err => console.error('Failed to save friend code to Firestore:', err));
            }

            if (friendCodeMsg) {
                friendCodeMsg.style.color = '#34d399';
                friendCodeMsg.textContent = 'Friend Code & QR Code updated successfully!';
                friendCodeMsg.style.display = 'block';
                setTimeout(() => { friendCodeMsg.style.display = 'none'; }, 3000);
            }
        });
    }

    // Team Selection & Dynamic Profile Card Coloring
    const teamBtns = document.querySelectorAll('#team-selector-btns .team-btn');
    const savedTeam = localStorage.getItem('trainer_pogo_team') || 'none';	// no team until one is picked
    
    const teamThemeStyles = {
        instinct: {
            bg: 'linear-gradient(135deg, rgba(245, 166, 35, 0.15) 0%, var(--bg-secondary) 100%)',
            border: 'rgba(245, 166, 35, 0.4)'
        },
        mystic: {
            bg: 'linear-gradient(135deg, rgba(59, 130, 246, 0.15) 0%, var(--bg-secondary) 100%)',
            border: 'rgba(59, 130, 246, 0.4)'
        },
        valor: {
            bg: 'linear-gradient(135deg, rgba(239, 68, 68, 0.15) 0%, var(--bg-secondary) 100%)',
            border: 'rgba(239, 68, 68, 0.4)'
        }
    };

    const updateTeamActiveUI = (t) => {
        teamBtns.forEach(btn => {
            if (btn.dataset.team === t) {
                btn.style.outline = '2px solid currentColor';
                btn.style.transform = 'scale(1.05)';
            } else {
                btn.style.outline = 'none';
                btn.style.transform = 'scale(1)';
            }
        });

        if (trainerProfileCard && teamThemeStyles[t]) {
            trainerProfileCard.style.background = teamThemeStyles[t].bg;
            trainerProfileCard.style.borderColor = teamThemeStyles[t].border;
        }
    };
    updateTeamActiveUI(savedTeam);

    teamBtns.forEach(btn => {
        if (!btn.dataset.bound) {
            btn.dataset.bound = 'true';
            btn.addEventListener('click', () => {
                const team = btn.dataset.team;
                localStorage.setItem('trainer_pogo_team', team);
                updateTeamActiveUI(team);
                if (currentUser) {
                    const userRef = doc(db, 'users', currentUser.uid);
                    setDoc(userRef, { team: team }, { merge: true }).catch(err => console.error('Failed to save team to Firestore:', err));
                }
            });
        }
    });

    // 1. Overall Summary Calculations
    const totalAll = pokemonDatabase.length;
    const caughtAll = pokemonDatabase.filter(p => caughtPokemon.has(p.id) || caughtPokemon.has(Number(p.id))).length;
    const pctAll = totalAll > 0 ? Math.round((caughtAll / totalAll) * 100) : 0;

    let readyCount = 0;
    let candyCount = 0;
    let transfCount = 0;
    let fullyMissingCount = 0;
    let releasingSoonCount = 0;
    const statsNowMs = Date.now();
    let unreleasedCount = 0;

    pokemonDatabase.forEach(p => {
        if (p.unreleased) unreleasedCount++;
        // Only Pokémon still to come: a release date ahead, or flagged by syncUpcomingReleaseDates
        if (isReleasingSoon(p, statsNowMs)) releasingSoonCount++;

        const isCaught = caughtPokemon.has(p.id) || caughtPokemon.has(Number(p.id));
        const isTransf = isPokemonTransferred(p);

        if (isCaught) {
            if (isTransf) {
                transfCount++;
            }
        } else if (p.unreleased) {
            // Unreleased Pokémon (not caught)
        } else if (isReadyToEvolve(p)) {
            readyCount++;
        } else if (needsCandies(p)) {
            candyCount++;
        } else {
            fullyMissingCount++;
        }
    });

    const statFullyMissingEl = document.getElementById('stat-fully-missing');
    const statReleasingSoonEl = document.getElementById('stat-releasing-soon');
    const statUnreleasedTotalEl = document.getElementById('stat-unreleased-total');

    if (statsTotalCaughtEl) statsTotalCaughtEl.textContent = `${caughtAll} / ${totalAll}`;
    if (statsTotalPctEl) statsTotalPctEl.textContent = `${pctAll}% Complete`;
    if (statsReadyEvolveEl) statsReadyEvolveEl.textContent = readyCount;
    if (statsNeedsCandyEl) statsNeedsCandyEl.textContent = candyCount;
    if (statsTransferredEl) statsTransferredEl.textContent = transfCount;
    if (statFullyMissingEl) statFullyMissingEl.textContent = fullyMissingCount;
    if (statReleasingSoonEl) statReleasingSoonEl.textContent = releasingSoonCount;
    if (statUnreleasedTotalEl) statUnreleasedTotalEl.textContent = unreleasedCount;

    // 2. Categories Breakdown List
    const categoriesMeta = [
        { key: 'normal', name: 'Standard PokéDex', iconHtml: '<i class="fa-solid fa-gamepad"></i>', color: '#f5a623' },
        { key: 'shiny', name: 'Shiny PokéDex', iconHtml: shinyCategoryIconSvg, color: '#fbbf24' },
        { key: 'lucky', name: 'Lucky PokéDex', iconHtml: '<i class="fa-solid fa-clover"></i>', color: '#34d399' },
        { key: 'xxl', name: 'XXL PokéDex', iconHtml: '<i class="fa-solid fa-maximize"></i>', color: '#38bdf8' },
        { key: 'xxs', name: 'XXS PokéDex', iconHtml: '<i class="fa-solid fa-minimize"></i>', color: '#818cf8' },
        { key: 'gmax', name: 'Gigantamax PokéDex', iconHtml: '<i class="fa-solid fa-cloud-bolt"></i>', color: '#ef4444' },
        { key: 'mega', name: 'Mega / Primal PokéDex', iconHtml: '<i class="fa-solid fa-dna"></i>', color: '#ec4899' },
        { key: 'shadow', name: 'Shadow PokéDex', iconHtml: '<i class="fa-solid fa-fire-flame-curved"></i>', color: '#a855f7' },
        { key: 'purified', name: 'Purified PokéDex', iconHtml: '<i class="fa-solid fa-certificate"></i>', color: '#2dd4bf' },
        { key: 'hundo', name: '100% (Hundo) PokéDex', iconHtml: '<i class="fa-solid fa-star"></i>', color: '#f43f5e' }
    ];

    statsCategoriesList.innerHTML = '';
    categoriesMeta.forEach(cat => {
        let set = (cat.key === 'normal') ? caughtPokemon : (caughtCategoryPokemon[cat.key] || new Set());
        
        let targetTotal = totalAll;
        if (cat.key === 'gmax') targetTotal = pokemonDatabase.filter(p => p.gmax).length || 0;
        if (cat.key === 'mega') targetTotal = pokemonDatabase.filter(p => p.mega).length || 0;
        if (cat.key === 'shadow' || cat.key === 'purified') targetTotal = getBaseListForDexType(cat.key).length || 0;

        const count = targetTotal > 0 ? Array.from(set).filter(id => {
            const p = pokemonDatabase.find(poke => poke.id === id || Number(poke.id) === Number(id));
            return p !== undefined;
        }).length : 0;

        const pct = targetTotal > 0 ? Math.round((count / targetTotal) * 100) : 0;

        const row = document.createElement('div');
        row.style.display = 'flex';
        row.style.alignItems = 'center';
        row.style.justifyContent = 'space-between';
        row.style.padding = '0.9rem 1.25rem';
        row.style.borderBottom = '1px solid var(--border-color)';
        row.style.gap = '1rem';

        row.innerHTML = `
            <div style="display: flex; align-items: center; gap: 0.85rem; flex: 1; min-width: 180px;">
                <div style="width: 36px; height: 36px; background: rgba(255,255,255,0.05); border-radius: 8px; display: flex; align-items: center; justify-content: center; color: ${cat.color}; font-size: 1.1rem; flex-shrink: 0;">
                    ${cat.iconHtml}
                </div>
                <div>
                    <div style="font-weight: 700; color: var(--text-primary); font-size: 0.9rem;">${cat.name}</div>
                    <div style="font-size: 0.75rem; color: #94a3b8;">${count} of ${targetTotal} registered</div>
                </div>
            </div>

            <div style="flex: 2; max-width: 300px; display: flex; align-items: center; gap: 0.75rem;">
                <div style="flex: 1; height: 8px; background: rgba(255,255,255,0.08); border-radius: 4px; overflow: hidden;">
                    <div style="height: 100%; width: ${pct}%; background: ${cat.color}; border-radius: 4px; transition: width 0.3s;"></div>
                </div>
                <div style="font-weight: 800; color: #fff; font-size: 0.85rem; min-width: 40px; text-align: right;">${pct}%</div>
            </div>
        `;
        statsCategoriesList.appendChild(row);
    });

    // 3. Regional Completion Breakdown Cards
    statsRegionsGrid.innerHTML = '';
    const regions = [
        { gen: 1, name: 'Kanto', color: '#ef4444' },
        { gen: 2, name: 'Johto', color: '#f5a623' },
        { gen: 3, name: 'Hoenn', color: '#10b981' },
        { gen: 4, name: 'Sinnoh', color: '#3b82f6' },
        { gen: 5, name: 'Unova', color: '#8b5cf6' },
        { gen: 6, name: 'Kalos', color: '#ec4899' },
        { gen: 7, name: 'Alola', color: '#06b6d4' },
        { gen: 8, name: 'Galar', color: '#f97316' },
        { gen: 8.5, name: 'Hisui', color: '#14b8a6' },
        { gen: 9, name: 'Paldea', color: '#a855f7' }
    ];

    regions.forEach(reg => {
        const regPokes = pokemonDatabase.filter(p => p.gen === reg.gen);
        const regTotal = regPokes.length;
        if (regTotal === 0) return;

        const regCaught = regPokes.filter(p => caughtPokemon.has(p.id) || caughtPokemon.has(Number(p.id))).length;
        const regPct = Math.round((regCaught / regTotal) * 100);

        const card = document.createElement('div');
        card.style.background = 'var(--bg-secondary)';
        card.style.border = '1px solid var(--border-color)';
        card.style.borderRadius = '12px';
        card.style.padding = '1.1rem 1.25rem';
        card.style.display = 'flex';
        card.style.flexDirection = 'column';
        card.style.gap = '0.75rem';

        card.innerHTML = `
            <div style="display: flex; align-items: center; justify-content: space-between;">
                <div style="display: flex; align-items: center; gap: 0.5rem;">
                    <div style="width: 10px; height: 10px; border-radius: 50%; background: ${reg.color};"></div>
                    <span style="font-weight: 800; color: #fff; font-size: 0.95rem;">${reg.name} (Gen ${reg.gen})</span>
                </div>
                <span style="font-weight: 800; color: ${reg.color}; font-size: 0.9rem;">${regCaught} / ${regTotal}</span>
            </div>

            <div style="width: 100%; height: 8px; background: rgba(255,255,255,0.08); border-radius: 4px; overflow: hidden;">
                <div style="height: 100%; width: ${regPct}%; background: ${reg.color}; border-radius: 4px; transition: width 0.3s;"></div>
            </div>

            <div style="display: flex; justify-content: space-between; font-size: 0.75rem; color: #94a3b8;">
                <span>Completion: <strong style="color: #fff;">${regPct}%</strong></span>
                <span>Remaining: <strong style="color: #f87171;">${regTotal - regCaught}</strong></span>
            </div>
        `;
        statsRegionsGrid.appendChild(card);
    });
}

function renderToDoPane() {
    if (isPaneHidden('todo-pane')) return;
    const missingList = document.getElementById('todo-missing-list');
    const candiesList = document.getElementById('todo-candies-list');
    if (!missingList || !candiesList) return;
    
    missingList.innerHTML = '';
    candiesList.innerHTML = '';

    const missingItems = [];
    const candyItems = [];

    // For categories that apply to full pokedex (normal, shiny, lucky, hundo, xxl, xxs, shadow, purified), use their activeSet.
    // For specialized/incomplete dex categories (mega, gmax), fall back to normal dex for To-Do priorities.
    const isSpecializedDex = ['mega', 'gmax'].includes(currentDexType);
    const effectiveDexType = isSpecializedDex ? 'normal' : currentDexType;
    const activeSet = (effectiveDexType === 'normal') ? caughtPokemon : (caughtCategoryPokemon[effectiveDexType] || caughtPokemon);
    const isShinyView = (effectiveDexType === 'shiny');
    const selectedGen = (currentGenFilter !== 'all') ? parseFloat(currentGenFilter) : null;

    // Helper to test if a Pokemon matches current grid filters (region)
    function matchesGridFilter(poke) {
        if (!poke) return false;
        if (selectedGen !== null && poke.gen !== selectedGen) return false;
        return true;
    }

    // Helper to test if caught in active grid dex category
    function isMissingInActiveCategory(poke) {
        if (!poke) return false;
        const isCaught = activeSet.has(poke.id) || activeSet.has(Number(poke.id)) || activeSet.has(String(poke.id));
        const isTransf = (effectiveDexType === 'normal') && isPokemonTransferred(poke);
        return !isCaught || isTransf;
    }

    // Helper to add item to lists
    function addPriority(poke, type, source, detail, sectionTarget, scrollTarget, formName = null) {
        if (!matchesGridFilter(poke)) return;
        const item = {
            poke,
            type, // 'Missing', 'Transferred', or 'Candy'
            source, // 'Raid', 'Egg', 'Quest', 'Rocket', 'Party', 'Max Battle', 'Wild'
            detail,
            sectionTarget,
            scrollTarget,
            formName
        };
        if (type === 'Missing' || type === 'Transferred') {
            if (!missingItems.some(i => i.poke.id === poke.id && i.source === source && i.detail === detail && i.formName === formName)) {
                missingItems.push(item);
            }
        } else {
            if (!candyItems.some(i => i.poke.id === poke.id && i.source === source && i.detail === detail && i.formName === formName)) {
                candyItems.push(item);
            }
        }
    }

    // 1. Check Raids
    if (typeof liveRaids !== 'undefined' && Array.isArray(liveRaids)) {
        liveRaids.forEach(raid => {
            const raidName = safeLower(raid.name);
            const raidIdName = safeLower(raid.idName);
            const matched = pokemonDatabase.find(p => p.idName && raidIdName && safeLower(p.idName) === raidIdName) || 
                            pokemonDatabase.find(p => p.name && raidName && safeLower(p.name) === raidName);
            if (matched) {
                const tierLabel = getRaidTierLabel(raid.tier);
                
                const isTransf = (currentDexType === 'normal') && isPokemonTransferred(matched);
                const isMissSpecies = isMissingInActiveCategory(matched) && !isTransf;
                const isMissForm = isMegaOrGmaxFormMissing(raid.name, matched);
                const isMiss = isMissSpecies;
                const isCandy = familyNeedsCandies(matched, { caught: activeSet }) || needsCandies(matched, { caught: activeSet });
                const key = `raid-${raidName.replace(/\s+/g, '-')}-${safeLower(raid.tier).replace(/[^a-z0-9]/g, '')}`;

                if (isTransf) {
                    addPriority(matched, 'Transferred', 'Raid', `Raid Boss (${tierLabel})`, 'rotations-raids-section', key, raid.name);
                } else if (isMiss) {
                    addPriority(matched, 'Missing', 'Raid', `Raid Boss (${tierLabel})`, 'rotations-raids-section', key, raid.name);
                } else if (isMissForm) {
                    addPriority(matched, 'Missing Form', 'Raid', `Raid Boss (${tierLabel})`, 'rotations-raids-section', key, raid.name);
                } else if (isCandy) {
                    addPriority(matched, 'Candy', 'Raid', `Raid Boss (${tierLabel})`, 'rotations-raids-section', key, raid.name);
                }
            }
        });
    }

    const getEggFriendlyName = (eggT) => {
        if (eggT === '1km') return '1km Eggs';
        if (eggT === '2km') return '2km Eggs';
        if (eggT === '5km') return '5km Eggs';
        if (eggT === '7km') return '7km Eggs';
        if (eggT === 'route') return 'Route Gift (7km)';
        if (eggT === '10km') return '10km Eggs';
        if (eggT === 'adventure10km') return 'Adventure Sync (10km)';
        if (eggT === '12km') return 'Strange Eggs (12km)';
        if (eggT === 'adventure5km') return 'Adventure Sync (5km)';
        return eggT || 'Egg';
    };

    // 2. Check Eggs
    if (typeof liveEggs !== 'undefined' && Array.isArray(liveEggs)) {
        liveEggs.forEach(egg => {
            const matched = pokemonDatabase.find(p => p.id == egg.dex);
            if (matched) {
                const eggDist = getEggFriendlyName(egg.eggT);
                const isTransf = (currentDexType === 'normal') && isPokemonTransferred(matched);
                const isMiss = isMissingInActiveCategory(matched) && !isTransf;
                const isCandy = familyNeedsCandies(matched, { caught: activeSet }) || needsCandies(matched, { caught: activeSet });
                const key = `egg-${safeLower(egg.name).replace(/\s+/g, '-')}-${safeLower(egg.eggT).replace(/[^a-z0-9]/g, '')}`;

                if (isTransf) {
                    addPriority(matched, 'Transferred', 'Egg', `Hatching from ${eggDist}`, 'rotations-eggs-section', key, egg.name);
                } else if (isMiss) {
                    addPriority(matched, 'Missing', 'Egg', `Hatching from ${eggDist}`, 'rotations-eggs-section', key, egg.name);
                } else if (isCandy) {
                    addPriority(matched, 'Candy', 'Egg', `Hatching from ${eggDist}`, 'rotations-eggs-section', key, egg.name);
                }
            }
        });
    }

    // 3. Check Quests
    if (typeof liveResearch !== 'undefined' && Array.isArray(liveResearch)) {
        liveResearch.forEach(task => {
            if (task.rewards) {
                task.rewards.forEach(reward => {
                    if (reward.type === 'encounter' && reward.name) {
                        const rName = safeLower(reward.name);
                        const matched = pokemonDatabase.find(p => safeLower(p.name) === rName) || pokemonDatabase.find(p => p.id == reward.dex);
                        if (matched) {
                            const isTransf = (currentDexType === 'normal') && isPokemonTransferred(matched);
                            const isMiss = isMissingInActiveCategory(matched) && !isTransf;
                            const isCandy = familyNeedsCandies(matched, { caught: activeSet }) || needsCandies(matched, { caught: activeSet });
                            const key = `quest-${safeLower(matched.name).replace(/\s+/g, '-')}-${safeLower(task.text).replace(/[^a-z0-9]/g, '')}`;

                            if (isTransf) {
                                addPriority(matched, 'Transferred', 'Quest', `Quest: "${task.text}"`, 'rotations-quests-section', key, reward.name);
                            } else if (isMiss) {
                                addPriority(matched, 'Missing', 'Quest', `Quest: "${task.text}"`, 'rotations-quests-section', key, reward.name);
                            } else if (isCandy) {
                                addPriority(matched, 'Candy', 'Quest', `Quest: "${task.text}"`, 'rotations-quests-section', key, reward.name);
                            }
                        }
                    }
                });
            }
        });
    }

    // 4. Check Team GO Rocket
    if (typeof liveRocket !== 'undefined' && liveRocket) {
        Object.entries(liveRocket).forEach(([charName, charData]) => {
            if (Array.isArray(charData)) {
                charData.forEach(slot => {
                    if (slot.is_encounter && slot.pokemons) {
                        slot.pokemons.forEach(p => {
                            const rawPokeName = (p && typeof p === 'object' ? p.name : p) || '';
                            const pName = safeLower(rawPokeName);
                            if (pName) {
                                const matched = pokemonDatabase.find(poke => safeLower(poke.name) === pName) || findPokemonByName(pName);
                                if (matched) {
                                    const isTransf = (currentDexType === 'normal') && isPokemonTransferred(matched);
                                    const isMiss = isMissingInActiveCategory(matched) && !isTransf;
                                    const isCandy = familyNeedsCandies(matched, { caught: activeSet }) || needsCandies(matched, { caught: activeSet });
                                    const key = `rocket-${safeLower(charName).replace(/\s+/g, '-')}`;

                                    if (isTransf) {
                                        addPriority(matched, 'Transferred', 'Rocket', `Team GO Rocket ${charName} (Slot ${slot.slot})`, 'rotations-rocket-section', key, rawPokeName);
                                    } else if (isMiss) {
                                        addPriority(matched, 'Missing', 'Rocket', `Team GO Rocket ${charName} (Slot ${slot.slot})`, 'rotations-rocket-section', key, rawPokeName);
                                    } else if (isCandy) {
                                        addPriority(matched, 'Candy', 'Rocket', `Team GO Rocket ${charName} (Slot ${slot.slot})`, 'rotations-rocket-section', key, rawPokeName);
                                    }
                                }
                            }
                        });
                    }
                });
            }
        });
    }

    // 5. Check Party Challenges
    if (typeof partyRewardsData !== 'undefined' && Array.isArray(partyRewardsData)) {
        partyRewardsData.forEach(party => {
            const pName = safeLower(party.name);
            const matched = pokemonDatabase.find(p => p.id == party.dex) || pokemonDatabase.find(p => safeLower(p.name) === pName);
            if (matched) {
                const isTransf = (currentDexType === 'normal') && isPokemonTransferred(matched);
                const isMiss = isMissingInActiveCategory(matched) && !isTransf;
                const isCandy = familyNeedsCandies(matched, { caught: activeSet }) || needsCandies(matched, { caught: activeSet });
                const key = `party-${safeLower(matched.name).replace(/\s+/g, '-')}-${safeLower(party.task).replace(/[^a-z0-9]/g, '')}`;

                if (isTransf) {
                    addPriority(matched, 'Transferred', 'Party', `Party Challenge: "${party.task}"`, 'rotations-party-section', key, party.name);
                } else if (isMiss) {
                    addPriority(matched, 'Missing', 'Party', `Party Challenge: "${party.task}"`, 'rotations-party-section', key, party.name);
                } else if (isCandy) {
                    addPriority(matched, 'Candy', 'Party', `Party Challenge: "${party.task}"`, 'rotations-party-section', key, party.name);
                }
            }
        });
    }

    // 6. Check Max Battles / Max Raids
    if (typeof liveMaxBattles !== 'undefined' && Array.isArray(liveMaxBattles)) {
        liveMaxBattles.forEach(boss => {
            const baseName = boss.name ? boss.name.replace(/^Dynamax\s+/i, '').replace(/^Gigantamax\s+/i, '').trim() : '';
            const matched = findPokemonByName(baseName) || (boss.idName ? pokemonDatabase.find(p => p.idName && safeLower(p.idName) === safeLower(boss.idName)) : null);
            if (matched) {
                const tier = boss.tier || 'Max Battles';
                const isTransf = (currentDexType === 'normal') && isPokemonTransferred(matched);
                const isMissSpecies = isMissingInActiveCategory(matched) && !isTransf;
                const isMissForm = isMegaOrGmaxFormMissing(boss.name, matched);
                const isMiss = isMissSpecies;
                const isCandy = familyNeedsCandies(matched, { caught: activeSet }) || needsCandies(matched, { caught: activeSet });
                const key = `maxbattle-${safeLower(boss.name).replace(/\s+/g, '-')}-${safeLower(tier).replace(/[^a-z0-9]/g, '')}`;

                if (isTransf) {
                    addPriority(matched, 'Transferred', 'Max Battle', `Max Battle Boss (${tier})`, 'rotations-maxbattles-section', key, boss.name);
                } else if (isMiss) {
                    addPriority(matched, 'Missing', 'Max Battle', `Max Battle Boss (${tier})`, 'rotations-maxbattles-section', key, boss.name);
                } else if (isMissForm) {
                    addPriority(matched, 'Missing Form', 'Max Battle', `Max Battle Boss (${tier})`, 'rotations-maxbattles-section', key, boss.name);
                } else if (isCandy) {
                    addPriority(matched, 'Candy', 'Max Battle', `Max Battle Boss (${tier})`, 'rotations-maxbattles-section', key, boss.name);
                }
            }
        });
    }

    // 7. Check Wild Spawns (spawnRate >= 0.5%)
    if (typeof liveSpawns !== 'undefined' && Array.isArray(liveSpawns)) {
        liveSpawns.forEach(s => {
            const rate = parseFloat(s.spawnRate) || 0;
            if (rate >= 0.5) {
                const matched = s.pokemon || pokemonDatabase.find(p => Number(p.id) === Number(s.dexNr));
                if (matched) {
                    const isTransf = (currentDexType === 'normal') && isPokemonTransferred(matched);
                    const isMiss = isMissingInActiveCategory(matched) && !isTransf;
                    const isCandy = familyNeedsCandies(matched, { caught: activeSet }) || needsCandies(matched, { caught: activeSet });
                    const key = `spawn-${s.key}`;
                    const formattedRate = rate.toFixed(1) + '%';

                    if (isTransf) {
                        addPriority(matched, 'Transferred', 'Wild', `Wild Spawn (${formattedRate} rate)`, 'rotations-spawns-section', key, s.name);
                    } else if (isMiss) {
                        addPriority(matched, 'Missing', 'Wild', `Wild Spawn (${formattedRate} rate)`, 'rotations-spawns-section', key, s.name);
                    } else if (isCandy) {
                        addPriority(matched, 'Candy', 'Wild', `Wild Spawn (${formattedRate} rate)`, 'rotations-spawns-section', key, s.name);
                    }
                }
            }
        });
    }

    // 8. Check GO Battle League reward encounters (current season)
    if (!rawPvpSeason) loadPvpFallback();
    if (rawPvpSeason && Array.isArray(rawPvpSeason.encounters)) {
        const seasonEnd = rawPvpSeason.end ? new Date(`${rawPvpSeason.end}T20:00:00Z`) : null;
        if (!seasonEnd || seasonEnd > new Date()) {
            rawPvpSeason.encounters.forEach(tier => {
                const rankLabel = isNaN(parseInt(tier.rank, 10)) ? tier.rank : `Rank ${tier.rank}+`;
                [...(tier.guaranteed || []).map(e => [e, true]), ...(tier.possible || []).map(e => [e, false])].forEach(([entry, isGuaranteed]) => {
                    const matched = entry.dexNr ? pokemonDatabase.find(p => Number(p.id) === Number(entry.dexNr)) : findPokemonByName(entry.baseName || entry.name);
                    if (!matched) return;
                    const isTransf = (currentDexType === 'normal') && isPokemonTransferred(matched);
                    const isMiss = isMissingInActiveCategory(matched) && !isTransf;
                    const isCandy = familyNeedsCandies(matched, { caught: activeSet }) || needsCandies(matched, { caught: activeSet });
                    const key = getPvpScrollKey(entry, tier.rank);
                    const detail = `GO Battle League ${rankLabel}${isGuaranteed ? ' (guaranteed)' : ''}`;

                    if (isTransf) {
                        addPriority(matched, 'Transferred', 'PVP', detail, 'rotations-pvp-section', key, entry.name);
                    } else if (isMiss) {
                        addPriority(matched, 'Missing', 'PVP', detail, 'rotations-pvp-section', key, entry.name);
                    } else if (isCandy) {
                        addPriority(matched, 'Candy', 'PVP', detail, 'rotations-pvp-section', key, entry.name);
                    }
                });
            });
        }
    }

    const icons = {
        PVP: 'fa-solid fa-trophy',
        Raid: 'fa-solid fa-hand-fist',
        'Max Battle': 'fa-solid fa-bolt',
        Egg: 'fa-solid fa-egg',
        Quest: 'fa-solid fa-scroll',
        Rocket: 'fa-solid fa-user-ninja',
        Party: 'fa-solid fa-users',
        Wild: 'fa-solid fa-location-dot'
    };

    const colors = {
        PVP: '#c084fc',
        Raid: '#a78bfa',
        'Max Battle': '#f5a623',
        Egg: '#34d399',
        Quest: '#60a5fa',
        Rocket: '#f87171',
        Party: '#3b82f6',
        Wild: '#10b981'
    };

    const borderColors = {
        PVP: 'rgba(192, 132, 252, 0.25)',
        Raid: 'rgba(167, 139, 250, 0.25)',
        'Max Battle': 'rgba(245, 166, 35, 0.25)',
        Egg: 'rgba(52, 211, 153, 0.25)',
        Quest: 'rgba(96, 165, 250, 0.25)',
        Rocket: 'rgba(248, 113, 113, 0.25)',
        Party: 'rgba(59, 130, 246, 0.25)',
        Wild: 'rgba(16, 185, 129, 0.25)'
    };

    const buildItemHtml = (item) => {
        // Costume raid bosses: base name plus a Costume tag, like on the raid cards
        const costumeInfo = item.source === 'Raid' ? getRaidCostumeInfo(item.formName) : null;
        const displayName = costumeInfo ? costumeInfo.baseName : (item.formName || item.poke.name);
        const costumeTag = costumeInfo ? `<span class="raid-costume-badge" style="margin: 0; align-self: center; font-size: 0.58rem; padding: 1px 6px;" title="${item.formName}"><i class="fa-solid fa-hat-wizard"></i> Costume</span>` : '';
        let imgUrl = getPokemonImageUrl(displayName, item.poke) || item.poke.img;
        if (isShinyView) {
            const pokeApiId = getRegionalFormPokeApiId(displayName) || (Number(item.poke.id) === 999 ? 10263 : item.poke.id);
            imgUrl = `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/shiny/${pokeApiId}.png`;
        }
        const iconClass = icons[item.source] || 'fa-solid fa-star';
        const color = colors[item.source] || 'var(--accent-color)';
        const borderCol = borderColors[item.source] || 'var(--border-color)';
        
        let badgeText = 'MISSING';
        let badgeColor = '#ef4444';
        let badgeTextColor = '#1e1b4b';
        let badgeIcon = '';

        if (item.type === 'Transferred') {
            badgeText = 'TRANSFERRED';
            badgeColor = '#3b82f6';
            badgeTextColor = '#ffffff';
            badgeIcon = '<i class="fa-solid fa-arrows-spin"></i>';
        } else if (item.type === 'Candy') {
            badgeText = 'CANDY';
            badgeColor = 'var(--accent-color)';
            badgeTextColor = '#1e1b4b';
        } else if (item.type === 'Missing Form') {
            badgeText = 'MISSING FORM';
            badgeColor = '#a855f7';
            badgeTextColor = '#ffffff';
            badgeIcon = '<i class="fa-solid fa-dna"></i>';
        }

        const canShiny = canPokemonBeShiny(item.poke);
        const shinyBadgeHtml = (isShinyView && !canShiny) 
            ? `<span class="no-shiny-available-badge" style="font-size: 0.58rem; padding: 1px 4px;" title="Shiny not available in Pokémon GO"><i class="fa-solid fa-lock"></i> No Shiny</span>` 
            : '';

        const div = document.createElement('div');
        div.className = 'todo-item active-rotation-link';
        div.style.borderColor = borderCol;
        
        div.innerHTML = `
            <div style="display: flex; align-items: center; gap: 10px;">
                <img src="${thumb(imgUrl)}" loading="lazy" style="width: 38px; height: 38px; object-fit: contain;" onerror="this.src='${item.poke.img || 'data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 100 100%22 opacity=%220.25%22><circle cx=%2250%22 cy=%2250%22 r=%2240%22 fill=%22none%22 stroke=%22%23cbd5e1%22 stroke-width=%228%22/><line x1=%2210%22 y1=%2250%22 x2=%2290%22 y2=%2250%22 stroke=%22%23cbd5e1%22 stroke-width=%228%22/></svg>'}'">
                <div>
                    <h4 style="font-size: 0.9rem; font-weight: 700; color: var(--text-primary); margin: 0; display: flex; align-items: center; gap: 6px;">
                        ${displayName} ${costumeTag} ${shinyBadgeHtml} <span style="font-size: 0.62rem; background: ${badgeColor}; color: ${badgeTextColor}; padding: 1px 5px; border-radius: 4px; font-weight: 800; display: inline-flex; align-items: center; gap: 3px;">${badgeIcon} ${badgeText}</span>
                    </h4>
                    <p style="font-size: 0.78rem; color: var(--text-secondary); margin: 2px 0 0 0; line-height: 1.3;">
                        <i class="${iconClass}" style="color: ${color}; margin-right: 4px;"></i> ${item.detail}
                    </p>
                </div>
            </div>
            <div style="color: var(--text-secondary); opacity: 0.35; padding-left: 0.5rem; display: flex; align-items: center; justify-content: center;">
                <i class="fa-solid fa-chevron-right" style="font-size: 0.75rem;"></i>
            </div>
        `;

        div.addEventListener('click', () => {
            const rotationsTabBtn = document.querySelector('.view-switch-container .view-btn[data-view="rotations-pane"]');
            if (rotationsTabBtn) rotationsTabBtn.click();
            const subnavBtn = document.querySelector(`.subnav-btn[data-target="${item.sectionTarget}"]`);
            if (subnavBtn) subnavBtn.click();
            jumpToRotationTarget(item.scrollTarget);
        });

        // Hover border-color swap only (translateY and shadow handled by CSS class transitions)
        div.addEventListener('mouseenter', () => {
            div.style.borderColor = color;
        });
        div.addEventListener('mouseleave', () => {
            div.style.borderColor = borderCol;
        });

        return div;
    };

    // Render Missing Priorities
    if (missingItems.length === 0) {
        missingList.innerHTML = `
            <div style="text-align: center; padding: 1.5rem; color: var(--text-secondary); font-size: 0.9rem;">
                <i class="fa-solid fa-circle-check" style="color: var(--accent-green); font-size: 1.8rem; margin-bottom: 0.5rem; display: block;"></i>
                No active rotation has missing or transferred Pokémon! You are up to date.
            </div>
        `;
    } else {
        missingItems.forEach(item => {
            missingList.appendChild(buildItemHtml(item));
        });
    }

    // Render Candy Priorities
    if (candyItems.length === 0) {
        candiesList.innerHTML = `
            <div style="text-align: center; padding: 1.5rem; color: var(--text-secondary); font-size: 0.9rem;">
                <i class="fa-solid fa-circle-check" style="color: var(--accent-green); font-size: 1.8rem; margin-bottom: 0.5rem; display: block;"></i>
                No active rotation has candy targets. All set!
            </div>
        `;
    } else {
        candyItems.forEach(item => {
            candiesList.appendChild(buildItemHtml(item));
        });
    }
}



// ==========================================================================
// PROMO CODES PANEL
// ==========================================================================
let rawPromoCodes = [];

const PROMO_CLICKED_KEY = 'pogodex_clicked_promo_codes';

// In-memory set, kept in sync with localStorage and/or Firestore
let redeemedPromoCodes = new Set();

function _loadRedeemedFromLocalStorage() {
    try {
        const saved = JSON.parse(localStorage.getItem(PROMO_CLICKED_KEY) || '[]');
        saved.forEach(c => redeemedPromoCodes.add(c));
    } catch {}
}
_loadRedeemedFromLocalStorage();

function getClickedPromoCodes() {
    return redeemedPromoCodes;
}

async function markPromoCodeClicked(code, redeemed = true) {
    if (!code) return;
    if (redeemed) {
        redeemedPromoCodes.add(code);
    } else {
        redeemedPromoCodes.delete(code);
    }
    // Always sync to localStorage as fallback
    try {
        localStorage.setItem(PROMO_CLICKED_KEY, JSON.stringify([...redeemedPromoCodes]));
    } catch {}
    // Sync to Firestore if logged in
    if (currentUser) {
        try {
            await updateDoc(doc(db, 'users_data', currentUser.uid), {
                redeemedPromoCodes: [...redeemedPromoCodes]
            });
        } catch (e) {
            console.warn('Could not save redeemed promo codes to Firestore:', e);
        }
    }
    updatePromoCodesBadge();
}

function updatePromoCodesBadge() {
    const badge = document.getElementById('promocodes-unseen-badge');
    const navBadge = document.getElementById('nav-rotations-badge');
    if (!badge) return;
    const list = Array.isArray(rawPromoCodes) ? rawPromoCodes : [];
    const activeList = list.filter(item => {
        const expLower = (item.expires || '').toLowerCase();
        return !item.isExpired && !expLower.includes('expired');
    });
    const unseenCount = activeList.filter(item => item.code && !item.code.includes('?') && !redeemedPromoCodes.has(item.code)).length;
    if (unseenCount > 0) {
        badge.textContent = unseenCount > 99 ? '99+' : unseenCount;
        badge.style.display = 'flex';
        if (navBadge) {
            navBadge.textContent = unseenCount > 99 ? '99+' : unseenCount;
            navBadge.style.display = 'flex';
        }
    } else {
        badge.style.display = 'none';
        if (navBadge) navBadge.style.display = 'none';
    }
}


function loadPromoCodesFallback() {
    fetch('files/promoCodes.min.json')
        .then(r => r.json())
        .then(data => {
            rawPromoCodes = data;
            updatePromoCodesBadge();
            const sec = document.getElementById('rotations-promocodes-section');
            if (sec && !sec.classList.contains('hidden')) {
                renderPromoCodes();
            }
        })
        .catch(err => console.warn('Could not load promoCodes fallback:', err));
}

function renderPromoCodes() {
    const grid = document.getElementById('promocodes-grid');
    if (!grid) return;

    if (!rawPromoCodes || rawPromoCodes.length === 0) {
        loadPromoCodesFallback();
    }

    const list = Array.isArray(rawPromoCodes) ? rawPromoCodes : [];
    grid.innerHTML = '';

    if (list.length === 0) {
        grid.innerHTML = `
            <div style="grid-column: 1 / -1; text-align: center; padding: 3rem 1rem; color: var(--text-secondary);">
                <i class="fa-solid fa-gift" style="font-size: 2.5rem; margin-bottom: 0.75rem; opacity: 0.4;"></i>
                <p style="font-size: 0.95rem; font-weight: 600; margin: 0;">No promo codes currently available.</p>
            </div>
        `;
        return;
    }

    const activeList = [];
    const expiredList = [];

    list.forEach(item => {
        const expLower = (item.expires || '').toLowerCase();
        if (item.isExpired || expLower.includes('expired')) {
            expiredList.push(item);
        } else {
            activeList.push(item);
        }
    });

    function createCard(item, isExpiredCard = false) {
        const code = item.code || '';
        const isUnknownCode = !code || code.includes('?');
        const title = item.title || code;
        const description = item.description || '';
        const link = item.link || `https://store.pokemongo.com/offer-redemption?passcode=${encodeURIComponent(code)}`;
        const expires = (item.expires || '').replace(/^\s*(expires|expired)\s*:\s*/i, '').trim();

        const card = document.createElement('div');
        card.className = 'promocode-card';
        card.style.cssText = `
            background: var(--bg-secondary);
            border: 1px solid ${isExpiredCard ? 'rgba(239, 68, 68, 0.2)' : 'var(--border-color)'};
            border-radius: 12px;
            padding: 1.25rem;
            display: flex;
            flex-direction: column;
            gap: 12px;
            box-shadow: 0 4px 12px rgba(0,0,0,0.15);
            position: relative;
            opacity: ${isExpiredCard ? '0.7' : '1'};
            transition: transform 0.15s, border-color 0.15s;
        `;

        card.innerHTML = `
            <div style="display: flex; align-items: flex-start; justify-content: space-between; gap: 10px;">
                <div style="display: flex; align-items: center; gap: 10px;">
                    <div style="width: 42px; height: 42px; border-radius: 10px; background: ${isExpiredCard ? 'rgba(239, 68, 68, 0.12)' : 'rgba(245, 158, 11, 0.12)'}; border: 1px solid ${isExpiredCard ? 'rgba(239, 68, 68, 0.25)' : 'rgba(245, 158, 11, 0.25)'}; display: flex; align-items: center; justify-content: center; color: ${isExpiredCard ? '#f87171' : '#f59e0b'}; font-size: 1.2rem; flex-shrink: 0;">
                        <i class="fa-solid ${isExpiredCard ? 'fa-hourglass-end' : 'fa-ticket'}"></i>
                    </div>
                    <div>
                        <h4 style="margin: 0; font-size: 1rem; font-weight: 800; color: var(--text-primary); line-height: 1.3;">${title}</h4>
                        ${isExpiredCard ? `<span style="font-size: 0.72rem; color: #f87171; font-weight: 800;"><i class="fa-solid fa-ban"></i> EXPIRED</span>` : (expires ? `<span style="font-size: 0.72rem; color: #f87171; font-weight: 700;"><i class="fa-solid fa-clock"></i> Expires: ${expires}</span>` : `<span style="font-size: 0.72rem; color: #10b981; font-weight: 700;"><i class="fa-solid fa-circle-check"></i> Active Code</span>`)}
                    </div>
                </div>
            </div>

            <p style="margin: 0; font-size: 0.85rem; color: var(--text-secondary); line-height: 1.4;">${description}</p>
            ${Array.isArray(item.rewards) && item.rewards.length > 0 ? `
                <div style="display: flex; gap: 6px; flex-wrap: wrap; margin-top: -2px;">
                    ${item.rewards.map(r => `<span style="background: rgba(59, 130, 246, 0.12); color: #60a5fa; border: 1px solid rgba(59, 130, 246, 0.25); padding: 2px 8px; border-radius: 6px; font-size: 0.72rem; font-weight: 700;"><i class="fa-solid fa-gift"></i> ${r}</span>`).join('')}
                </div>
            ` : ''}

            <div style="background: rgba(0,0,0,0.3); border: 1px dashed ${isExpiredCard ? 'rgba(239, 68, 68, 0.25)' : 'rgba(255,255,255,0.15)'}; border-radius: 8px; padding: 10px 12px; display: flex; align-items: center; justify-content: space-between; gap: 8px;">
                <span style="font-family: monospace; font-size: 1rem; font-weight: 900; color: ${isExpiredCard ? '#94a3b8' : '#fbbf24'}; letter-spacing: 1px; ${isExpiredCard ? 'text-decoration: line-through;' : ''}">${code}</span>
                ${!isUnknownCode ? `
                    <button class="copy-code-btn" data-code="${code}" style="background: rgba(255,255,255,0.08); border: 1px solid var(--border-color); color: var(--text-primary); padding: 5px 12px; border-radius: 6px; font-size: 0.78rem; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px; transition: background 0.2s;">
                        <i class="fa-regular fa-copy"></i> Copy
                    </button>
                ` : ''}
            </div>

            ${!isUnknownCode ? `
                <a href="${link}" target="_blank" rel="noopener noreferrer" style="text-decoration: none; margin-top: 4px;">
                    <button style="width: 100%; background: ${isExpiredCard ? 'var(--bg-tertiary)' : 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)'}; color: ${isExpiredCard ? 'var(--text-secondary)' : '#1e1b4b'}; border: 1px solid ${isExpiredCard ? 'var(--border-color)' : 'transparent'}; border-radius: 8px; padding: 10px; font-size: 0.88rem; font-weight: 900; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 6px; opacity: ${isExpiredCard ? '0.7' : '1'}; transition: filter 0.15s, transform 0.1s;">
                        <i class="fa-solid fa-arrow-up-right-from-square"></i> Redeem Code on Web Store
                    </button>
                </a>
            ` : ''}
            ${!isExpiredCard && !isUnknownCode ? `
                <button class="redeem-toggle-btn" style="width: 100%; background: transparent; border: 1px solid var(--border-color); color: var(--text-secondary); border-radius: 8px; padding: 8px; font-size: 0.82rem; font-weight: 700; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 6px; transition: all 0.2s;">
                    <i class="fa-solid fa-check-double"></i> Mark as Redeemed
                </button>
            ` : ''}
        `;

        const copyBtn = card.querySelector('.copy-code-btn');
        if (copyBtn) {
            copyBtn.addEventListener('click', (e) => {
                e.preventDefault();
                navigator.clipboard.writeText(code).then(() => {
                    copyBtn.innerHTML = `<i class="fa-solid fa-check" style="color: #10b981;"></i> Copied!`;
                    copyBtn.style.borderColor = '#10b981';
                    setTimeout(() => {
                        copyBtn.innerHTML = `<i class="fa-regular fa-copy"></i> Copy`;
                        copyBtn.style.borderColor = 'var(--border-color)';
                    }, 2000);
                });
            });
        }

        // Mark as Redeemed toggle (only for active, known codes)
        if (!isExpiredCard && !isUnknownCode) {
            const redeemToggleBtn = card.querySelector('.redeem-toggle-btn');
            if (redeemToggleBtn) {
                const updateRedeemState = (redeemed) => {
                    if (redeemed) {
                        card.style.opacity = '0.55';
                        card.style.borderColor = 'rgba(16, 185, 129, 0.35)';
                        redeemToggleBtn.innerHTML = `<i class="fa-solid fa-rotate-left"></i> Undo Redeemed`;
                        redeemToggleBtn.style.background = 'rgba(16, 185, 129, 0.12)';
                        redeemToggleBtn.style.color = '#10b981';
                        redeemToggleBtn.style.borderColor = 'rgba(16, 185, 129, 0.35)';
                    } else {
                        card.style.opacity = '1';
                        card.style.borderColor = 'var(--border-color)';
                        redeemToggleBtn.innerHTML = `<i class="fa-solid fa-check-double"></i> Mark as Redeemed`;
                        redeemToggleBtn.style.background = 'transparent';
                        redeemToggleBtn.style.color = 'var(--text-secondary)';
                        redeemToggleBtn.style.borderColor = 'var(--border-color)';
                    }
                };

                // Set initial state
                const initialRedeemed = getClickedPromoCodes().has(code);
                updateRedeemState(initialRedeemed);

                redeemToggleBtn.addEventListener('click', () => {
                    const nowRedeemed = !redeemedPromoCodes.has(code);
                    markPromoCodeClicked(code, nowRedeemed);
                    updateRedeemState(nowRedeemed);
                });
            }
        }

        return card;
    }

    if (activeList.length > 0) {
        activeList.forEach(item => {
            grid.appendChild(createCard(item, false));
        });
    } else {
        const noActiveEl = document.createElement('div');
        noActiveEl.style.cssText = "grid-column: 1 / -1; padding: 1.5rem; text-align: center; color: var(--text-secondary);";
        noActiveEl.innerHTML = `<p style="margin: 0; font-weight: 600;">No active promo codes currently available.</p>`;
        grid.appendChild(noActiveEl);
    }

    if (expiredList.length > 0) {
        const expiredDivider = document.createElement('div');
        expiredDivider.style.cssText = "grid-column: 1 / -1; margin-top: 2rem; margin-bottom: 0.5rem; border-top: 1px solid var(--border-color); padding-top: 1.5rem; display: flex; align-items: center; gap: 10px;";
        expiredDivider.innerHTML = `
            <i class="fa-solid fa-clock-rotate-left" style="color: #f87171; font-size: 1.1rem;"></i>
            <h3 style="margin: 0; font-size: 1.1rem; font-weight: 800; color: var(--text-secondary);">Expired / Past Promo Codes (${expiredList.length})</h3>
        `;
        grid.appendChild(expiredDivider);

        expiredList.forEach(item => {
            grid.appendChild(createCard(item, true));
        });
    }
    updatePromoCodesBadge();
}

// ==========================================================================
// FRIEND POKÉDEX READ-ONLY MODE
// ==========================================================================
let friendViewModeActive = false;
let friendViewBackupCaught = null;
let friendViewBackupCategories = null;
let friendViewBackupTransferred = null;
let friendViewBackupCandies = null;
let friendViewBackupMegaEnergy = null;
let friendViewBackupMegaL3 = null;
let friendViewBackupMegaL4 = null;
let friendViewBackupMegaFavs = null;
let friendViewBackupQuests = null;
let friendViewFriendName = '';

async function openFriendPokedex(friend) {
    if (!friend || !friend.uid) return;
    const friendName = friend.displayName || friend.email.split('@')[0];

    try {
        const friendDocRef = doc(db, "users_data", friend.uid);
        const friendSnap = await getDoc(friendDocRef);
        if (!friendSnap.exists()) {
            alert(`Could not load PokéDex data for ${friendName}.`);
            return;
        }

        const data = friendSnap.data();
        const friendCaughtArray = data.caught || [];
        const friendCategoriesObj = data.categories || {};
        const friendTransferredArray = data.transferred || [];
        const friendCandiesObj = data.candies || {};
        const friendMegaEnergyObj = data.megaEnergy || {};
        const friendMegaL3Array = data.megaLevel3 || [];
        const friendMegaL4Array = data.megaLevel4 || [];
        const friendMegaFavsArray = data.megaFavorites || [];
        const friendQuestsArray = data.completedQuests || [];

        // Save backup of current user's local state
        if (!friendViewModeActive) {
            friendViewBackupCaught = new Set(caughtPokemon);
            friendViewBackupCategories = {};
            Object.keys(caughtCategoryPokemon).forEach(cat => {
                friendViewBackupCategories[cat] = new Set(caughtCategoryPokemon[cat]);
            });
            friendViewBackupTransferred = new Set(transferredPokemon);
            friendViewBackupCandies = { ...userCandies };
            friendViewBackupMegaEnergy = { ...userMegaEnergy };
            friendViewBackupMegaL3 = new Set(userMegaLevel3);
            friendViewBackupMegaL4 = new Set(userMegaLevel4);
            friendViewBackupMegaFavs = new Set(userMegaFavorites);
            friendViewBackupQuests = new Set(completedBuddyQuests);
        }

        friendViewModeActive = true;
        friendViewFriendName = friendName;

        // Temporarily swap standard caught, category dexes, transferred, candies, mega and quests with friend's data
        caughtPokemon = new Set(friendCaughtArray.map(x => (isNaN(Number(x)) ? x : Number(x))));
        Object.keys(caughtCategoryPokemon).forEach(cat => {
            const arr = friendCategoriesObj[cat] || [];
            caughtCategoryPokemon[cat] = new Set(arr.map(x => (isNaN(Number(x)) ? x : Number(x))));
        });
        transferredPokemon = new Set(friendTransferredArray.map(x => (isNaN(Number(x)) ? x : Number(x))));
        userCandies = { ...friendCandiesObj };
        userMegaEnergy = { ...friendMegaEnergyObj };
        userMegaLevel3 = new Set(friendMegaL3Array.map(String));
        userMegaLevel4 = new Set(friendMegaL4Array.map(String));
        userMegaFavorites = new Set(friendMegaFavsArray.map(String));
        completedBuddyQuests = new Set(friendQuestsArray.map(x => String(x)));

        // Update Banner UI
        const banner = document.getElementById('friend-mode-banner');
        const titleEl = document.getElementById('friend-mode-title');
        if (banner && titleEl) {
            titleEl.textContent = `Viewing ${friendName}'s PokéDex`;
            banner.classList.remove('hidden');
        }

        // Hide catch buttons / catch-all / reset-all when in friend view mode
        const bulkActions = document.querySelector('.bulk-actions');
        if (bulkActions) bulkActions.style.display = 'none';

        // Switch to PokéDex Grid pane and re-render
        switchToPane('grid-pane');
        pokedexLimit = Infinity;
        renderPokedex(true);
        updateDashboardStats();
        updateRegionStatsBadge();
    } catch (e) {
        console.error("Error opening friend pokedex:", e);
        alert(`Failed to load ${friendName}'s PokéDex.`);
    }
}

function exitFriendPokedexMode() {
    if (!friendViewModeActive) return;

    // Restore user's caught, categories, transferred, candies and quest state
    if (friendViewBackupCaught) caughtPokemon = new Set(friendViewBackupCaught);
    if (friendViewBackupCategories) {
        Object.keys(friendViewBackupCategories).forEach(cat => {
            caughtCategoryPokemon[cat] = new Set(friendViewBackupCategories[cat]);
        });
    }
    if (friendViewBackupTransferred) transferredPokemon = new Set(friendViewBackupTransferred);
    if (friendViewBackupCandies) userCandies = { ...friendViewBackupCandies };
    if (friendViewBackupMegaEnergy) userMegaEnergy = { ...friendViewBackupMegaEnergy };
    if (friendViewBackupMegaL3) userMegaLevel3 = new Set(friendViewBackupMegaL3);
    if (friendViewBackupMegaL4) userMegaLevel4 = new Set(friendViewBackupMegaL4);
    if (typeof friendViewBackupMegaFavs !== 'undefined' && friendViewBackupMegaFavs) userMegaFavorites = new Set(friendViewBackupMegaFavs);
    if (friendViewBackupQuests) completedBuddyQuests = new Set(friendViewBackupQuests);

    friendViewModeActive = false;
    friendViewBackupCaught = null;
    friendViewBackupCategories = null;
    friendViewBackupTransferred = null;
    friendViewBackupCandies = null;
    friendViewBackupMegaEnergy = null;
    friendViewBackupMegaL3 = null;
    friendViewBackupMegaL4 = null;
    friendViewBackupQuests = null;
    friendViewFriendName = '';

    // Hide Banner
    const banner = document.getElementById('friend-mode-banner');
    if (banner) banner.classList.add('hidden');

    // Restore bulk actions
    const bulkActions = document.querySelector('.bulk-actions');
    if (bulkActions) bulkActions.style.display = '';

    renderPokedex(true);
    updateDashboardStats();
    updateRegionStatsBadge();
}

// Setup exit friend mode button listener
const exitFriendBtn = document.getElementById('exit-friend-mode-btn');
if (exitFriendBtn) {
    exitFriendBtn.addEventListener('click', exitFriendPokedexMode);
}


// ==========================================
// GO Battle League (PVP) Season
// ==========================================

function loadPvpFallback() {
    if (pvpFallbackRequested) return;
    pvpFallbackRequested = true;
    fetchCdnFile('pvp.min.json', `?t=${Date.now()}`)
        .then(data => data || fetch('files/pvp.min.json').then(r => r.ok ? r.json() : null))
        .then(data => {
            if (data && data.season) {
                rawPvpSeason = data;
                const sec = document.getElementById('rotations-pvp-section');
                if (sec && !sec.classList.contains('hidden')) renderPvpSeason();
                if (typeof renderToDoPane === 'function') renderToDoPane();
            }
        })
        .catch(err => console.warn('Could not load pvp fallback:', err));
}

function escapePvpHtml(str) {
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return String(str == null ? '' : str).replace(/[&<>"']/g, c => map[c]);
}

function parsePvpDate(iso) {
    // Season weeks flip at 1 p.m. PT (~20:00 UTC)
    return iso ? new Date(`${iso}T20:00:00Z`) : null;
}

function formatPvpDate(iso) {
    const d = parsePvpDate(iso);
    return d ? d.toLocaleDateString('en-US', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '?';
}

function getPvpLeagueStyle(league) {
    const l = league.toLowerCase();
    if (l.includes('master league')) return { icon: 'fa-crown', color: '#c084fc' };
    if (l.includes('ultra league')) return { icon: 'fa-star', color: '#fbbf24' };
    if (l.includes('great league') && !l.includes('cup')) return { icon: 'fa-shield-halved', color: '#60a5fa' };
    return { icon: 'fa-trophy', color: '#34d399' };
}

function getPvpCupRule(season, league) {
    const rules = season.cupRules || {};
    if (rules[league]) return rules[league];
    const base = league.split(':')[0].trim();
    const key = Object.keys(rules).find(k => k.split(':')[0].trim() === base);
    return key ? rules[key] : '';
}

function getPvpTierTheme(rank) {
    const n = parseInt(rank, 10);
    if (isNaN(n)) return { theme: 'theme-super-mega', sub: 'super-mega' };
    if (n >= 20) return { theme: 'theme-purple', sub: 'five-star' };
    if (n >= 16) return { theme: 'theme-pink', sub: 'egg-7km' };
    if (n >= 11) return { theme: 'theme-blue', sub: 'three-star' };
    return { theme: 'theme-green', sub: 'one-star' };
}

function getPvpScrollKey(entry, rank) {
    return `pvp-${safeLower(entry.name).replace(/[^a-z0-9]+/g, '-')}-${safeLower(rank).replace(/[^a-z0-9]/g, '')}`;
}

function buildPvpPokemonCard(entry, cardTheme, isGuaranteed, rank) {
    const matchedPoke = entry.dexNr
        ? pokemonDatabase.find(p => Number(p.id) === Number(entry.dexNr))
        : findPokemonByName(entry.baseName || entry.name);
    const isTransferred = matchedPoke && isPokemonTransferred(matchedPoke);
    const isMissing = matchedPoke && !isTransferred && isPokemonMissing(matchedPoke);
    const isCandyNeeded = matchedPoke && (familyNeedsCandies(matchedPoke) || needsCandies(matchedPoke));
    const highlightClass = isTransferred ? 'transferred-rotation-target' : (isMissing ? 'missing-rotation-target' : (isCandyNeeded ? 'candy-rotation-target' : ''));

    const card = document.createElement('div');
    card.className = `rotation-card-item ${cardTheme} ${highlightClass} spawn-animation`;
    card.setAttribute('data-scroll-target', getPvpScrollKey(entry, rank));
    const dex = entry.dexNr || (matchedPoke ? matchedPoke.id : null);
    const imgUrl = getPokemonImageUrl(entry.name, matchedPoke) || (dex ? `${POKE_SPRITE_BASE_URL}/${dex}.png` : '');
    const fallbackId = getRegionalFormPokeApiId(entry.name) || dex;
    const onerror = fallbackId
        ? `onerror="if(!this.dataset.retry){this.dataset.retry='1'; this.src='${POKE_SPRITE_BACKUP_URL}/${fallbackId}.png';}else{this.style.opacity=0.3;}"`
        : `onerror="this.style.opacity=0.3;"`;

    card.innerHTML = `
        <div class="rotation-badges">
            ${isTransferred ? '<span class="transferred-rotation-badge"><i class="fa-solid fa-arrows-spin"></i> Transferred</span>' : (isMissing ? '<span class="missing-rotation-badge"><i class="fa-solid fa-crosshairs"></i> Missing</span>' : '')}
            ${isCandyNeeded && !isTransferred ? '<span class="candy-rotation-badge"><i class="fa-solid fa-candy-cane"></i> Candy</span>' : ''}
        </div>
        <img class="rotation-card-img" src="${thumb(imgUrl)}" alt="${escapePvpHtml(entry.name)}" loading="lazy" ${onerror}>
        <div class="rotation-card-details-wrapper">
            <span class="rotation-card-name">${escapePvpHtml(entry.name)}</span>
            ${isGuaranteed ? `<div class="rotation-cp-details"><div><i class="fa-solid fa-gift" style="font-size:0.65rem; color: var(--accent-color);"></i> <strong style="color: var(--accent-color);">Guaranteed 1st</strong></div></div>` : ''}
        </div>
    `;
    if (matchedPoke) {
        card.style.cursor = 'pointer';
        card.addEventListener('click', () => openModal(matchedPoke.id));
    }
    return card;
}

function renderPvpSeason() {
    const container = document.getElementById('pvp-container');
    if (!container) return;

    const season = rawPvpSeason;
    if (!season || !season.season) {
        loadPvpFallback();
        container.innerHTML = '<p class="no-rotations" style="color: var(--text-secondary); font-size: 0.9rem; padding: 1rem 0;">No GO Battle League season data available yet.</p>';
        return;
    }

    const now = new Date();
    const seasonEnd = parsePvpDate(season.end);
    const daysLeft = seasonEnd ? Math.max(0, Math.ceil((seasonEnd - now) / 86400000)) : null;
    const formats = Array.isArray(season.formats) ? season.formats : [];
    const currentIdx = formats.findIndex(f => parsePvpDate(f.start) <= now && now < parsePvpDate(f.end));
    const cardBox = 'background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 12px; padding: 1.1rem 1.25rem; margin-bottom: 1.25rem;';

    container.innerHTML = '';

    // --- Season header ---
    const header = document.createElement('div');
    header.style.cssText = cardBox + 'display: flex; align-items: center; gap: 1rem; flex-wrap: wrap;';
    header.innerHTML = `
        <div style="width: 48px; height: 48px; border-radius: 12px; background: rgba(167, 139, 250, 0.12); border: 1px solid rgba(167, 139, 250, 0.3); display: flex; align-items: center; justify-content: center; color: #a78bfa; font-size: 1.35rem; flex-shrink: 0;">
            <i class="fa-solid fa-trophy"></i>
        </div>
        <div style="flex: 1; min-width: 200px;">
            <div style="font-size: 0.75rem; font-weight: 800; color: #a78bfa; text-transform: uppercase; letter-spacing: 0.8px;">Season ${season.season}</div>
            <h3 style="margin: 2px 0 4px; font-size: 1.1rem; font-weight: 800; color: var(--text-primary);">${escapePvpHtml(season.title)}</h3>
            <div style="font-size: 0.82rem; color: var(--text-secondary);">
                <i class="fa-regular fa-calendar"></i> ${formatPvpDate(season.start)} – ${formatPvpDate(season.end)}
                ${daysLeft !== null ? ` · <strong style="color: ${daysLeft <= 7 ? '#f87171' : 'var(--accent-color)'};">${daysLeft} day${daysLeft === 1 ? '' : 's'} left</strong>` : ''}
            </div>
        </div>
        <a href="${escapePvpHtml(season.url)}" target="_blank" rel="noopener noreferrer" style="font-size: 0.8rem; font-weight: 700; color: var(--text-secondary); text-decoration: none; border: 1px solid var(--border-color); border-radius: 8px; padding: 6px 12px;">
            <i class="fa-solid fa-arrow-up-right-from-square"></i> Wiki
        </a>
    `;
    container.appendChild(header);

    // --- Current leagues + schedule ---
    const leagueChip = (league) => {
        const st = getPvpLeagueStyle(league);
        return `<span style="display: inline-flex; align-items: center; gap: 6px; background: ${st.color}1f; color: ${st.color}; border: 1px solid ${st.color}55; padding: 4px 10px; border-radius: 8px; font-size: 0.8rem; font-weight: 700;"><i class="fa-solid ${st.icon}"></i> ${escapePvpHtml(league)}</span>`;
    };

    if (formats.length > 0) {
        const cur = formats[currentIdx];
        const curBox = document.createElement('div');
        curBox.style.cssText = cardBox;
        if (cur) {
            const rules = cur.leagues.map(l => ({ l, r: getPvpCupRule(season, l) })).filter(x => x.r);
            curBox.innerHTML = `
                <h4 class="rotation-subchapter-title" style="color: #34d399; margin-bottom: 0.75rem;">
                    <i class="fa-solid fa-circle-play"></i> Active Now
                    <span style="margin-left: auto; font-size: 0.75rem; color: var(--text-secondary); text-transform: none; letter-spacing: 0; font-weight: 600;">${formatPvpDate(cur.start)} – ${formatPvpDate(cur.end)}</span>
                </h4>
                <div style="display: flex; gap: 8px; flex-wrap: wrap;">${cur.leagues.map(leagueChip).join('')}</div>
                ${rules.map(x => `<p style="margin: 0.75rem 0 0; font-size: 0.82rem; color: var(--text-secondary); line-height: 1.45;"><strong style="color: var(--text-primary);">${escapePvpHtml(x.l)}:</strong> ${escapePvpHtml(x.r)}</p>`).join('')}
            `;
        } else {
            curBox.innerHTML = `<p style="margin: 0; color: var(--text-secondary); font-size: 0.88rem;"><i class="fa-solid fa-pause"></i> No league is running right now.</p>`;
        }
        container.appendChild(curBox);

        const sched = document.createElement('details');
        sched.style.cssText = cardBox + 'padding: 0;';
        sched.innerHTML = `
            <summary style="cursor: pointer; padding: 1rem 1.25rem; font-weight: 800; font-size: 0.9rem; color: var(--text-primary); list-style: none; display: flex; align-items: center; gap: 8px;">
                <i class="fa-solid fa-calendar-week" style="color: var(--accent-color);"></i> Season Schedule
                <span style="margin-left: auto; font-size: 0.75rem; color: var(--text-secondary); font-weight: 600;">${formats.length} weeks <i class="fa-solid fa-chevron-down"></i></span>
            </summary>
            <div style="padding: 0 1.25rem 1rem; display: flex; flex-direction: column; gap: 8px;">
                ${formats.map((f, i) => {
                    const isPast = parsePvpDate(f.end) <= now;
                    const isCur = i === currentIdx;
                    return `<div style="display: flex; gap: 10px; align-items: flex-start; flex-wrap: wrap; padding: 8px 10px; border-radius: 8px; border: 1px solid ${isCur ? 'rgba(52, 211, 153, 0.4)' : 'var(--border-color)'}; background: ${isCur ? 'rgba(52, 211, 153, 0.06)' : 'transparent'}; opacity: ${isPast ? 0.5 : 1};">
                        <span style="min-width: 110px; font-size: 0.78rem; font-weight: 700; color: ${isCur ? '#34d399' : 'var(--text-secondary)'}; padding-top: 4px;">${formatPvpDate(f.start)} – ${formatPvpDate(f.end)}</span>
                        <div style="display: flex; gap: 6px; flex-wrap: wrap; flex: 1;">${f.leagues.map(leagueChip).join('')}</div>
                    </div>`;
                }).join('')}
            </div>
        `;
        container.appendChild(sched);
    }

    // --- Encounters by rank ---
    const encounters = Array.isArray(season.encounters) ? season.encounters : [];
    if (encounters.length > 0) {
        const encWrap = document.createElement('div');
        encWrap.style.cssText = 'margin-bottom: 1.75rem; padding-bottom: 1.25rem; border-bottom: 1px dashed var(--border-color);';
        encounters.forEach(tier => {
            const isNumeric = !isNaN(parseInt(tier.rank, 10));
            const { theme, sub } = getPvpTierTheme(tier.rank);
            const subEl = document.createElement('div');
            subEl.className = `rotation-subchapter ${sub}`;
            subEl.innerHTML = `
                <h4 class="rotation-subchapter-title">
                    <i class="fa-solid ${isNumeric ? 'fa-ranking-star' : 'fa-medal'}"></i> ${isNumeric ? `Rank ${escapePvpHtml(tier.rank)}+` : escapePvpHtml(tier.rank)}
                </h4>
                <div class="rotation-grid-layout"></div>
            `;
            const grid = subEl.querySelector('.rotation-grid-layout');
            (tier.guaranteed || []).forEach(p => grid.appendChild(buildPvpPokemonCard(p, theme, true, tier.rank)));
            (tier.possible || []).forEach(p => grid.appendChild(buildPvpPokemonCard(p, theme, false, tier.rank)));
            encWrap.appendChild(subEl);
        });
        if (season.encounterNote) {
            const note = document.createElement('p');
            note.style.cssText = 'margin: 0.5rem 0 0; font-size: 0.8rem; color: var(--text-secondary); line-height: 1.45;';
            note.innerHTML = `<i class="fa-solid fa-circle-info"></i> ${escapePvpHtml(season.encounterNote)}`;
            encWrap.appendChild(note);
        }
        // Encounters by rank go first (egg-pool style); season info sits below
        container.prepend(encWrap);
    }

    // --- Ranks & rewards table ---
    const ranks = Array.isArray(season.ranks) ? season.ranks : [];
    if (ranks.length > 0) {
        const milestones = {};
        (season.rankRewards || []).forEach(r => { milestones[String(r.rank)] = r.reward; });
        const winDust = {};
        (season.winStardust || []).forEach(r => String(r.rank).split('/').forEach(k => { winDust[k.trim()] = r; }));
        const endDust = {};
        ((season.endOfSeason && season.endOfSeason.stardust) || []).forEach(r => { endDust[String(r.rank)] = r.stardust; });
        const fmtNum = v => (v && !isNaN(Number(v))) ? Number(v).toLocaleString('en-US') : (v || '—');
        const encRanks = new Set(encounters.map(t => String(t.rank)));
        const th = 'padding: 8px 10px; text-align: left; font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.5px; color: var(--text-secondary); border-bottom: 1px solid var(--border-color); white-space: nowrap;';
        const td = 'padding: 8px 10px; font-size: 0.82rem; border-bottom: 1px solid var(--border-color); color: var(--text-primary); white-space: nowrap;';

        const rowsHtml = ranks.map(r => {
            const key = String(r.rank);
            const isNumeric = !isNaN(parseInt(key, 10));
            const w = winDust[key];
            let reward = '';
            if (milestones[key]) {
                reward = `<span style="color: var(--accent-color); font-weight: 700;"><i class="fa-solid fa-gift"></i> ${escapePvpHtml(milestones[key])}</span>`;
            } else if (w) {
                reward = `<i class="fa-solid fa-star" style="color: #a78bfa; font-size: 0.7rem;"></i> ${fmtNum(w.basic[0])} / ${fmtNum(w.basic[1])} <span style="color: var(--text-secondary); font-size: 0.75rem;">(Premium ${fmtNum(w.premium[0])} / ${fmtNum(w.premium[1])})</span>`;
            }
            return `<tr>
                <td style="${td} font-weight: 800; color: ${isNumeric ? 'var(--text-primary)' : '#fb923c'};">${isNumeric ? 'Rank ' : ''}${escapePvpHtml(key)}${encRanks.has(key) ? ' <i class="fa-solid fa-paw" title="Unlocks new encounters" style="color: var(--accent-color); font-size: 0.7rem;"></i>' : ''}</td>
                <td style="${td} color: var(--text-secondary);">${escapePvpHtml(r.requirement)}</td>
                <td style="${td}">${reward || '—'}</td>
                <td style="${td} text-align: right;">${fmtNum(endDust[key])}</td>
            </tr>`;
        }).join('');

        const extras = [
            ...((season.endOfSeason && season.endOfSeason.rewards) || []).map(x => `<i class="fa-solid fa-flag-checkered"></i> End of season: ${escapePvpHtml(x)}`),
            (season.randomItems || []).length ? `<i class="fa-solid fa-box-open"></i> Mysterious Item pool: ${season.randomItems.map(escapePvpHtml).join(', ')}` : ''
        ].filter(Boolean);

        const rankBox = document.createElement('div');
        rankBox.style.cssText = cardBox;
        rankBox.innerHTML = `
            <h4 class="rotation-subchapter-title" style="color: #a78bfa; margin-bottom: 0.75rem;"><i class="fa-solid fa-ranking-star"></i> Ranks &amp; Rewards</h4>
            <div style="overflow-x: auto; -webkit-overflow-scrolling: touch;">
                <table style="width: 100%; border-collapse: collapse;">
                    <thead><tr>
                        <th style="${th}">Rank</th>
                        <th style="${th}">Requirement</th>
                        <th style="${th}">Win Rewards (1st / 5th win)</th>
                        <th style="${th} text-align: right;">End-of-Season Dust</th>
                    </tr></thead>
                    <tbody>${rowsHtml}</tbody>
                </table>
            </div>
            ${extras.map(x => `<p style="margin: 0.75rem 0 0; font-size: 0.8rem; color: var(--text-secondary); line-height: 1.45;">${x}</p>`).join('')}
        `;
        container.appendChild(rankBox);
    }

    displayLastUpdatedTime();
}

// =====================================================================
// EVENT RUMORS (unconfirmed / datamined Pokémon & events)
// Stored in Firestore collection `event_rumors` (public read, admin write).
// Doc shape: { eventKey: string|null, title, category, start, end, banner,
//              pokemon: [{ id, form }], tag: 'rumor'|'datamined'|'confirmed',
//              source, updatedAt }
// eventKey set   -> adds Pokémon to that scraped event
// eventKey null  -> creates a standalone event
// =====================================================================

// Firebase Auth UIDs allowed to edit rumors (must match the Firestore rule)
const RUMOR_ADMIN_UIDS = ['aSQVNeZMglVgqSyllFF2o3jDt5i1'];

// `var` (not let) so the loader can safely touch these whatever the timing
var scrapedEvents = [];
var eventRumors = [];

const RUMOR_EVENT_TYPES = ['Hatch Day', 'Raid Hour', 'Raid Day', 'Community Day', 'Spotlight Hour', 'Max Monday', 'Max Battle Day', 'Event'];

const RUMOR_FORM_SUGGESTIONS = ['Mega', 'Mega X', 'Mega Y', 'Primal', 'Gigantamax', 'Dynamax', 'Shadow', 'Alolan', 'Galarian', 'Hisuian', 'Paldean', 'Origin', 'Therian', 'Attack', 'Defense', 'Speed', 'Armored', 'Clone'];

// Turns a free-text form + species into the name format getPokemonImageUrl understands
// ("Gmax" + Charizard -> "Gigantamax Charizard", "Mega X" + Charizard -> "Mega Charizard X")
// Forms with no PokeAPI artwork (Armored Mewtwo, 2019 Clone Pokémon) fall back to the GO icon
// from the pokedex data's assetForms; everything else uses the official artwork
const RUMOR_GO_ONLY_FORMS = [
    { re: /^armou?red$/i, form: 'A' },
    { re: /^(clone|copy)$/i, form: 'COPY_2019' }
];
function rumorFormImage(form, poke, isShiny = null) {
    const goForm = RUMOR_GO_ONLY_FORMS.find(f => f.re.test(String(form || '').trim()));
    if (goForm && rawPokedexData && Array.isArray(rawPokedexData)) {
        const entry = rawPokedexData.find(r => String(r.dexNr) === String(poke.id));
        const asset = entry && Array.isArray(entry.assetForms)
            ? entry.assetForms.find(a => a.form === goForm.form && !a.costume) : null;
        const shinyReq = isShiny === true || (isShiny === null && currentDexType === 'shiny');
        if (asset) return (shinyReq && asset.shinyImage) || asset.image;
    }
    return getPokemonImageUrl(rumorFormSpriteName(form, poke.name), poke, isShiny);
}

function rumorFormSpriteName(form, name) {
    const f = String(form || '').trim();
    if (/^(g-?max|gigantamax)$/i.test(f)) return `Gigantamax ${name}`;
    const mega = f.match(/^mega(?:\s*([xy]))?$/i);
    if (mega) return `Mega ${name}${mega[1] ? ' ' + mega[1].toUpperCase() : ''}`;
    if (/^(dynamax|d-?max|shadow|purified)$/i.test(f)) return name; // same artwork as the base form
    return `${f} ${name}`;
}

// 1-based day of a multi-day event that `date` falls on (Community Day day 1 / day 2)
function eventDayIndex(ev, date) {
    const s = new Date(ev.start);
    if (isNaN(s.getTime())) return 1;
    const d0 = new Date(s.getFullYear(), s.getMonth(), s.getDate());
    const d1 = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    return Math.round((d1 - d0) / 86400000) + 1;
}

// Days of an event as [{ idx, label }] (only meaningful when it spans more than one day)
function eventDayOptions(startStr, endStr) {
    const s = startStr && !isTbaDate(startStr) ? new Date(startStr) : null;
    const e = endStr && !isTbaDate(endStr) ? new Date(endStr) : null;
    if (!s || !e || e <= s) return [];
    const out = [];
    for (let d = new Date(s.getFullYear(), s.getMonth(), s.getDate()), i = 1; d < e && i <= 14; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1), i++) {
        out.push({ idx: i, label: `Day ${i} - ${d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })}` });
    }
    return out.length > 1 ? out : [];
}

// "Day 1: A, B · Day 2: C" (or just "A, B" when no Pokémon is tied to a day)
function rumorLikelyText(feats) {
    const nm = f => escapeRumorHtml(f.form ? `${f.name} (${f.form})` : f.name);
    if (!feats.some(f => f.day)) return feats.map(nm).join(', ');
    const groups = [...new Set(feats.map(f => f.day || 0))].sort((a, b) => a - b);
    return groups.map(g => `<b>${g === 0 ? 'All days' : 'Day ' + g}:</b> ${feats.filter(f => (f.day || 0) === g).map(nm).join(', ')}`).join(' · ');
}

// Official PokeAPI artwork for a form name ("Alolan Sandshrew", "Mega Gengar"); `fallback` (usually a GO icon)
// only when PokeAPI has no artwork for that form
function officialFormArt(fullName, poke, fallback) {
    const url = getPokemonImageUrl(fullName, poke);
    const baseUrls = [poke && poke.img, poke && getActivePokemonImageUrl(poke)];
    // Default forms (Incarnate, Altered, Land, Aria...) share the base artwork, so the base image is correct for them
    const isDefaultForm = /^(incarnate|altered|land|aria|ordinary|standard|normal)\s/i.test(String(fullName || '').trim());
    const isForm = !isDefaultForm && String(fullName || '').toLowerCase().trim() !== String((poke && poke.name) || '').toLowerCase().trim();
    if (url && (!isForm || !baseUrls.includes(url))) return url;
    return fallback || url || (poke && poke.img) || '';
}

function rumorTagStyle(tag) {
    if (tag === 'datamined') return { color: '#c084fc', bg: 'rgba(168, 85, 247, 0.18)', icon: 'fa-code', label: 'Datamined' };
    return { color: '#facc15', bg: 'rgba(234, 179, 8, 0.18)', icon: 'fa-circle-question', label: 'Rumor' };
}

function rumorBadgeHtml(tag, small) {
    const st = rumorTagStyle(tag);
    const fs = small ? '0.6rem' : '0.65rem';
    return `<span title="Not confirmed by Niantic" style="display: inline-flex; align-items: center; gap: 4px; font-size: ${fs}; font-weight: 800; color: ${st.color}; background: rgba(11, 19, 34, 0.88); border: 1px dashed ${st.color}; padding: ${small ? '2px 6px' : '3px 8px'}; border-radius: 6px; white-space: nowrap; text-transform: uppercase; letter-spacing: 0.4px;"><i class="fa-solid ${st.icon}" style="font-size: 0.55rem;"></i>${st.label}</span>`;
}

function escapeRumorHtml(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function isRumorAdmin() {
    return !!(currentUser && RUMOR_ADMIN_UIDS.includes(currentUser.uid));
}

function rumorFeatures(r) {
    const tag = r.tag === 'confirmed' ? null : (r.tag || 'rumor');
    return (Array.isArray(r.pokemon) ? r.pokemon : []).map(p => {
        const m = pokemonDatabase.find(x => String(x.id) === String(p.id));
        return m ? { name: m.name, form: (p.form || '').trim(), day: Number(p.day) || 0, rumorTag: tag } : null;
    }).filter(Boolean);
}

function applyEventRumors() {
    const merged = (Array.isArray(scrapedEvents) ? scrapedEvents : []).map(ev => ({ ...ev }));
    (Array.isArray(eventRumors) ? eventRumors : []).forEach(r => {
        const feats = rumorFeatures(r);
        if (r.eventKey) {
            const target = merged.find(ev => ev.key === r.eventKey);
            if (!target) return; // scraped event vanished -> rumor has nothing to attach to
            const details = target.details ? { ...target.details } : {};
            const official = new Set([...(details.spawns || []), ...(details.features || [])]
                .filter(s => s && s.name && !s.rumorTag).map(s => s.name.toLowerCase()));
            // Official data wins: if LeekDuck already lists the Pokémon, drop our copy
            const extra = feats.filter(f => !official.has(f.name.toLowerCase()));
            if (!extra.length) return;
            details.features = [...(details.features || []), ...extra];
            target.details = details;
        } else {
            if (!r.start && !r.end) return;
            const tag = r.tag === 'confirmed' ? null : (r.tag || 'rumor');
            merged.push({
                key: 'rumor:' + r.id,
                rumorId: r.id,
                title: r.title || r.category || 'Event',
                category: r.category || 'Event',
                banner: r.banner || '',
                url: r.source || '',
                start: r.start || '',
                end: r.end || '',
                desc: tag ? `${rumorTagStyle(tag).label} - not officially announced yet.` : '',
                details: { features: feats },
                bonus: null,
                rumorTag: tag
            });
        }
    });
    merged.sort((a, b) => {
        const da = a.start ? new Date(a.start).getTime() : 0;
        const db = b.start ? new Date(b.start).getTime() : 0;
        if (isNaN(da)) return 1;
        if (isNaN(db)) return -1;
        return da - db;
    });
    liveEvents = merged;
}

function refreshEventsAfterRumorChange() {
    applyEventRumors();
    try {
        if (document.getElementById('events-list-container')) renderEventsList();
    } catch (e) { console.warn('Rumor re-render failed:', e); }
    if (!document.getElementById('rumor-admin-modal')?.classList.contains('hidden')) renderRumorAdminList();
}

// Live subscription (public read)
try {
    onSnapshot(collection(db, 'event_rumors'), snap => {
        eventRumors = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        refreshEventsAfterRumorChange();
    }, err => console.warn('event_rumors listener error:', err));
} catch (e) {
    console.warn('Could not subscribe to event_rumors:', e);
}

// ---------------- Admin panel ----------------

let rumorEditingId = null;
let rumorDraftPokemon = [];

function ensureRumorAdminButton() {
    const wrapper = document.querySelector('.events-location-filter-wrapper');
    if (!wrapper) return;
    let btn = document.getElementById('rumor-admin-btn');
    if (!isRumorAdmin()) { if (btn) btn.remove(); return; }
    if (btn) return;
    btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'rumor-admin-btn';
    btn.className = 'infographic-btn';
    btn.title = 'Add rumored / datamined Pokémon and events';
    btn.innerHTML = '<i class="fa-solid fa-circle-question"></i> Rumors';
    btn.addEventListener('click', openRumorAdmin);
    wrapper.appendChild(btn);
}

onAuthStateChanged(auth, user => {
    ensureRumorAdminButton();
    // Helper to find your UID: open the site with ?myuid while logged in
    if (user && new URLSearchParams(window.location.search).has('myuid')) {
        prompt('Your Firebase UID (copy it):', user.uid);
    }
});

function rumorInputStyle() {
    return 'width: 100%; box-sizing: border-box; background: var(--bg-primary, #0b1322); border: 1px solid var(--border-color); color: var(--text-primary); font-size: 0.85rem; padding: 8px 10px; border-radius: 8px; outline: none;';
}

function buildRumorAdminModal() {
    let modal = document.getElementById('rumor-admin-modal');
    if (modal) return modal;
    const inp = rumorInputStyle();
    const lbl = 'font-size: 0.72rem; font-weight: 800; color: var(--text-secondary); text-transform: uppercase; letter-spacing: 0.4px; display: block; margin: 10px 0 4px;';
    modal = document.createElement('div');
    modal.id = 'rumor-admin-modal';
    modal.className = 'hidden';
    modal.style.cssText = 'position: fixed; inset: 0; z-index: 10000; background: rgba(0,0,0,0.65); display: flex; align-items: flex-start; justify-content: center; overflow-y: auto; padding: 4vh 12px;';
    modal.innerHTML = `
        <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 14px; width: 100%; max-width: 560px; padding: 1.2rem 1.3rem; box-shadow: 0 20px 50px rgba(0,0,0,0.5);">
            <div style="display: flex; justify-content: space-between; align-items: center;">
                <h3 style="margin: 0; font-size: 1.1rem; color: var(--text-primary);"><i class="fa-solid fa-circle-question" style="color: #facc15;"></i> <span id="rumor-form-title">New rumor</span></h3>
                <button type="button" id="rumor-close" style="background: none; border: none; color: var(--text-secondary); font-size: 1.2rem; cursor: pointer;"><i class="fa-solid fa-xmark"></i></button>
            </div>

            <div style="display: flex; gap: 6px; margin-top: 12px; background: var(--bg-primary, #0b1322); padding: 4px; border-radius: 8px;">
                <button type="button" class="rumor-mode-btn" data-mode="existing" style="flex: 1; border: none; padding: 7px; border-radius: 6px; font-weight: 700; cursor: pointer;">Existing event</button>
                <button type="button" class="rumor-mode-btn" data-mode="new" style="flex: 1; border: none; padding: 7px; border-radius: 6px; font-weight: 700; cursor: pointer;">New event</button>
            </div>

            <div id="rumor-existing-fields">
                <label style="${lbl}">Event</label>
                <select id="rumor-event-select" style="${inp}"></select>
            </div>

            <div id="rumor-new-fields">
                <label style="${lbl}">Type</label>
                <select id="rumor-category" style="${inp}">${RUMOR_EVENT_TYPES.map(t => `<option>${t}</option>`).join('')}</select>
                <label style="${lbl}">Title (optional)</label>
                <input id="rumor-title" style="${inp}" placeholder="e.g. Hatch Day (defaults to the type)">
                <div style="display: flex; gap: 8px;">
                    <div style="flex: 1;"><label style="${lbl}">Start (local time)</label><input id="rumor-start" type="datetime-local" style="${inp}"></div>
                    <div style="flex: 1;"><label style="${lbl}">End (local time)</label><input id="rumor-end" type="datetime-local" style="${inp}"></div>
                </div>
                <label style="${lbl}">Banner image URL (optional)</label>
                <input id="rumor-banner" style="${inp}" placeholder="https://...">
            </div>

            <label style="${lbl}">Pokémon</label>
            <div style="display: flex; gap: 6px;">
                <input id="rumor-poke-input" list="rumor-poke-list" style="${inp} flex: 2;" placeholder="Search name...">
                <input id="rumor-form-input" style="${inp} flex: 1;" placeholder="Form (optional)" list="rumor-form-list">
                <select id="rumor-day-input" style="${inp} flex: 1; display: none;"></select>
                <button type="button" id="rumor-poke-add" style="border: none; background: var(--accent-color); color: #0b1322; font-weight: 800; padding: 0 14px; border-radius: 8px; cursor: pointer;">Add</button>
            </div>
            <datalist id="rumor-poke-list"></datalist>
            <datalist id="rumor-form-list">${RUMOR_FORM_SUGGESTIONS.map(f => `<option value="${f}">`).join('')}</datalist>
            <div id="rumor-poke-chips" style="display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px;"></div>

            <div style="display: flex; gap: 8px;">
                <div style="flex: 1;">
                    <label style="${lbl}">Tag</label>
                    <select id="rumor-tag" style="${inp}">
                        <option value="rumor">Rumor</option>
                        <option value="datamined">Datamined</option>
                        <option value="confirmed">Confirmed (no badge)</option>
                    </select>
                </div>
                <div style="flex: 2;">
                    <label style="${lbl}">Source link (optional)</label>
                    <input id="rumor-source" style="${inp}" placeholder="https://...">
                </div>
            </div>

            <div id="rumor-msg" style="font-size: 0.8rem; margin-top: 10px; min-height: 1em;"></div>
            <div style="display: flex; gap: 8px; justify-content: flex-end; margin-top: 6px;">
                <button type="button" id="rumor-reset" style="background: none; border: 1px solid var(--border-color); color: var(--text-secondary); font-weight: 700; padding: 8px 14px; border-radius: 8px; cursor: pointer;">Clear</button>
                <button type="button" id="rumor-save" style="border: none; background: var(--accent-color); color: #0b1322; font-weight: 800; padding: 8px 18px; border-radius: 8px; cursor: pointer;"><i class="fa-solid fa-floppy-disk"></i> Save</button>
            </div>

            <hr style="border: none; border-top: 1px solid var(--border-color); margin: 16px 0 10px;">
            <span style="${lbl} margin-top: 0;">Current rumors</span>
            <div id="rumor-list" style="display: flex; flex-direction: column; gap: 8px;"></div>
        </div>
    `;
    document.body.appendChild(modal);

    modal.addEventListener('click', e => { if (e.target === modal) modal.classList.add('hidden'); });
    modal.querySelector('#rumor-close').addEventListener('click', () => modal.classList.add('hidden'));
    modal.querySelectorAll('.rumor-mode-btn').forEach(b => b.addEventListener('click', () => setRumorMode(b.dataset.mode)));
    modal.querySelector('#rumor-poke-add').addEventListener('click', addRumorDraftPokemon);
    modal.querySelector('#rumor-poke-input').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addRumorDraftPokemon(); } });
    modal.querySelector('#rumor-form-input').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addRumorDraftPokemon(); } });
    modal.querySelector('#rumor-reset').addEventListener('click', resetRumorForm);
    ['rumor-event-select', 'rumor-start', 'rumor-end'].forEach(id => modal.querySelector('#' + id).addEventListener('change', refreshRumorDayOptions));
    modal.querySelector('#rumor-save').addEventListener('click', saveRumor);
    return modal;
}

let rumorMode = 'existing';
function setRumorMode(mode) {
    rumorMode = mode;
    const modal = document.getElementById('rumor-admin-modal');
    modal.querySelectorAll('.rumor-mode-btn').forEach(b => {
        const on = b.dataset.mode === mode;
        b.style.background = on ? 'var(--accent-color)' : 'transparent';
        b.style.color = on ? '#0b1322' : 'var(--text-secondary)';
    });
    modal.querySelector('#rumor-existing-fields').style.display = mode === 'existing' ? 'block' : 'none';
    modal.querySelector('#rumor-new-fields').style.display = mode === 'new' ? 'block' : 'none';
    refreshRumorDayOptions();
}

function fillRumorEventSelect(selectedKey) {
    const sel = document.getElementById('rumor-event-select');
    const now = Date.now();
    const upcoming = (scrapedEvents || []).filter(ev => {
        const end = isTbaDate(ev.end) ? null : new Date(ev.end).getTime();
        return end === null || end >= now || ev.key === selectedKey;
    });
    sel.innerHTML = upcoming.map(ev => {
        const d = isTbaDate(ev.start) ? 'TBA' : new Date(ev.start).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
        return `<option value="${escapeRumorHtml(ev.key)}">${escapeRumorHtml(d)} · ${escapeRumorHtml(ev.title)}</option>`;
    }).join('') || '<option value="">No upcoming events</option>';
    if (selectedKey) sel.value = selectedKey;
}

function currentRumorDayOptions() {
    if (rumorMode === 'existing') {
        const ev = scrapedEvents.find(e => e.key === document.getElementById('rumor-event-select').value);
        return ev ? eventDayOptions(ev.start, ev.end) : [];
    }
    return eventDayOptions(document.getElementById('rumor-start').value, document.getElementById('rumor-end').value);
}

function refreshRumorDayOptions() {
    const sel = document.getElementById('rumor-day-input');
    if (!sel) return;
    const opts = currentRumorDayOptions();
    const prev = sel.value;
    sel.innerHTML = '<option value="0">All days</option>' + opts.map(o => `<option value="${o.idx}">${escapeRumorHtml(o.label)}</option>`).join('');
    sel.style.display = opts.length ? 'block' : 'none';
    sel.value = opts.some(o => String(o.idx) === prev) ? prev : '0';
}

function renderRumorChips() {
    const box = document.getElementById('rumor-poke-chips');
    const chipHtml = rumorDraftPokemon.map((p, i) => {
        const m = pokemonDatabase.find(x => String(x.id) === String(p.id));
        const name = m ? m.name : `#${p.id}`;
        const img = m ? (p.form ? rumorFormImage(p.form, m, false) : getActivePokemonImageUrl(m, false)) : '';
        return `<span style="display: inline-flex; align-items: center; gap: 4px; background: var(--bg-primary, #0b1322); border: 1px solid var(--border-color); border-radius: 20px; padding: 2px 8px 2px 2px; font-size: 0.8rem; color: var(--text-primary);">
            <img src="${img}" style="width: 26px; height: 26px; object-fit: contain;" onerror="this.style.display='none'">
            ${escapeRumorHtml(name)}${p.form ? ` <em style="color: var(--text-secondary);">(${escapeRumorHtml(p.form)})</em>` : ''}
            <button type="button" data-i="${i}" class="rumor-chip-x" style="background: none; border: none; color: #f87171; cursor: pointer; padding: 0 2px;"><i class="fa-solid fa-xmark"></i></button>
        </span>`;
    });
    if (rumorDraftPokemon.some(p => p.day)) {
        const opts = currentRumorDayOptions();
        const groups = [...new Set(rumorDraftPokemon.map(p => p.day || 0))].sort((a, b) => a - b);
        box.innerHTML = groups.map(g => {
            const opt = opts.find(o => o.idx === g);
            const label = g === 0 ? 'All days' : (opt ? opt.label : `Day ${g}`);
            const chips = rumorDraftPokemon.map((p, i) => (p.day || 0) === g ? chipHtml[i] : '').join('');
            return `<div style="width: 100%;"><span style="font-size: 0.68rem; font-weight: 800; color: var(--accent-color); text-transform: uppercase;">${escapeRumorHtml(label)}</span><div style="display: flex; flex-wrap: wrap; gap: 6px; margin-top: 4px;">${chips}</div></div>`;
        }).join('');
    } else {
        box.innerHTML = chipHtml.join('');
    }
    box.querySelectorAll('.rumor-chip-x').forEach(b => b.addEventListener('click', () => {
        rumorDraftPokemon.splice(Number(b.dataset.i), 1);
        renderRumorChips();
    }));
}

function addRumorDraftPokemon() {
    const input = document.getElementById('rumor-poke-input');
    const formInput = document.getElementById('rumor-form-input');
    const q = input.value.trim().toLowerCase();
    if (!q) return;
    const m = pokemonDatabase.find(p => p.name && p.name.toLowerCase() === q)
        || pokemonDatabase.find(p => p.name && p.name.toLowerCase().startsWith(q));
    if (!m) { setRumorMsg(`Pokémon "${input.value}" not found`, true); return; }
    const form = formInput.value.trim();
    const daySel = document.getElementById('rumor-day-input');
    const day = daySel && daySel.style.display !== 'none' ? Number(daySel.value) || 0 : 0;
    if (!rumorDraftPokemon.some(p => String(p.id) === String(m.id) && (p.form || '') === form && (p.day || 0) === day)) {
        rumorDraftPokemon.push({ id: Number(m.id), form, day });
    }
    input.value = '';
    formInput.value = '';
    setRumorMsg('');
    renderRumorChips();
    input.focus();
}

function setRumorMsg(text, isError) {
    const el = document.getElementById('rumor-msg');
    if (!el) return;
    el.textContent = text;
    el.style.color = isError ? '#f87171' : '#34d399';
}

function toLocalInputValue(str) {
    // Stored as "YYYY-MM-DDTHH:mm:00" (no offset = viewer's local time, like LeekDuck local events)
    return str ? String(str).slice(0, 16) : '';
}

function resetRumorForm() {
    rumorEditingId = null;
    rumorDraftPokemon = [];
    document.getElementById('rumor-form-title').textContent = 'New rumor';
    ['rumor-title', 'rumor-start', 'rumor-end', 'rumor-banner', 'rumor-source', 'rumor-poke-input', 'rumor-form-input'].forEach(id => { document.getElementById(id).value = ''; });
    document.getElementById('rumor-tag').value = 'rumor';
    document.getElementById('rumor-category').value = RUMOR_EVENT_TYPES[0];
    fillRumorEventSelect(null);
    setRumorMode('existing');
    renderRumorChips();
    setRumorMsg('');
}

function loadRumorIntoForm(r) {
    resetRumorForm();
    rumorEditingId = r.id;
    document.getElementById('rumor-form-title').textContent = 'Edit rumor';
    rumorDraftPokemon = (r.pokemon || []).map(p => ({ id: Number(p.id), form: p.form || '', day: Number(p.day) || 0 }));
    document.getElementById('rumor-tag').value = r.tag || 'rumor';
    document.getElementById('rumor-source').value = r.source || '';
    if (r.eventKey) {
        setRumorMode('existing');
        fillRumorEventSelect(r.eventKey);
    } else {
        setRumorMode('new');
        document.getElementById('rumor-category').value = RUMOR_EVENT_TYPES.includes(r.category) ? r.category : 'Event';
        document.getElementById('rumor-title').value = r.title || '';
        document.getElementById('rumor-start').value = toLocalInputValue(r.start);
        document.getElementById('rumor-end').value = toLocalInputValue(r.end);
        document.getElementById('rumor-banner').value = r.banner || '';
    }
    renderRumorChips();
    refreshRumorDayOptions();
    document.getElementById('rumor-admin-modal').firstElementChild.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function saveRumor() {
    if (!isRumorAdmin()) { setRumorMsg('Not allowed', true); return; }
    const tag = document.getElementById('rumor-tag').value;
    const data = {
        pokemon: rumorDraftPokemon.map(p => ({ id: p.id, form: p.form || '', day: p.day || 0 })),
        tag,
        source: document.getElementById('rumor-source').value.trim(),
        updatedAt: new Date().toISOString()
    };
    if (rumorMode === 'existing') {
        const key = document.getElementById('rumor-event-select').value;
        if (!key) { setRumorMsg('Pick an event', true); return; }
        if (!data.pokemon.length) { setRumorMsg('Add at least one Pokémon', true); return; }
        const ev = scrapedEvents.find(e => e.key === key);
        Object.assign(data, { eventKey: key, title: ev ? ev.title : '', category: ev ? ev.category : '', start: ev ? (ev.start || '') : '', end: ev ? (ev.end || '') : '', banner: '' });
    } else {
        const category = document.getElementById('rumor-category').value;
        const start = document.getElementById('rumor-start').value;
        const end = document.getElementById('rumor-end').value;
        if (!start) { setRumorMsg('Start date is required', true); return; }
        if (end && end < start) { setRumorMsg('End is before start', true); return; }
        Object.assign(data, {
            eventKey: null,
            category,
            title: document.getElementById('rumor-title').value.trim() || category,
            start: start + ':00',
            end: (end || start) + ':00',
            banner: document.getElementById('rumor-banner').value.trim()
        });
    }
    const btn = document.getElementById('rumor-save');
    btn.disabled = true;
    try {
        const ref = rumorEditingId ? doc(db, 'event_rumors', rumorEditingId) : doc(collection(db, 'event_rumors'));
        await setDoc(ref, data);
        resetRumorForm();
        setRumorMsg('Saved!');
    } catch (e) {
        console.error('Save rumor failed:', e);
        setRumorMsg('Save failed: ' + (e.code || e.message), true);
    } finally {
        btn.disabled = false;
    }
}

function renderRumorAdminList() {
    const list = document.getElementById('rumor-list');
    if (!list) return;
    const rows = [...eventRumors].sort((a, b) => String(a.start || '').localeCompare(String(b.start || '')));
    if (!rows.length) { list.innerHTML = '<span style="font-size: 0.8rem; color: var(--text-secondary);">None yet.</span>'; return; }
    const now = Date.now();
    list.innerHTML = rows.map(r => {
        const names = (r.pokemon || []).map(p => {
            const m = pokemonDatabase.find(x => String(x.id) === String(p.id));
            return escapeRumorHtml((m ? m.name : '#' + p.id) + (p.form ? ` (${p.form})` : '') + (p.day ? ` - D${p.day}` : ''));
        }).join(', ') || '<em>no Pokémon</em>';
        const orphan = r.eventKey && !scrapedEvents.some(e => e.key === r.eventKey);
        const ended = r.end && !isTbaDate(r.end) && new Date(r.end).getTime() < now;
        const d = r.start && !isTbaDate(r.start) ? new Date(r.start).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : 'TBA';
        const badge = r.tag === 'confirmed' ? '<span style="font-size: 0.6rem; font-weight: 800; color: #34d399;">CONFIRMED</span>' : rumorBadgeHtml(r.tag || 'rumor', true);
        return `<div style="display: flex; align-items: center; gap: 8px; background: var(--bg-primary, #0b1322); border: 1px solid var(--border-color); border-radius: 8px; padding: 8px 10px; ${ended || orphan ? 'opacity: 0.55;' : ''}">
            <div style="flex: 1; min-width: 0;">
                <div style="font-size: 0.82rem; font-weight: 700; color: var(--text-primary); display: flex; gap: 6px; align-items: center; flex-wrap: wrap;">
                    ${escapeRumorHtml(d)} · ${escapeRumorHtml(r.title || r.category || 'Event')} ${badge}
                    ${r.eventKey ? '' : '<span style="font-size: 0.6rem; color: var(--text-secondary);">(new event)</span>'}
                    ${ended ? '<span style="font-size: 0.6rem; color: var(--text-secondary);">(ended)</span>' : ''}
                    ${orphan ? '<span style="font-size: 0.6rem; color: #f87171;">(event no longer listed)</span>' : ''}
                </div>
                <div style="font-size: 0.75rem; color: var(--text-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${names}</div>
            </div>
            <button type="button" data-act="edit" data-id="${escapeRumorHtml(r.id)}" title="Edit" style="background: none; border: none; color: var(--text-secondary); cursor: pointer;"><i class="fa-solid fa-pen"></i></button>
            ${r.tag !== 'confirmed' ? `<button type="button" data-act="confirm" data-id="${escapeRumorHtml(r.id)}" title="Mark as confirmed (removes the badge)" style="background: none; border: none; color: #34d399; cursor: pointer;"><i class="fa-solid fa-check"></i></button>` : ''}
            <button type="button" data-act="delete" data-id="${escapeRumorHtml(r.id)}" title="Delete" style="background: none; border: none; color: #f87171; cursor: pointer;"><i class="fa-solid fa-trash"></i></button>
        </div>`;
    }).join('');
    list.querySelectorAll('button[data-act]').forEach(b => b.addEventListener('click', async () => {
        const r = eventRumors.find(x => x.id === b.dataset.id);
        if (!r) return;
        try {
            if (b.dataset.act === 'edit') loadRumorIntoForm(r);
            else if (b.dataset.act === 'confirm') await setDoc(doc(db, 'event_rumors', r.id), { tag: 'confirmed', updatedAt: new Date().toISOString() }, { merge: true });
            else if (b.dataset.act === 'delete' && confirm(`Delete rumor "${r.title || r.category}"?`)) await deleteDoc(doc(db, 'event_rumors', r.id));
        } catch (e) {
            console.error('Rumor action failed:', e);
            setRumorMsg('Action failed: ' + (e.code || e.message), true);
        }
    }));
}

function openRumorAdmin() {
    if (!isRumorAdmin()) return;
    const modal = buildRumorAdminModal();
    document.getElementById('rumor-poke-list').innerHTML = pokemonDatabase
        .filter(p => p.name).map(p => `<option value="${escapeRumorHtml(p.name)}">`).join('');
    resetRumorForm();
    renderRumorAdminList();
    modal.classList.remove('hidden');
}
