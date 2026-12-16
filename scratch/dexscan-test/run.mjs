// Harness: runs san-pogodex/dexScanCore.js over raw RGBA frames with Node tesseract.js.
// usage: node run.mjs <gaps 0|1> [debug numbers comma]
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const APP = 'C:/Users/LazyT/Documents/Pokemon/san-pogodex/';
const S = 'C:/Users/LazyT/AppData/Local/Temp/claude/s/383205620301/scratchpad/' + (process.env.DS || 'xxl') + '/';
const require = createRequire(APP + 'package.json');
const { createWorker } = require('tesseract.js');
const { createScan } = await import(pathToFileURL(APP + 'dexScanCore.js').href + '?' + Date.now());

const W = 1080, H = 2340, FS = W * H * 4;
const fd = fs.openSync(S + 'all.rgba', 'r');
const N = Math.floor(fs.statSync(S + 'all.rgba').size / FS);
const frameAt = i => { const b = Buffer.alloc(FS); fs.readSync(fd, b, 0, FS, i * FS); return new Uint8ClampedArray(b.buffer, b.byteOffset, FS); };

function bmp({ data, width, height }) {
	const row = width * 3, pad = (4 - (row % 4)) % 4, size = 54 + (row + pad) * height;
	const b = Buffer.alloc(size);
	b.write('BM'); b.writeUInt32LE(size, 2); b.writeUInt32LE(54, 10); b.writeUInt32LE(40, 14);
	b.writeInt32LE(width, 18); b.writeInt32LE(height, 22); b.writeUInt16LE(1, 26); b.writeUInt16LE(24, 28);
	let o = 54;
	for (let y = height - 1; y >= 0; y--) { for (let x = 0; x < width; x++) { const i = (y * width + x) * 4; b[o++] = data[i + 2]; b[o++] = data[i + 1]; b[o++] = data[i]; } o += pad; }
	return b;
}
const cacheFile = S + 'ocrcache.json';
const cache = fs.existsSync(cacheFile) ? JSON.parse(fs.readFileSync(cacheFile)) : {};
const gaps = process.argv[2] === '1';
const debug = (process.argv[3] || '').split(',').filter(Boolean).map(Number);
const scan = createScan({ gaps, debug, log: console.log });

const NW = 6;
const workers = await Promise.all(Array.from({ length: NW }, async () => {
	const w = await createWorker('eng', 1, { logger: () => {}, errorHandler: () => {} });
	await w.setParameters({ tessedit_pageseg_mode: '11', tessedit_char_whitelist: '0123456789' });
	return w;
}));
const ocrFor = (w, i) => ({
	async digits(img) {
		const k = 'd' + i;
		if (!cache[k]) {
			const { data } = await w.recognize(bmp(img), {}, { blocks: true });
			const words = [];
			for (const b of data.blocks || []) for (const p of b.paragraphs) for (const l of p.lines) for (const wd of l.words) words.push({ text: wd.text, bbox: wd.bbox });
			cache[k] = words;
		}
		return cache[k];
	},
	async line(img) {
		const k = 'l' + i + ':' + img.width + 'x' + img.height + ':' + img.data.reduce((a, v, j) => (j % 97 ? a : (a * 31 + v) | 0), 0);
		if (cache[k] == null) {
			await w.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: '0123456789/' });
			const { data } = await w.recognize(bmp(img));
			await w.setParameters({ tessedit_pageseg_mode: '11', tessedit_char_whitelist: '0123456789' });
			cache[k] = data.text;
		}
		return cache[k];
	},
});
// frames in order, read in parallel (same as the browser)
let next = 0;
await Promise.all(workers.map(async w => { for (let i; (i = next++) < N;) await scan.frame(ocrFor(w, i), frameAt(i), W, H); }));
fs.writeFileSync(cacheFile, JSON.stringify(cache));
await Promise.all(workers.map(w => w.terminate()));

const res = scan.result();
const want = JSON.parse(fs.readFileSync(S + 'want.json'));
let tot = 0;
for (const g of res.generations) {
	tot += g.caught.length;
	const ok = g.caught.length === want[g.name] ? 'OK ' : 'XX ';
	console.log(ok + g.name.padEnd(13), 'caught', g.caught.length, 'want', want[g.name], 'unread', g.unread.length, '|', g.caught.join(' '));
}
console.log('TOTAL', tot, 'want ' + Object.values(want).reduce((a,b)=>a+b) + '', 'gameCheck', JSON.stringify(res.gameCheck));
