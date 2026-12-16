// "Import from recording": reads a screen recording of the in-game Pokédex in the browser (the video
// never leaves the device), shows per generation what was read next to the game's own counter and the
// user's dex, and on confirmation marks the new ones caught. The reading is dexScanCore.js.
import { createScan, fpsFor, GENS } from './dexScanCore.js';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * opts:
 *   getPokemon(n)  -> { id, name, img } of national dex number n (base form) or null
 *   isCaught(n)    -> whether n is marked caught in the normal dex
 *   canEdit()      -> false (with its own message) when the dex can't be changed now
 *   apply({ add, remove })  marks the given dex numbers caught / not caught and saves
 */
export function initDexImport(button, opts) {
	let modal = null, job = null, dexType = 'normal';
	const TYPES = [
		['normal', 'Normal (caught)'], ['shiny', 'Shiny'], ['lucky', 'Lucky'], ['hundo', '100% (hundo)'],
		['shadow', 'Shadow'], ['purified', 'Purified'], ['xxl', 'XXL'], ['xxs', 'XXS'],
	];
	const typeLabel = () => (TYPES.find(t => t[0] === dexType) || TYPES[0])[1];
	const caught = n => opts.isCaught(n, dexType);

	function open() {
		if (!opts.canEdit()) return;
		modal?.remove();
		modal = document.createElement('div');
		modal.className = 'modal-overlay dex-import';
		modal.setAttribute('role', 'dialog');
		modal.setAttribute('aria-modal', 'true');
		modal.innerHTML = `<div class="modal-card dex-import-card">
			<button class="modal-close" aria-label="Close"><i class="fa-solid fa-xmark"></i></button>
			<div class="di-body"></div></div>`;
		document.body.appendChild(modal);
		modal.querySelector('.modal-close').onclick = close;
		const cur = opts.currentType?.();
		dexType = TYPES.some(t => t[0] === cur) ? cur : 'normal';
		modal.addEventListener('click', e => { if (e.target === modal && !job) close(); });
		showStart();
	}
	function close() {
		if (job) job.cancelled = true;
		job = null;
		modal?.remove();
		modal = null;
	}
	const body = () => modal.querySelector('.di-body');

	function showStart(error) {
		body().innerHTML = `
			<h2><i class="fa-solid fa-film"></i> Import from a recording</h2>
			${error ? `<p class="di-error">${esc(error)}</p>` : ''}
			<ol class="di-steps">
				<li>In Pokémon GO open the <b>Pokédex</b> and start a screen recording.</li>
				<li>Scroll through every region you want to import, from top to bottom. Go at a steady pace and let the images load; stopping now and then is fine.</li>
				<li>Choose the recording here. It is read on this device and is never uploaded.</li>
			</ol>
			<p class="di-note">After choosing the video you'll be asked which Pokédex it shows (normal, shiny, lucky, 100%…). Only base forms are imported (no costumes, forms or megas). Nothing is saved until you review the result and confirm.</p>
			<label class="bulk-btn catch-all di-pick"><i class="fa-solid fa-folder-open"></i> Choose recording
				<input type="file" accept="video/*" hidden></label>`;

		body().querySelector('input').onchange = e => { const f = e.target.files[0]; if (f) askType(f); };
	}

	// asked after the video is chosen, on its own screen, so it can't be missed
	function askType(file) {
		body().innerHTML = `
			<h2><i class="fa-solid fa-circle-question"></i> Which Pokédex is this recording?</h2>
			<p class="di-note"><b>${esc(file.name)}</b></p>
			<div class="di-preview hidden"><canvas></canvas></div>
			<p class="di-ask">Pick the filter that was on in the game's Pokédex when you recorded. The Pokémon read from the video will be marked in <b>that</b> dex here.</p>
			<div class="di-types">${TYPES.map(([v, l]) => `<button class="di-type-btn ${v === dexType ? 'current' : ''}" data-t="${v}">${esc(l)}${v === dexType ? '<small>dex open now</small>' : ''}</button>`).join('')}</div>
			<div class="di-actions"><button class="bulk-btn reset-all di-back">Choose another video</button></div>`;
		body().querySelectorAll('.di-type-btn').forEach(b => b.onclick = () => { dexType = b.dataset.t; scanFile(file); });
		body().querySelector('.di-back').onclick = () => showStart();
		showPreview(file, body().querySelector('.di-preview'));
	}

	// the recording's first frame, to help tell which dex filter was on
	function showPreview(file, box) {
		const url = URL.createObjectURL(file);
		const video = document.createElement('video');
		video.muted = true; video.playsInline = true; video.preload = 'auto';
		const done = () => { URL.revokeObjectURL(url); video.removeAttribute('src'); video.load(); };
		video.onloadeddata = () => { video.currentTime = Math.min(0.1, video.duration || 0); };
		video.onseeked = () => {
			const c = box.querySelector('canvas');
			c.width = video.videoWidth; c.height = video.videoHeight;
			c.getContext('2d').drawImage(video, 0, 0);
			if (box.isConnected) box.classList.remove('hidden');
			done();
		};
		video.onerror = done;
		video.src = url;
	}

	function showProgress(title, done, total) {
		const pct = total ? Math.round((100 * done) / total) : 0;
		body().innerHTML = `
			<h2><i class="fa-solid fa-magnifying-glass"></i> Reading the recording <span class="di-muted">· ${esc(typeLabel())} dex</span></h2>
			<p class="di-note">${esc(title)}</p>
			<div class="di-bar"><i style="width:${total ? pct : 0}%"></i></div>
			<div class="di-row"><span>${total ? `Frame ${done} of ${total}` : ''}</span><span>${total ? pct + '%' : ''}</span></div>
			<div class="di-actions"><button class="bulk-btn reset-all di-cancel">Cancel</button></div>`;
		body().querySelector('.di-cancel').onclick = () => { if (job) job.cancelled = true; job = null; showStart(); };
	}

	async function scanFile(file) {
		const me = { cancelled: false };
		job = me;
		const url = URL.createObjectURL(file);
		const workers = [];
		try {
			showProgress('Opening the video…');
			const video = document.createElement('video');
			video.muted = true; video.playsInline = true; video.preload = 'auto'; video.src = url;
			await new Promise((ok, fail) => {
				video.onloadeddata = ok;
				video.onerror = () => fail(new Error("This browser can't play that video. Try another browser, or record again in H.264 / MP4."));
			});
			const W = video.videoWidth, H = video.videoHeight, duration = video.duration;
			if (!W || !H || !isFinite(duration)) throw new Error("Couldn't read the video's size or length.");
			const FPS = fpsFor(duration);
			const total = Math.max(1, Math.floor(duration * FPS));

			showProgress('Starting the text readers (the first time this downloads ~10 MB)…');
			const { createWorker } = await import('tesseract.js');
			const nWorkers = Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 2) - 1));
			for (let i = 0; i < nWorkers; i++) {
				workers.push(createWorker('eng', 1, { logger: () => {}, errorHandler: () => {} }).then(async w => {
					// debug_file: keep Tesseract's own notes ("Estimating resolution…") out of the console
					await w.setParameters({ tessedit_pageseg_mode: '11', tessedit_char_whitelist: '0123456789', debug_file: '/dev/null' });
					return w;
				}));
			}
			const ready = await Promise.all(workers);
			if (me.cancelled) return;

			const scan = createScan({ gaps: dexType !== 'normal' });
			const canvas = document.createElement('canvas');
			canvas.width = W; canvas.height = H;
			const ctx = canvas.getContext('2d', { willReadFrequently: true });
			const seek = t => new Promise(ok => { video.onseeked = ok; video.currentTime = t; });

			// frames are taken in video order (one video element), read by the workers in parallel
			let next = 0, done = 0;
			const queue = [], waiting = [];
			const MAX_QUEUE = nWorkers * 2;
			const producer = (async () => {
				for (; next < total && !me.cancelled; next++) {
					while (queue.length >= MAX_QUEUE && !me.cancelled) await new Promise(r => waiting.push(r));
					await seek(Math.min(duration - 0.001, next / FPS));
					ctx.drawImage(video, 0, 0, W, H);
					queue.push(ctx.getImageData(0, 0, W, H).data);
					waiting.splice(0).forEach(r => r());
				}
				queue.push(null);	// end
				waiting.splice(0).forEach(r => r());
			})();
			const take = async () => {
				for (;;) {
					if (me.cancelled) return null;
					if (queue.length) {
						if (queue[0] === null) return null;
						const d = queue.shift();
						waiting.splice(0).forEach(r => r());
						return d;
					}
					await new Promise(r => waiting.push(r));
				}
			};
			await Promise.all(ready.map(async w => {
				const ocr = browserOcr(w);
				for (let d; (d = await take());) {
					await scan.frame(ocr, d, W, H);
					done++;
					if (!me.cancelled && (done % 3 === 0 || done === total)) showProgress(file.name, done, total);
				}
			}));
			await producer;
			if (me.cancelled) return;
			showReview(scan.result(n => !!opts.getPokemon(n)));
		} catch (e) {
			if (!me.cancelled) showStart(e.message || String(e));
		} finally {
			if (job === me) job = null;
			URL.revokeObjectURL(url);
			Promise.all(workers).then(ws => ws.forEach(w => w.terminate())).catch(() => {});
		}
	}

	function showReview(res) {
		const rows = [...res.generations].sort((a, b) => (a.gen === 99) - (b.gen === 99)).filter(g => g.caught.length + g.seen.length + g.missing.length + g.unread.length > 0).map(g => {
			const all = [];
			for (let n = GENS.find(x => x.name === g.name).from; n <= GENS.find(x => x.name === g.name).to; n++) if (opts.getPokemon(n)) all.push(n);
			const had = all.filter(caught);
			const add = g.caught.filter(n => !caught(n) && opts.getPokemon(n));
			const conflicts = [...g.seen, ...g.missing].filter(caught);
			const check = res.gameCheck.find(c => c.region === g.name);
			return { ...g, size: all.length, had: had.length, add, conflicts, check };
		});
		const removeSet = new Set();
		const render = () => {
			const totals = { read: 0, had: 0, after: 0, size: 0, add: 0, game: 0, gameRegions: 0 };
			const tr = rows.map((r, i) => {
				const after = r.had + r.add.length - r.conflicts.filter(n => removeSet.has(n)).length;
				totals.read += r.caught.length; totals.had += r.had; totals.after += after; totals.size += r.size; totals.add += r.add.length;
				if (r.check) { totals.game += r.check.game; totals.gameRegions++; }
				const game = r.check
					? `<span class="di-check ${r.check.game === r.caught.length ? 'ok' : 'bad'}">${r.check.game}/${r.check.total} ${r.check.game === r.caught.length ? '✓' : '✗'}</span>`
					: '<span class="di-muted">not read</span>';
				return `<tr class="di-gen" data-i="${i}"><td><i class="fa-solid fa-chevron-right"></i> ${esc(r.name)}</td><td>${game}</td>
					<td>${r.caught.length}${r.unread.length ? ` <span class="di-muted">(${r.unread.length} unread)</span>` : ''}</td>
					<td>${r.had}</td><td><b>${after}</b>${r.add.length ? ` <span class="di-add">+${r.add.length}</span>` : ''}</td></tr>
					<tr class="di-detail hidden" data-d="${i}"><td colspan="5">${detail(r)}</td></tr>`;
			}).join('');
			const mismatched = rows.filter(r => r.check && r.check.game !== r.caught.length);
			body().innerHTML = `
				<h2><i class="fa-solid fa-list-check"></i> Check the result <span class="di-muted">· ${esc(typeLabel())} dex</span></h2>
				<p class="di-note">"Game" is the caught / total counter the game shows at the top of each region, read from the video.
				A ✓ means it matches what was counted. Where it says "not read", compare with your game yourself. Click a region to see its Pokémon.</p>
				${mismatched.length ? `<p class="di-error">Doesn't match the game in ${mismatched.map(r => esc(r.name)).join(', ')}: check those regions before importing.</p>` : ''}
				<div class="di-table-wrap"><table class="di-table">
					<thead><tr><th>Region</th><th>Game</th><th>Read</th><th>In your dex</th><th>After import</th></tr></thead>
					<tbody>${tr}</tbody>
					<tfoot><tr><td>Total</td><td>${totals.gameRegions ? `${totals.game} <span class="di-muted">(${totals.gameRegions} of ${rows.length} regions)</span>` : '<span class="di-muted">—</span>'}</td><td>${totals.read}</td><td>${totals.had}</td><td><b>${totals.after}</b> / ${totals.size}</td></tr></tfoot>
				</table></div>
				<div class="di-actions">
					<button class="bulk-btn reset-all di-back">Choose another</button>
					<button class="bulk-btn catch-all di-apply" ${totals.add || removeSet.size ? '' : 'disabled'}>
						<i class="fa-solid fa-circle-check"></i> Import ${totals.add} new${removeSet.size ? `, unmark ${removeSet.size}` : ''}</button>
				</div>`;
			body().querySelectorAll('.di-gen').forEach(row => row.onclick = () => {
				const d = body().querySelector(`[data-d="${row.dataset.i}"]`);
				d.classList.toggle('hidden');
				row.classList.toggle('open', !d.classList.contains('hidden'));
				openRows.has(row.dataset.i) ? openRows.delete(row.dataset.i) : openRows.add(row.dataset.i);
			});
			for (const i of openRows) {
				body().querySelector(`[data-d="${i}"]`)?.classList.remove('hidden');
				body().querySelector(`[data-i="${i}"]`)?.classList.add('open');
			}
			body().querySelectorAll('.di-conflict input').forEach(cb => cb.onchange = () => {
				cb.checked ? removeSet.add(Number(cb.value)) : removeSet.delete(Number(cb.value));
				render();
			});
			body().querySelector('.di-back').onclick = () => showStart();
			body().querySelector('.di-apply').onclick = () => {
				opts.apply({ add: rows.flatMap(r => r.add), remove: [...removeSet], type: dexType });
				body().innerHTML = `<h2><i class="fa-solid fa-circle-check"></i> Done</h2>
					<p class="di-note">${totals.add} Pokémon marked in the ${esc(typeLabel())} dex${removeSet.size ? `, ${removeSet.size} unmarked` : ''}.</p>
					<div class="di-actions"><button class="bulk-btn catch-all">Close</button></div>`;
				body().querySelector('button').onclick = close;
			};
		};
		const mon = (n, extra = '') => {
			const p = opts.getPokemon(n);
			return `<div class="di-mon">${extra}<img loading="lazy" src="${esc(p?.img || '')}" alt=""><span>#${String(n).padStart(3, '0')}</span><b>${esc(p?.name || '')}</b></div>`;
		};
		const detail = r => {
			const part = (title, list, render = n => mon(n)) => list.length ? `<h4>${title} (${list.length})</h4><div class="di-grid">${list.map(render).join('')}</div>` : '';
			return part('New: will be marked caught', r.add)
				+ part('Marked in your dex, but the video shows them not caught: tick to unmark', r.conflicts,
					n => `<label class="di-conflict">${mon(n, `<input type="checkbox" value="${n}" ${removeSet.has(n) ? 'checked' : ''}>`)}</label>`)
				+ part(dexType === 'normal' ? 'Seen, not caught' : `Caught, but not ${esc(typeLabel())}`, r.seen) + part(dexType === 'normal' ? 'Never seen' : 'Never caught', r.missing)
				+ part(dexType === 'normal' ? 'Not read in the video: left as they are' : `Not in the video (the game lists only those that can be ${esc(typeLabel())}): left as they are`, r.unread)
				|| '<p class="di-muted">Nothing changes in this region.</p>';
		};
		const openRows = new Set();
		render();
	}

	button.addEventListener('click', open);
}

/** dexScanCore's OCR interface on one browser Tesseract worker. */
function browserOcr(worker) {
	const canvasOf = img => {
		const c = new OffscreenCanvas(img.width, img.height);
		c.getContext('2d').putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
		return c;
	};
	return {
		async digits(img) {
			const { data } = await worker.recognize(canvasOf(img), {}, { blocks: true });
			const words = [];
			for (const b of data.blocks || []) for (const p of b.paragraphs) for (const l of p.lines) words.push(...l.words);
			return words;
		},
		async line(img) {
			await worker.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: '0123456789/' });
			const { data } = await worker.recognize(canvasOf(img));
			await worker.setParameters({ tessedit_pageseg_mode: '11', tessedit_char_whitelist: '0123456789' });
			return data.text;
		},
	};
}
