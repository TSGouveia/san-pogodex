// Pokédex screen recording -> caught / seen / never seen, by generation as in the san-dex.
// COPY of PoGo-Dex-Scanner/dexcore.js (the Node scanner it was built and tested with): change both.
//
// The video scrolls through the in-game Pokédex (Pokémon tab, regions in order). Each frame's grid is
// read: each cell's 4-digit number by OCR, and what sits above it: a sprite (caught), a flat blue
// silhouette (seen), nothing with the number in the middle of the cell (never seen). A number is kept
// only when its place fits the region's grid (each region starts in the left column), which drops most
// misreads; each Pokémon is seen in many frames and the majority decides. Nothing is in pixels: the
// layout is measured in the video, the rest is the game's own proportions in cell widths ("cw", the
// distance between two columns), the same on every phone the game scales its UI to.

// Frames read per second of video, from its length: each row must be read in several frames, and a
// short recording of the same dex was scrolled faster (6 fps lost rows above ~10 rows/s, 12 holds ~20).
export const fpsFor = duration => (duration < 30 ? 12 : 6);
export const OCR_WIDTH = 720;		// frames are shrunk to this width for reading the numbers
const UI = {
	rowPitch: 1.343,	// row height (used until the video shows two numbers a row apart)
	lift: 0.432,		// a never-seen Pokémon's number sits this much higher in its cell (middle of it)
	boxHalf: 0.40,		// sprite box: half its width,
	boxTop: 0.56,		//   its top above the number,
	boxBottom: 0.04,	//   its bottom above the number
	scrollEdge: 0.29,	// the scroll button floats over the last column from here right of its centre
	tabBar: 1.75,		// the tab bar and buttons cover the screen's bottom this high
	place: 0.14,		// how close a number must sit to where a caught / never-seen one would
	cellMargin: 0.40,	// a line this far left of the number, inside its cell, to find the cell's top
	middleTop: 0.80,
	minTop: 0.50,		// cell top found nearer than this: it was a sprite's edge	// cell top nearer than this above the number: the number is in the middle
};
const FLAT_CONC = 60;		// % of the darker pixels in one tone above which they are a flat silhouette
const SILHOUETTE_MIN = 3;	// % of darker pixels that makes a shape (silhouette or pale blue sprite)
const SPRITE_MIN = 0.3;		// % of non-background pixels above the number that means "has a sprite"
const WHITE_MAX = 25;		// % of pure white in a sprite box above which it is the header card, not a cell
const CARD_CONC = 90;		// darker pixels this flat: a silhouette or the header card over the box, never a sprite
const BIG_SHAPE = 30, FULL_BOX = 70, SHAPE_CONC = 75;	// darker pixels over this % of the box (under FULL_BOX: a big sprite fills it) and this flat: a silhouette
const SPRITE_SURE = 2.5;	// ... and that means it even where the number's place says otherwise or is unknown

// in-game Pokédex regions: the first number of each grid
export const REGION_START = [1, 152, 252, 387, 494, 650, 722, 808, 810, 899, 906];
// san-dex generations (app.js formatPokemon)
export const GENS = [
	{ gen: 1, name: 'Kanto', from: 1, to: 151 },
	{ gen: 2, name: 'Johto', from: 152, to: 251 },
	{ gen: 3, name: 'Hoenn', from: 252, to: 386 },
	{ gen: 4, name: 'Sinnoh', from: 387, to: 493 },
	{ gen: 5, name: 'Unova', from: 494, to: 649 },
	{ gen: 6, name: 'Kalos', from: 650, to: 721 },
	{ gen: 7, name: 'Alola', from: 722, to: 807 },
	{ gen: 8, name: 'Galar', from: 810, to: 898 },
	{ gen: 8.5, name: 'Hisui', from: 899, to: 905 },
	{ gen: 9, name: 'Paldea', from: 906, to: 1025 },
	{ gen: 99, name: 'Undiscovered', from: 808, to: 809 },
];
const regionStart = n => REGION_START.filter(s => s <= n).pop();
const regionSize = r0 => (REGION_START[REGION_START.indexOf(r0) + 1] ?? 1026) - r0;
const regionName = r0 => GENS.find(g => g.from === r0)?.name ?? `#${r0}`;
const median = a => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : null);
const keep = (arr, v) => { arr.push(v); if (arr.length > 200) arr.shift(); };

/** Darker shape in the box: % of pixels clearly darker than the cell's background, and how much of
 * them is one flat tone (a seen-only silhouette ~95%, a shaded sprite ~20%). */
function silhouette(d, W, x0, x1, y0, y1) {
	const lum = [];
	for (let y = Math.max(0, y0); y < y1; y += 2) {
		for (let x = Math.max(0, x0); x < Math.min(W, x1); x += 2) {
			const i = (y * W + x) * 4;
			lum.push(0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]);
		}
	}
	if (!lum.length) return { pct: 0, conc: 0, drop: 0 };
	// the background is the box's lighter tones (a big silhouette, e.g. Venusaur, can fill more than
	// half the box, so the median would be the silhouette itself)
	const bgTone = [...lum].sort((a, b) => a - b)[Math.floor(lum.length * 0.9)];
	const dark = lum.filter(v => v < bgTone - 18).sort((a, b) => a - b);
	const mid = dark.length ? dark[dark.length >> 1] : 0;
	const conc = dark.length ? (100 * dark.filter(v => Math.abs(v - mid) <= 6).length) / dark.length : 0;
	return { pct: (100 * dark.length) / lum.length, conc, drop: bgTone - mid };
}

const isCyan = (r, g, b) => g - r >= 20 && b >= g - 12 && 0.3 * r + 0.59 * g + 0.11 * b >= 120;

/** % of pixels in the box that are not the cell background's colour (or a seen-only silhouette, the
 * same hue); a real sprite has other colours or dark outlines even when it is the same hue.
 * bg: the cells' background colour measured in the frame. The normal Pokédex is cyan; the filtered
 * ones (shiny, lucky…) are other colours, e.g. gold. */
function spritePct(d, W, x0, x1, y0, y1, bg) {
	const cyan = !bg || isCyan(...bg);
	let bc = null;
	if (!cyan) {
		const l = (bg[0] + bg[1] + bg[2]) / 3, v = [bg[0] - l, bg[1] - l, bg[2] - l], m = Math.hypot(...v);
		bc = m > 8 ? v.map(x => x / m) : null;
	}
	let n = 0, tot = 0;
	for (let y = Math.max(0, y0); y < y1; y += 2) {
		for (let x = Math.max(0, x0); x < Math.min(W, x1); x += 2) {
			const i = (y * W + x) * 4, r = d[i], g = d[i + 1], b = d[i + 2];
			tot++;
			let back;
			if (cyan) back = isCyan(r, g, b);
			else {
				const l = (r + g + b) / 3, v = [r - l, g - l, b - l], m = Math.hypot(...v);
				const lum = 0.3 * r + 0.59 * g + 0.11 * b;
				back = lum >= 120 && (bc ? m > 8 && (v[0] * bc[0] + v[1] * bc[1] + v[2] * bc[2]) / m > 0.93
					: Math.abs(l - (bg[0] + bg[1] + bg[2]) / 3) < 25);
			}
			if (!back) n++;
		}
	}
	return tot ? (100 * n) / tot : 0;
}

/** % of pure white pixels in the box (the header card; sprites have little of it). */
function whitePct(d, W, x0, x1, y0, y1) {
	let n = 0, tot = 0;
	for (let y = Math.max(0, y0); y < y1; y += 3) for (let x = Math.max(0, x0); x < Math.min(W, x1); x += 3) {
		const i = (y * W + x) * 4; tot++;
		if (Math.min(d[i], d[i + 1], d[i + 2]) > 240) n++;
	}
	return tot ? (100 * n) / tot : 0;
}

/** The cells' background colour: median of small patches beside each number, inside its cell. */
function cellColour(d, W, H, raw, cw) {
	const ch = [[], [], []];
	for (const r of raw) for (const dx of [-0.38, 0.38]) {
		const x = Math.round(r.x + dx * cw), y = Math.round(r.y0 + 0.06 * cw);
		if (x < 0 || x >= W || y < 0 || y >= H) continue;
		const i = (y * W + x) * 4;
		for (let k = 0; k < 3; k++) ch[k].push(d[i + k]);
	}
	return ch[0].length >= 4 ? ch.map(median) : null;
}

/** Distance (in cw) from a number up to its cell's top edge, along a line in the cell's left margin:
 * ~0.58 when the number sits in the middle (never seen), ~1.04 when at the bottom. */
function cellTop(d, W, x, y0, cw) {
	x = Math.round(x);
	const at = y => d[(y * W + x) * 4];	// red: lowest in the cyan gap, highest on the white border
	const start = at(Math.round(y0 - 0.02 * cw));
	const step = Math.max(1, Math.round(cw / 125));
	for (let y = Math.round(y0 - 0.3 * cw); y > y0 - 1.3 * cw && y > 0; y -= step) {
		const v = at(y);
		if (!(v < start - 12 && v > start - 45)) continue;
		for (let k = -6; k <= 6; k++) if (at(y + k * step) > start + 12) return (y0 - y) / cw;
	}
	return null;
}

/** The white header pill ("caught / total") in the top fifth: white rows, the text rows, white again. */
function findPill(d, W, H) {
	const white = y => {
		let w = 0, n = 0;
		for (let x = Math.round(W * 0.25); x < W * 0.75; x += 4) { const i = (y * W + x) * 4; n++; if (Math.min(d[i], d[i + 1], d[i + 2]) > 200) w++; }
		return w / n;
	};
	let y = 0;
	const end = Math.round(H * 0.2);
	while (y < end) {
		while (y < end && white(y) < 0.95) y++;
		const a = y; while (y < end && white(y) >= 0.95) y++;
		const b = y; while (y < end && white(y) < 0.95 && white(y) > 0.3) y++;
		const c = y; while (y < end && white(y) >= 0.95) y++;
		if (b - a >= 3 && c - b >= 10 && y - c >= 3) return { y0: b - Math.round((b - a) / 2), y1: c + Math.round((y - c) / 2), bottom: y };
	}
	return null;
}

/** A coarse grey thumbnail (16 x 32) of a frame, to notice when the screen hasn't moved. */
function signature(d, W, H) {
	const out = [];
	for (let by = 0; by < 32; by++) for (let bx = 0; bx < 16; bx++) {
		let sum = 0, n = 0;
		for (let y = Math.floor(by * H / 32); y < (by + 1) * H / 32; y += 8) for (let x = Math.floor(bx * W / 16); x < (bx + 1) * W / 16; x += 8) { const i = (y * W + x) * 4; sum += d[i + 1]; n++; }
		out.push(sum / n);
	}
	return out;
}

/** Grey copy of the frame at OCR_WIDTH wide (OCR time grows with pixels). */
function shrink(d, W, H) {
	const f = Math.min(1, OCR_WIDTH / W), w = Math.round(W * f), h = Math.round(H * f);
	const out = new Uint8ClampedArray(w * h * 4);
	for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
		const i = (Math.floor(y / f) * W + Math.floor(x / f)) * 4, o = (y * w + x) * 4;
		out[o] = out[o + 1] = out[o + 2] = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8; out[o + 3] = 255;
	}
	return { data: out, width: w, height: h, f };
}

/**
 * One scan of one video. Feed frames in video order with frame(); readers may run in parallel.
 * ocr is an object with
 *   digits(image) -> Promise<[{ text, bbox: { x0, x1, y0, y1 } }]>	4-digit numbers anywhere (sparse text)
 *   line(image)   -> Promise<string>					one line of digits and '/'
 * where image = { data: RGBA Uint8ClampedArray, width, height }.
 */
export function createScan({ debug = [], log = () => {}, gaps = false } = {}) {
	// gaps: a filtered Pokédex (shiny, lucky, 100%…) lists only the Pokémon that can be that kind, so a
	// number's column can't be told from the number: it is taken from where the number is on screen.
	const layout = { cw: [], x0: [], pitch: [], headerBottom: [], pill: null };
	const votes = new Map();	// n -> { caught, seen, missing, blank }
	const headers = new Map();	// 'regionStart|caught|total' -> times read
	let lastSig = null, count = 0;

	function measureGridByPlace(raw, W) {
		const dx = [], dy = [];
		for (const a of raw) {
			let best = null;
			for (const b of raw) {
				const ddx = b.x - a.x;
				if (ddx > W * 0.1 && Math.abs(b.y0 - a.y0) < 0.5 * ddx && (best == null || ddx < best)) best = ddx;
			}
			if (best) dx.push(best);
		}
		const cwFrame = median(dx.filter(v => v < W * 0.4));
		if (cwFrame) keep(layout.cw, cwFrame);
		const cw = median(layout.cw) ?? cwFrame;
		if (!cw || raw.length < 2) return null;
		for (const a of raw) for (const b of raw) {
			const ddy = b.y0 - a.y0;
			if (Math.abs(b.x - a.x) < 0.15 * cw && ddy > cw && ddy < 2 * cw) dy.push(ddy);
		}
		const minX = Math.min(...raw.map(r => r.x));
		const x0Frame = median(raw.map(r => r.x - Math.round((r.x - minX) / cw) * cw));
		if (x0Frame != null && x0Frame < W * 0.27) keep(layout.x0, x0Frame);	// only when the left column is on screen
		const x0 = median(layout.x0);
		if (x0 == null) return null;
		const pitch = median(layout.pitch) ?? UI.rowPitch * cw;
		if (dy.length) keep(layout.pitch, median(dy));
		return { cw, x0, pitch };
	}
	const columnOf = (r, g) => gaps ? Math.round((r.x - g.x0) / g.cw) : (r.n - regionStart(r.n)) % 4;

	function measureGrid(raw, W) {
		if (gaps) return measureGridByPlace(raw, W);
		const byN = new Map(raw.map(r => [r.n, r]));
		const dx = [], dy = [];
		for (const r of raw) {
			const right = byN.get(r.n + 1), below = byN.get(r.n + 4);
			const col = (r.n - regionStart(r.n)) % 4;
			if (right && col < 3 && regionStart(r.n + 1) === regionStart(r.n) && Math.abs(right.y0 - r.y0) < (right.x - r.x) / 2) dx.push(right.x - r.x);
			if (below && regionStart(r.n + 4) === regionStart(r.n)) dy.push(below.y0 - r.y0);
		}
		const cwFrame = median(dx.filter(v => v > 0));
		if (cwFrame) keep(layout.cw, cwFrame);
		const cw = cwFrame ?? median(layout.cw);
		if (!cw) return null;
		const x0s = raw.map(r => r.x - ((r.n - regionStart(r.n)) % 4) * cw);
		const x0Frame = median(x0s);
		if (x0Frame != null && x0s.filter(v => Math.abs(v - x0Frame) < UI.place * cw).length >= 2) keep(layout.x0, x0Frame);
		const x0 = median(layout.x0) ?? x0Frame;
		const dyOk = dy.filter(v => v > cw && v < 2 * cw);
		if (dyOk.length) keep(layout.pitch, median(dyOk));
		const pitch = median(layout.pitch) ?? UI.rowPitch * cw;
		return { cw, x0, pitch };
	}

	async function readHeader(ocr, d, W, H) {
		const pill = layout.pill ?? findPill(d, W, H);
		if (!pill) return null;
		const cx0 = Math.round(W * 0.25), cx1 = Math.round(W * 0.75);
		const cw = cx1 - cx0, ch = pill.y1 - pill.y0, crop = new Uint8ClampedArray(cw * ch * 4);
		for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
			const i = ((pill.y0 + y) * W + cx0 + x) * 4, o = (y * cw + x) * 4;
			crop[o] = crop[o + 1] = crop[o + 2] = Math.min(d[i], d[i + 1], d[i + 2]) > 200 ? 255 : 0; crop[o + 3] = 255;
		}
		const m = (await ocr.line({ data: crop, width: cw, height: ch })).replace(/\s/g, '').match(/^(\d{1,4})\/(\d{1,4})$/);
		if (!m || Number(m[1]) > Number(m[2])) return null;
		layout.pill = pill;
		layout.headerBottom = [pill.bottom];
		return { caught: Number(m[1]), total: Number(m[2]) };
	}

	async function readFrame(ocr, d, W, H, withHeader) {
		const small = shrink(d, W, H);
		const words = await ocr.digits(small);
		const header = withHeader ? await readHeader(ocr, d, W, H) : null;
		const raw = [];
		for (const w of words) {
			if (!/^\d{4}$/.test(w.text)) continue;
			const n = Number(w.text);
			if (n < 1 || n > 1025) continue;
			raw.push({ n, x: (w.bbox.x0 + w.bbox.x1) / 2 / small.f, y0: w.bbox.y0 / small.f });
		}
		const g = measureGrid(raw, W);
		if (!g) return { cells: [], header };
		const { cw, x0, pitch } = g;
		const top = (median(layout.headerBottom) ?? H * 0.12) + 0.1 * cw;	// below the region header
		const bottom = H - UI.tabBar * cw;					// above the tab bar and buttons
		const bg = cellColour(d, W, H, raw, cw);

		const out = [];
		for (const r of raw) {
			const col = columnOf(r, g);
			if (col < 0 || col > 3 || Math.abs(r.x - (x0 + col * cw)) > UI.place * 2 * cw) continue;	// misread or wrong place
			const bx0 = Math.round(r.x - UI.boxHalf * cw);
			const bx1 = Math.round(Math.min(r.x + UI.boxHalf * cw, x0 + 3 * cw + UI.scrollEdge * cw));
			const by0 = Math.round(r.y0 - UI.boxTop * cw), by1 = Math.round(r.y0 - UI.boxBottom * cw);
			if (by0 < top || r.y0 > bottom) continue;
			// the box under the region header's white card ("Recently registered"): no sprite of its own
			if (whitePct(d, W, bx0, bx1, by0, by1) > WHITE_MAX) continue;
			out.push({ n: r.n, y0: r.y0, pct: spritePct(d, W, bx0, bx1, by0, by1, bg), sil: silhouette(d, W, bx0, bx1, by0, by1),
				top: cellTop(d, W, r.x - UI.cellMargin * cw, r.y0, cw) });
			// nearer than a middle number's cell top: the edge of a big sprite, not the cell's
			if (out.at(-1).top != null && out.at(-1).top < UI.minTop) out.at(-1).top = null;
		}

		// rows' phase from cells with an unmistakable sprite, per region (each region is its own grid)
		const mod = y => ((y % pitch) + pitch) % pitch;
		const phases = {};
		// (gaps: a silhouette too, the filtered dexes' silhouettes being pale, and its number is at the bottom)
		for (const c of out) if (c.pct >= 5 || (gaps && c.sil.pct >= SILHOUETTE_MIN && c.sil.conc >= FLAT_CONC)) (phases[regionStart(c.n)] ||= []).push(mod(c.y0));
		for (const k in phases) phases[k] = median(phases[k]);
		const lift = UI.lift * cw, near = UI.place * cw;
		if (gaps) {
			// no shape in a region on this frame: two numbers a "lift" apart in height, the lower is at the bottom
			const byRegion = {};
			for (const c of out) (byRegion[regionStart(c.n)] ||= []).push(c.y0);
			for (const k in byRegion) {
				if (phases[k] != null) continue;
				const ys = byRegion[k];
				let found = null;
				for (const ya of ys) for (const yb of ys) {
					const off = mod(yb - ya + pitch / 2) - pitch / 2;
					if (Math.abs(off - lift) < near / 2) found = mod(yb);
				}
				if (found != null) phases[k] = found;
			}
		}
		for (const c of out) {
			const phase = phases[regionStart(c.n)];
			let byPlace = null;	// true: number at the bottom of its cell; false: in the middle
			// the cell's own edge, where it is found, says it directly; else the row's phase
			if (c.top != null) byPlace = c.top > UI.middleTop;
			else if (phase != null) {
				const off = mod(c.y0 - phase + pitch / 2) - pitch / 2;
				if (Math.abs(off) < near) byPlace = true;
				else if (Math.abs(off + lift) < near) byPlace = false;
			}
			// neither a sprite nor a shape may be a sprite that hasn't loaded yet: no vote
			// the number in the middle of its cell: nothing above it, whatever small thing floats over the
			// box (the scroll bar's dot, the item pop-ups); place unknown: only a clear sprite counts
			c.status = c.sil.pct >= BIG_SHAPE && c.sil.pct < FULL_BOX && c.sil.conc >= SHAPE_CONC ? 'seen'	// a big shape of one tone in the cells' own hue: the filtered dexes' pale silhouette
				: c.top == null && c.sil.pct >= 20 && c.sil.conc >= CARD_CONC ? null	// the header card over the box (no cell edge found, one flat tone)
				: byPlace === false ? (c.top == null && c.pct >= SPRITE_SURE ? 'caught' : 'missing')
				: c.pct >= (byPlace ? SPRITE_MIN : SPRITE_SURE) ? 'caught'
				: c.sil.pct >= SILHOUETTE_MIN ? (c.sil.conc >= FLAT_CONC ? 'seen' : byPlace ? 'caught' : null)
				: null;
			if (debug.includes(c.n)) log(`[debug] #${c.n} y0=${c.y0.toFixed(0)} cw=${cw.toFixed(0)} sprite=${c.pct.toFixed(1)}% sil=${c.sil.pct.toFixed(1)}% conc=${c.sil.conc.toFixed(0)}% drop=${c.sil.drop.toFixed(0)} top=${c.top?.toFixed(2)} place=${byPlace} -> ${c.status}`);
		}
		return { cells: out, header };
	}

	return {
		/** Reads one frame (RGBA, W x H). Frames must be handed out in video order. */
		async frame(ocr, d, W, H) {
			const i = count++;
			// the same screen as the frame before (the user stopped scrolling): nothing new to read
			const sig = signature(d, W, H);
			const same = lastSig && sig.every((v, k) => Math.abs(v - lastSig[k]) < 3);
			lastSig = sig;
			if (same && i % 3 !== 0) return;
			const { cells, header } = await readFrame(ocr, d, W, H, i % 3 === 0);
			for (const { n, status } of cells) {
				const v = votes.get(n) || { caught: 0, seen: 0, missing: 0, blank: 0 };
				v[status ?? 'blank']++;
				votes.set(n, v);
			}
			// the header belongs to the region of that size (all sizes differ)
			const region = header && REGION_START.find(r0 => regionSize(r0) === header.total);
			if (region) {
				const k = `${region}|${header.caught}|${header.total}`;
				headers.set(k, (headers.get(k) || 0) + 1);
			}
		},
		get numbersSeen() { return votes.size; },
		votes,

		/** The result. exists(n): whether dex number n is a Pokémon (unread ones are listed only then). */
		result(exists = () => true) {
			const statusOf = v => (!v.caught && !v.seen && !v.missing ? 'unread'
				: v.caught > v.seen && v.caught > v.missing ? 'caught' : v.seen >= v.missing ? 'seen' : 'missing');
			const generations = [...GENS].sort((a, b) => a.from - b.from).map(g => {
				const r = { gen: g.gen, name: g.name, caught: [], seen: [], missing: [], unread: [] };
				for (let n = g.from; n <= g.to; n++) {
					const v = votes.get(n);
					const s = v ? statusOf(v) : 'unread';
					if (s === 'unread') { if (exists(n)) r.unread.push(n); } else r[s].push(n);
				}
				return r;
			});
			// the game's own counter per region: the value read most often, and at least twice
			const game = {};
			for (const [k, times] of headers) {
				const [region, c, t] = k.split('|').map(Number);
				if (times >= 2 && (!game[region] || times > game[region].times)) game[region] = { caught: c, total: t, times };
			}
			const caughtIn = r0 => {
				const end = REGION_START[REGION_START.indexOf(r0) + 1] ?? 1026;
				let c = 0;
				for (let n = r0; n < end; n++) { const v = votes.get(n); if (v && statusOf(v) === 'caught') c++; }
				return c;
			};
			const gameCheck = REGION_START.filter(r0 => game[r0]).map(r0 => ({ region: regionName(r0), game: game[r0].caught, total: game[r0].total, read: caughtIn(r0) }));
			return { caught: generations.flatMap(g => g.caught), generations, gameCheck, statusOf };
		},
	};
}
