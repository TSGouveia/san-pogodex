import fs from 'node:fs';
const S = 'C:/Users/LazyT/AppData/Local/Temp/claude/s/383205620301/scratchpad/' + process.argv[2] + '/';
const c = JSON.parse(fs.readFileSync(S + 'ocrcache.json'));
const f = 1080 / 720, pitch = 337;
const frames = Object.keys(c).filter(k => /^d\d+$/.test(k)).map(k => +k.slice(1)).sort((a, b) => a - b);
const get = i => new Map((c['d' + i] || []).filter(w => /^\d{4}$/.test(w.text)).map(w => [+w.text, w.bbox.y0 * f]));
const buckets = {};
for (const i of frames) {
	const a = get(i), b = get(i + 1); if (!b.size) continue;
	const d = [...a].filter(([n]) => b.has(n)).map(([n, y]) => y - b.get(n)).sort((x, y) => x - y);
	const shared = d.length, nums = a.size;
	const v = shared ? Math.abs(d[d.length >> 1]) * (+process.argv[3] || 6) / pitch : null; // rows / s
	const k = v == null ? 'jump/lost' : v < 1 ? '<1' : v < 2 ? '1-2' : v < 3 ? '2-3' : v < 4 ? '3-4' : v < 6 ? '4-6' : v < 9 ? '6-9' : v < 13 ? '9-13' : v < 18 ? '13-18' : '18+';
	(buckets[k] ||= []).push(nums);
}
for (const k of ['<1', '1-2', '2-3', '3-4', '4-6','6-9','9-13','13-18','18+', 'jump/lost']) if (buckets[k]) {
	const a = buckets[k]; console.log(k.padEnd(10), 'frames', String(a.length).padStart(3), ' avg numbers read/frame', (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1));
}
