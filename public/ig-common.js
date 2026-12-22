// Shared code of the infographic posters (public/*-infographic.html)
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' }[c]));
const Q = new URLSearchParams(location.search);
const EMBEDDED = !!Q.get('embed');
let EST = {}; // the site's counter filters (legendary / shadow / mega)

function footCredit(){ try { return localStorage.getItem('ig_foot') || '@LazySan'; } catch { return '@LazySan'; } }

// small colour helpers (hex <-> hsl)
function hexToHsl(hex){
  const n = parseInt(String(hex).replace('#', ''), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}
function hslHex(h, s, l){
  const f = n => { const k = (n + h * 12) % 12, a = s * Math.min(l, 1 - l); return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); };
  return '#' + f(0) + f(8) + f(4);
}
const vivid = (hex, l = .42) => { const [h, s] = hexToHsl(hex); return hslHex(h, Math.max(s, .62), l); };
const pastel = hex => { const [h, s] = hexToHsl(hex); return hslHex(h, Math.max(s, .75), .8); };

// two strongest hues of the banner (it is inlined as a data URL, so the canvas can read it)
async function bannerPalette(dataUrl){
  if (!dataUrl) return null;
  try {
    const img = new Image(); img.src = dataUrl; await img.decode();
    const W = 64, H = 36, c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0, W, H);
    const px = g.getImageData(0, 0, W, H).data, bins = Array.from({ length: 12 }, () => ({ w: 0, h: 0, s: 0 }));
    for (let i = 0; i < px.length; i += 4) {
      const hex = '#' + [px[i], px[i + 1], px[i + 2]].map(v => v.toString(16).padStart(2, '0')).join('');
      const [h, s, l] = hexToHsl(hex);
      if (s < .3 || l < .18 || l > .82) continue;
      const w = s * (1 - Math.abs(l - .5) * 1.6), b = bins[Math.floor(h * 12) % 12];
      b.w += w; b.h += h * w; b.s += s * w;
    }
    const top = bins.map((b, i) => ({ ...b, i })).filter(b => b.w > 0).sort((a, b) => b.w - a.w);
    if (!top.length || top[0].w < 4) return null;
    const a = top[0], b2 = top.find(b => Math.min(Math.abs(b.i - a.i), 12 - Math.abs(b.i - a.i)) >= 2 && b.w > a.w * .15);
    const hA = a.h / a.w, hB = b2 ? b2.h / b2.w : (hA + .1) % 1;
    return { h1: hslHex(hA, .68, .42), h2: hslHex(hB, .66, .44), ac: hslHex(hA, .85, .8) };
  } catch { return null; }
}

// repeating SVG tile with the theme's motif
const MOTIF = {
  snow:   c => `<g stroke="${c}" stroke-width="2.4" stroke-linecap="round" fill="none"><path d="M0-13V13M-11.3-6.5 11.3 6.5M-11.3 6.5 11.3-6.5M0-13l-3.5-3.5M0-13l3.5-3.5M0 13l-3.5 3.5M0 13l3.5 3.5"/></g>`,
  stars:  c => `<path fill="${c}" d="M0-13C1.6-3.2 3.2-1.6 13 0 3.2 1.6 1.6 3.2 0 13-1.6 3.2-3.2 1.6-13 0-3.2-1.6-1.6-3.2 0-13Z"/>`,
  leaves: c => `<path fill="${c}" d="M0-13C9-6 9 6 0 13-9 6-9-6 0-13Z"/><path stroke="#000" stroke-opacity=".35" stroke-width="1.4" d="M0-11V11"/>`,
  flames: c => `<path fill="${c}" d="M0-14C6-6 10 1 7 8 5 12-5 12-7 8-10 1-4-3 0-14Z"/>`,
  drops:  c => `<path fill="${c}" d="M0-13C5-5 8 0 8 4A8 8 0 0 1-8 4C-8 0-5-5 0-13Z"/>`,
  bolts:  c => `<path fill="${c}" d="M3-14-7 2H0L-3 14 8-3H1Z"/>`,
  hearts: c => `<path fill="${c}" d="M0 11C-13 2-11-10-3-9-1-9 0-7 0-6 0-7 1-9 3-9 11-10 13 2 0 11Z"/>`,
  bubbles:c => `<circle r="8" fill="none" stroke="${c}" stroke-width="2.4"/><circle r="2.2" cx="-3" cy="-3" fill="${c}"/>`,
  bats:   c => `<path fill="${c}" d="M0-3C2-6 4-6 5-4 8-7 12-6 15-2 11-3 9-1 9 2 7 0 5 0 4 2 3 0 1 0 0 3-1 0-3 0-4 2-5 0-7 0-9 2-9-1-11-3-15-2-12-6-8-7-5-4-4-6-2-6 0-3Z"/>`,
  confetti: (c, i, pal) => `<rect x="-5" y="-9" width="10" height="18" rx="2" fill="${pal[i % pal.length]}"/>`,
};
const SPOTS = [[38,46,1.5,15],[160,30,.9,-20],[250,118,1.25,40],[98,140,.8,0],[30,228,1.15,-35],[178,214,1.6,10],[262,262,.75,60],[120,282,.95,-50],[214,58,.7,75]];
function decorUrl(th, opacity = 1){
  const m = MOTIF[th.decor] || MOTIF.stars, pal = [th.ac, th.h1, th.h2];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" opacity="${opacity}">${SPOTS.map(([x, y, k, r], i) =>
    `<g transform="translate(${x} ${y}) rotate(${r}) scale(${k})">${m(th.ac, i, pal)}</g>`).join('')}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
const TYPE_COLORS = { normal:'#a8a77a', fire:'#ee8130', water:'#6390f0', electric:'#f7d02c', grass:'#7ac74c', ice:'#96d9d6', fighting:'#c22e28', poison:'#a33ea1', ground:'#e2bf65', flying:'#a98ff3', psychic:'#f95587', bug:'#a6b91a', rock:'#b6a136', ghost:'#735797', dragon:'#6f35fc', dark:'#705746', steel:'#b7b7ce', fairy:'#d685ad' };
const tcol = t => TYPE_COLORS[String(t || '').toLowerCase()] || '#8b93a7';
const GO_CHART = { normal:{se:[],nve:['rock','steel'],ne:['ghost']}, fire:{se:['grass','ice','bug','steel'],nve:['fire','water','rock','dragon']},
  water:{se:['fire','ground','rock'],nve:['water','grass','dragon']}, electric:{se:['water','flying'],nve:['electric','grass','dragon'],ne:['ground']},
  grass:{se:['water','ground','rock'],nve:['fire','grass','poison','flying','bug','dragon','steel']}, ice:{se:['grass','ground','flying','dragon'],nve:['fire','water','ice','steel']},
  fighting:{se:['normal','ice','rock','dark','steel'],nve:['poison','flying','psychic','bug','fairy'],ne:['ghost']}, poison:{se:['grass','fairy'],nve:['poison','ground','rock','ghost'],ne:['steel']},
  ground:{se:['fire','electric','poison','rock','steel'],nve:['grass','bug'],ne:['flying']}, flying:{se:['grass','fighting','bug'],nve:['electric','rock','steel']},
  psychic:{se:['fighting','poison'],nve:['psychic','steel'],ne:['dark']}, bug:{se:['grass','psychic','dark'],nve:['fire','fighting','poison','flying','ghost','steel','fairy']},
  rock:{se:['fire','ice','flying','bug'],nve:['fighting','ground','steel']}, ghost:{se:['psychic','ghost'],nve:['dark'],ne:['normal']},
  dragon:{se:['dragon'],nve:['steel'],ne:['fairy']}, dark:{se:['psychic','ghost'],nve:['fighting','dark','fairy']},
  steel:{se:['ice','rock','fairy'],nve:['fire','water','electric','steel']}, fairy:{se:['fighting','dragon','dark'],nve:['fire','poison','steel']} };
function weakTo(def){
  return Object.keys(GO_CHART).map(a => { let m = 1; const c = GO_CHART[a];
    (def || []).forEach(d => { if (c.se.includes(d)) m *= 1.6; else if (c.nve.includes(d)) m *= 0.625; else if (c.ne && c.ne.includes(d)) m *= 0.39; });
    return { t: a, m }; }).filter(x => x.m > 1.01).sort((a, b) => b.m - a.m);
}
const TYPE_ICON = t => `https://raw.githubusercontent.com/PokeMiners/pogo_assets/master/Images/Types/POKEMON_TYPE_${String(t).toUpperCase()}.png`;
const TYPE_WX = { grass:'sunny', ground:'sunny', fire:'sunny', water:'rainy', electric:'rainy', bug:'rainy', normal:'partly cloudy', rock:'partly cloudy',
  fairy:'cloudy', fighting:'cloudy', poison:'cloudy', dragon:'windy', flying:'windy', psychic:'windy', ice:'snow', steel:'snow', dark:'fog', ghost:'fog' };
const WX_ICON = { sunny: 'sunny', clear: 'sunny', rainy: 'rain', 'partly cloudy': 'partlycloudy_day', cloudy: 'cloudy', windy: 'windy', snow: 'snow', fog: 'fog' };
const WX_URL = w => `https://raw.githubusercontent.com/PokeMiners/pogo_assets/master/Images/Weather/weatherIcon_small_${WX_ICON[w]}.png`;
const wxOf = types => [...new Set((types || []).map(t => TYPE_WX[t]).filter(Boolean))];
const ICONS = {};
const icon = (url, alt) => ICONS[url] ? `<img src="${ICONS[url]}" alt="${esc(alt)}">` : '';
const typesHTML = ts => [...new Set(ts || [])].map(t => icon(TYPE_ICON(t), t)).join('');
const weakHTML = (ts, n) => weakTo(ts).slice(0, n).map(w => `<span>${icon(TYPE_ICON(w.t), w.t)}${w.m > 2 ? '<em>×2</em>' : ''}</span>`).join('');

// ---------- Images inlined as data URLs (so the PNG export can read them) ----------
const imgCache = new Map();
function toDataUrl(url){
  if (!url) return Promise.resolve(null);
  if (!imgCache.has(url)) imgCache.set(url, (async () => {
    const tryFetch = async u => {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 12000);
      try {
        const res = await fetch(u, { signal: ctl.signal });
        if (!res.ok) return null;
        const blob = await res.blob();
        if (!blob.type.startsWith('image/')) return null;
        return await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
      } catch { return null; } finally { clearTimeout(t); }
    };
    return await tryFetch(url) || await tryFetch('https://images.weserv.nl/?url=' + encodeURIComponent(url.replace(/^https?:\/\//, '')) + '&w=600&output=png');
  })());
  return imgCache.get(url);
}
// ---------- Raid data (CP, boosted CP, weather, trainers) from the site's scraped raids ----------
const RAID_FILES = ['https://raw.githubusercontent.com/TSGouveia/san-pogodex/data/files/raids.min.json', 'https://cdn.jsdelivr.net/gh/TSGouveia/san-pogodex@data/files/raids.min.json'];
const raidKey = n => String(n || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ')
  .filter(w => w && !['shadow', 'incarnate', 'forme', 'form', 'super', 'normal'].includes(w)).sort().join(' ');
function estFor(x){
  const f = EST || {};
  const exact = x.estimators && x.estimators[`${f.mega ? 1 : 0}${f.shadow ? 1 : 0}${f.legendary ? 1 : 0}`];
  const v = Number(exact != null ? exact : x.estimator);
  return v > 0 ? v : null;
}
async function raidInfo(){
  for (const u of RAID_FILES) {
    try {
      const r = await fetch(u + '?t=' + Math.floor(Date.now() / 600000)); if (!r.ok) continue;
      const d = await r.json();
      const list = Array.isArray(d) ? d : [...(d.current || []), ...(d.schedule || [])];
      const map = new Map();
      list.forEach(x => { const k = raidKey(x.name); if (!map.has(k) && x.combatPower) map.set(k, {
        cp: x.combatPower.normal && x.combatPower.normal.max, boosted: x.combatPower.boosted && x.combatPower.boosted.max, est: estFor(x), shiny: x.canBeShiny }); });
      (d.calendar || []).forEach(x => { const k = raidKey(x.name); const est = estFor(x); if (!est) return;
        const cur = map.get(k); if (!cur) map.set(k, { cp: null, boosted: null, est }); else if (!cur.est) cur.est = est; });
      return map;
    } catch {}
  }
  return new Map();
}
const PL_COL = { EASY:'#22c55e', TIGHT:'#eab308', HARD:'#f97316', EXTREME:'#ef4444' };
function playersHTML(est){
  if (!est) return '';
  const st = n => { const r = est / n; return r <= 2 / 3 ? 'EASY' : r <= 1 ? 'TIGHT' : r <= 1.5 ? 'HARD' : 'EXTREME'; };
  return `<div class="pl">${[1, 2, 3, 4, 5, 6].map(n => `<span style="--pc:${PL_COL[st(n)]}">${n === 6 ? '6+' : n}</span>`).join('')}</div>`;
}
const tys = (ts, s) => `<span class="tys"${s ? ` style="--s:${s}px"` : ''}>${typesHTML(ts)}</span>`;
const wx = ts => wxOf(ts).map(w => icon(WX_URL(w), w)).join('');
const num = (label, v, cls = '') => `<div class="num ${cls}"><small>${label}</small><b><i>CP</i>${v}</b></div>`;
// ---------- Export ----------
let fontCSS = null;
async function getFontCSS(){
  if (fontCSS) return fontCSS;
  const link = document.querySelector('link[href*="fonts.googleapis.com/css2"]');
  let css = await (await fetch(link.href)).text();
  const urls = [...new Set([...css.matchAll(/url\((https:[^)]+)\)/g)].map(m => m[1]))];
  const toData = async u => { const blob = await (await fetch(u)).blob(); return new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); }); };
  const datas = await Promise.all(urls.map(toData));
  urls.forEach((u, i) => { css = css.split(u).join(datas[i]); });
  return fontCSS = css;
}
// Every poster is 9:16. It is laid out at the width where its content fills that shape, then scaled to 1080x1920:
// little content = narrower (bigger on the image) with large art, a lot = wider with more columns (@container rules).
// Header and footer keep their size (--k). Returns the layout width, a multiple of 9 so the height is whole.
function fitFrame(node){
  const set = W => { node.style.width = W + 'px'; node.style.setProperty('--k', W / 1080); return node.offsetHeight <= W / 9 * 16; };
  node.classList.remove('fit', 'tall'); node.style.height = 'auto';
  set(1080);
  const tall = node.offsetHeight < 1080 * 1.45;
  node.classList.toggle('tall', tall);
  let W = tall ? 900 : 999;
  while (!set(W) && W < 3600) W += 18;
  node.style.height = W / 9 * 16 + 'px';
  node.classList.add('fit');
  return W;
}
// JPEG: a poster is 4 to 14 MB as PNG and about 1 MB like this
async function makeImage(pixelRatio = 2){
  await document.fonts.ready;
  const node = $('poster'), W = fitFrame(node);
  if (typeof fitText === 'function') fitText(node);
  const opts = { quality: .93, pixelRatio, width: W, height: W / 9 * 16, canvasWidth: 1080, canvasHeight: 1920 };
  try { opts.fontEmbedCSS = await getFontCSS(); } catch {}
  await htmlToImage.toJpeg(node, opts).catch(() => {}); // the first pass only warms up fonts and images
  return htmlToImage.toJpeg(node, opts);
}

// type / weather icons as data URLs, for every type
function loadIcons(){
  const urls = new Set(Object.keys(TYPE_WX).flatMap(t => [TYPE_ICON(t), WX_URL(TYPE_WX[t])]));
  return Promise.all([...urls].map(u => toDataUrl(u).then(d => { if (d) ICONS[u] = d; })));
}
const loadArt = x => toDataUrl(x.img).then(async d => { x.data = d || (x.fallback ? await toDataUrl(x.fallback) : null); });
const CLOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9.5"/><path d="M12 6.5V12l3.5 2"/></svg>';

// Whole poster: look (th = {h1, h2, ac, rib, decor}), header, body and footer
async function paint(poster, th, { title, sub, when, glyph, label, body, scene = '' }){
  ['h1', 'h2', 'ac', 'rib'].forEach(k => { if (th[k]) poster.style.setProperty('--' + k, th[k]); });
  poster.innerHTML = `
    ${scene}<div class="decor"></div><div class="frame"></div>
    <div class="hd"><div class="hd-t"><div class="title">${esc(title)}</div><div class="subt">${esc(sub)}</div><div class="when">${CLOCK}<span>${esc(when)}</span></div></div>
      <div class="kind"><div class="gl">${glyph}</div><div class="kl">${esc(label)}</div></div></div>
    ${body}<div class="grow"></div>
    <div class="ft"><span>${esc(footCredit())}</span><b>San<i>Dex</i></b></div>`;
  poster.querySelector('.decor').style.backgroundImage = decorUrl({ ...th, ac: '#ffffff' });
  await Promise.all([...poster.querySelectorAll('img')].map(i => i.decode ? i.decode().catch(() => {}) : null));
}
function fitTitle(root){ // one line when it fits at a good size, otherwise two balanced lines
  const t = root.querySelector('.title');
  t.style.whiteSpace = 'nowrap';
  let px = 60;
  while (px > 43 && t.scrollWidth > t.clientWidth) t.style.fontSize = --px + 'px';
  if (t.scrollWidth > t.clientWidth) { t.style.whiteSpace = ''; t.style.fontSize = (t.textContent.length > 60 ? 38 : 48) + 'px'; }
}
function shrink(root, sel){ // text that would overflow its box, down to 55% of its size
  root.querySelectorAll(sel).forEach(el => {
    const base = parseFloat(getComputedStyle(el).fontSize);
    for (let fs = base; el.scrollWidth > el.clientWidth + 1 && fs > base * .55; fs -= .5) el.style.fontSize = (fs - .5) + 'px';
  });
}

// ?embed=1 -> the site sends {source:'pogo-site', type, ...}; draw(data) renders it and returns the file name; we post back the image
function embed(type, draw){
  document.documentElement.classList.add('embed');
  const post = m => { try { parent.postMessage(Object.assign({ source: 'pogo-infographic' }, m), location.protocol === 'file:' || location.origin === 'null' ? '*' : location.origin); } catch {} };
  window.addEventListener('message', async e => {
    if (e.source !== parent || !e.data || e.data.source !== 'pogo-site' || e.data.type !== type) return;
    EST = e.data.estFilters || {};
    try {
      post({ type: 'status', text: 'Loading Pokémon images…' });
      const name = await draw(e.data);
      post({ type: 'status', text: 'Rendering…' });
      post({ type: 'done', url: await makeImage(2), name });
    } catch (err) { post({ type: 'error', text: 'Export failed: ' + err.message }); }
  });
  post({ type: 'ready' });
}
