(() => {
    'use strict';

    const THEME_KEY = 'rt-pdf-studio-theme';
    const $ = (id) => document.getElementById(id);

    // Configure pdf.js worker
    if (window.pdfjsLib && window.pdfjsLib.GlobalWorkerOptions) {
        window.pdfjsLib.GlobalWorkerOptions.workerSrc =
            'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    }

    function escapeHtml(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    let toastTimer = null;
    function showToast(msg) {
        const el = $('toast');
        el.textContent = msg;
        el.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
    }

    function formatBytes(bytes) {
        if (!bytes) return '0 B';
        const units = ['B', 'KB', 'MB', 'GB'];
        const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
        return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
    }

    function downloadBytes(bytes, filename, mime = 'application/pdf') {
        const blob = new Blob([bytes], { type: mime });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    function downloadDataUrl(dataUrl, filename) {
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
    }

    function baseName(filename) {
        return String(filename || 'document').replace(/\.pdf$/i, '');
    }

    function sleep(ms) {
        return new Promise((r) => setTimeout(r, ms));
    }

    // Theme
    function applyTheme(t) {
        const theme = t === 'dark' ? 'dark' : 'light';
        document.documentElement.setAttribute('data-theme', theme);
        const icon = $('themeToggle').querySelector('.theme-icon');
        if (icon) icon.textContent = theme === 'dark' ? '☀️' : '🌙';
        try { localStorage.setItem(THEME_KEY, theme); } catch (_) {}
    }

    function initTheme() {
        let saved = null;
        try { saved = localStorage.getItem(THEME_KEY); } catch (_) {}
        if (!saved && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) saved = 'dark';
        applyTheme(saved || 'light');
        $('themeToggle').addEventListener('click', () => {
            applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
        });
    }

    // Tabs
    function initTabs() {
        document.querySelectorAll('.tool-tab').forEach((btn) => {
            btn.addEventListener('click', () => {
                const target = btn.dataset.tab;
                document.querySelectorAll('.tool-tab').forEach((t) => {
                    const active = t === btn;
                    t.classList.toggle('active', active);
                    t.setAttribute('aria-selected', String(active));
                });
                document.querySelectorAll('.tab-panel').forEach((p) => {
                    const active = p.id === `panel-${target}`;
                    p.classList.toggle('active', active);
                    p.hidden = !active;
                });
            });
        });
    }

    // Generic dropzone binder
    function bindDropzone(zoneId, inputId, onFiles) {
        const zone = $(zoneId);
        const input = $(inputId);
        zone.addEventListener('click', () => input.click());
        zone.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                input.click();
            }
        });
        input.addEventListener('change', () => {
            if (input.files && input.files.length) {
                onFiles(Array.from(input.files));
                input.value = '';
            }
        });
        ['dragenter', 'dragover'].forEach((evt) => {
            zone.addEventListener(evt, (e) => {
                e.preventDefault();
                zone.classList.add('dragover');
            });
        });
        ['dragleave', 'drop'].forEach((evt) => {
            zone.addEventListener(evt, (e) => {
                e.preventDefault();
                zone.classList.remove('dragover');
            });
        });
        zone.addEventListener('drop', (e) => {
            const files = Array.from(e.dataTransfer.files || []);
            if (files.length) onFiles(files);
        });
    }

    function ensurePdfLib() {
        if (!window.PDFLib) {
            showToast('PDF library failed to load. Check your internet connection.');
            return false;
        }
        return true;
    }

    function ensurePdfJs() {
        if (!window.pdfjsLib) {
            showToast('PDF preview library failed to load. Check your internet connection.');
            return false;
        }
        return true;
    }

    // =========================================================
    // 1. MERGE PDFs
    // =========================================================
    const mergeFiles = [];

    function renderMergeList() {
        const list = $('mergeList');
        const actions = $('mergeActions');
        if (!mergeFiles.length) {
            list.innerHTML = '';
            actions.hidden = true;
            return;
        }
        actions.hidden = false;
        const totalPages = mergeFiles.reduce((s, f) => s + f.pages, 0);
        const totalBytes = mergeFiles.reduce((s, f) => s + f.size, 0);
        $('mergeSummary').textContent = `${mergeFiles.length} file${mergeFiles.length === 1 ? '' : 's'} • ${totalPages} pages • ${formatBytes(totalBytes)}`;

        list.innerHTML = mergeFiles.map((item, idx) => `
            <div class="file-item">
                <div class="file-meta">
                    <div class="file-name">${idx + 1}. ${escapeHtml(item.name)}</div>
                    <div class="file-sub">${item.pages} page${item.pages === 1 ? '' : 's'} • ${formatBytes(item.size)}</div>
                </div>
                <div class="file-actions">
                    <button type="button" class="btn btn-ghost btn-xs" data-act="up" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''}>↑</button>
                    <button type="button" class="btn btn-ghost btn-xs" data-act="down" data-idx="${idx}" ${idx === mergeFiles.length - 1 ? 'disabled' : ''}>↓</button>
                    <button type="button" class="btn btn-ghost btn-xs btn-danger-ghost" data-act="del" data-idx="${idx}">✕</button>
                </div>
            </div>
        `).join('');

        list.querySelectorAll('button').forEach((btn) => {
            btn.addEventListener('click', () => {
                const idx = Number(btn.dataset.idx);
                const act = btn.dataset.act;
                if (act === 'up' && idx > 0) {
                    [mergeFiles[idx - 1], mergeFiles[idx]] = [mergeFiles[idx], mergeFiles[idx - 1]];
                } else if (act === 'down' && idx < mergeFiles.length - 1) {
                    [mergeFiles[idx], mergeFiles[idx + 1]] = [mergeFiles[idx + 1], mergeFiles[idx]];
                } else if (act === 'del') {
                    mergeFiles.splice(idx, 1);
                }
                renderMergeList();
            });
        });
    }

    async function handleMergeFiles(files) {
        if (!ensurePdfLib()) return;
        for (const file of files) {
            if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
                showToast(`Skipped non-PDF file: ${file.name}`);
                continue;
            }
            try {
                const bytes = await file.arrayBuffer();
                const doc = await window.PDFLib.PDFDocument.load(bytes);
                mergeFiles.push({
                    name: file.name,
                    size: file.size,
                    pages: doc.getPageCount(),
                    bytes
                });
            } catch (err) {
                showToast(`Cannot read "${file.name}" (possibly encrypted or invalid).`);
            }
        }
        renderMergeList();
    }

    async function runMerge() {
        if (mergeFiles.length < 2) {
            showToast('Add at least 2 PDF files to merge.');
            return;
        }
        const btn = $('mergeRunBtn');
        btn.disabled = true;
        btn.textContent = 'Merging…';
        try {
            const merged = await window.PDFLib.PDFDocument.create();
            for (const item of mergeFiles) {
                const src = await window.PDFLib.PDFDocument.load(item.bytes);
                const copied = await merged.copyPages(src, src.getPageIndices());
                copied.forEach((p) => merged.addPage(p));
            }
            const out = await merged.save();
            downloadBytes(out, 'merged-royal-pdf.pdf');
            showToast(`Merged ${mergeFiles.length} PDFs successfully!`);
        } catch (err) {
            showToast(`Merge failed: ${err.message}`);
        } finally {
            btn.disabled = false;
            btn.textContent = 'Merge & Download PDF';
        }
    }

    // =========================================================
    // 2. SPLIT / EXTRACT
    // =========================================================
    const splitState = { name: '', size: 0, pageCount: 0, bytes: null };

    function parsePageRanges(input, maxPages) {
        const cleaned = String(input || '').trim();
        if (!cleaned) return [];
        const parts = cleaned.split(',');
        const pages = [];
        const seen = new Set();
        for (const raw of parts) {
            const part = raw.trim();
            if (!part) continue;
            if (/^\d+$/.test(part)) {
                const p = Number(part);
                if (p >= 1 && p <= maxPages && !seen.has(p)) {
                    seen.add(p);
                    pages.push(p);
                }
            } else if (/^(\d+)\s*-\s*(\d+)$/.test(part)) {
                const m = part.match(/^(\d+)\s*-\s*(\d+)$/);
                let a = Number(m[1]);
                let b = Number(m[2]);
                if (a > b) [a, b] = [b, a];
                for (let p = Math.max(1, a); p <= Math.min(maxPages, b); p++) {
                    if (!seen.has(p)) {
                        seen.add(p);
                        pages.push(p);
                    }
                }
            } else {
                return null; // invalid syntax
            }
        }
        return pages;
    }

    function updateSplitPreview() {
        if (!splitState.bytes) return;
        const parsed = parsePageRanges($('splitRange').value, splitState.pageCount);
        const el = $('splitPreview');
        if (parsed === null) {
            el.textContent = 'Invalid range syntax. Use numbers and dashes like 1-3, 5, 7-9.';
            el.style.color = 'var(--danger)';
        } else if (!parsed.length) {
            el.textContent = 'No pages selected.';
            el.style.color = 'var(--muted)';
        } else {
            el.textContent = `Selected ${parsed.length} page${parsed.length === 1 ? '' : 's'}: ${parsed.slice(0, 12).join(', ')}${parsed.length > 12 ? '…' : ''}`;
            el.style.color = 'var(--ok)';
        }
    }

    async function handleSplitFile(files) {
        if (!ensurePdfLib()) return;
        const file = files[0];
        if (!file) return;
        try {
            const bytes = await file.arrayBuffer();
            const doc = await window.PDFLib.PDFDocument.load(bytes);
            splitState.name = file.name;
            splitState.size = file.size;
            splitState.pageCount = doc.getPageCount();
            splitState.bytes = bytes;
            $('splitInfo').innerHTML = `<span><strong>${escapeHtml(file.name)}</strong></span><span class="file-sub">${splitState.pageCount} pages • ${formatBytes(file.size)}</span>`;
            $('splitRange').value = `1-${splitState.pageCount}`;
            $('splitControls').hidden = false;
            updateSplitPreview();
        } catch (err) {
            showToast('Could not read PDF (encrypted or invalid file).');
        }
    }

    async function extractSplit(individual = false) {
        if (!splitState.bytes) return;
        const pages = parsePageRanges($('splitRange').value, splitState.pageCount);
        if (!pages || !pages.length) {
            showToast('Enter valid page ranges first.');
            return;
        }
        try {
            const src = await window.PDFLib.PDFDocument.load(splitState.bytes);
            if (!individual) {
                const outDoc = await window.PDFLib.PDFDocument.create();
                const copied = await outDoc.copyPages(src, pages.map((p) => p - 1));
                copied.forEach((p) => outDoc.addPage(p));
                const bytes = await outDoc.save();
                downloadBytes(bytes, `${baseName(splitState.name)}-extracted.pdf`);
                showToast(`Extracted ${pages.length} pages!`);
            } else {
                for (let i = 0; i < pages.length; i++) {
                    const p = pages[i];
                    const single = await window.PDFLib.PDFDocument.create();
                    const [copied] = await single.copyPages(src, [p - 1]);
                    single.addPage(copied);
                    const bytes = await single.save();
                    downloadBytes(bytes, `${baseName(splitState.name)}-page-${p}.pdf`);
                    if (i < pages.length - 1) await sleep(220);
                }
                showToast(`Downloaded ${pages.length} individual PDFs!`);
            }
        } catch (err) {
            showToast(`Split failed: ${err.message}`);
        }
    }

    // =========================================================
    // 3. ROTATE & REORDER
    // =========================================================
    const rotateState = { name: '', size: 0, bytes: null, pages: [] };

    async function handleRotateFile(files) {
        if (!ensurePdfLib() || !ensurePdfJs()) return;
        const file = files[0];
        if (!file) return;
        try {
            const bytes = await file.arrayBuffer();
            const pdfLibDoc = await window.PDFLib.PDFDocument.load(bytes);
            const count = pdfLibDoc.getPageCount();
            const pdfJsDoc = await window.pdfjsLib.getDocument({ data: bytes.slice(0) }).promise;

            rotateState.name = file.name;
            rotateState.size = file.size;
            rotateState.bytes = bytes;
            rotateState.pages = [];

            $('rotateInfo').innerHTML = `<span><strong>${escapeHtml(file.name)}</strong></span><span class="file-sub">${count} pages • ${formatBytes(file.size)}</span>`;
            $('rotateControls').hidden = false;
            $('rotateGrid').innerHTML = '<p class="muted">Rendering page thumbnails…</p>';

            for (let i = 1; i <= count; i++) {
                const page = await pdfJsDoc.getPage(i);
                const viewport = page.getViewport({ scale: 0.45 });
                const canvas = document.createElement('canvas');
                canvas.width = viewport.width;
                canvas.height = viewport.height;
                const ctx = canvas.getContext('2d');
                await page.render({ canvasContext: ctx, viewport }).promise;
                rotateState.pages.push({
                    origIndex: i - 1,
                    rotation: 0,
                    deleted: false,
                    thumbUrl: canvas.toDataURL('image/jpeg', 0.8)
                });
            }
            renderRotateGrid();
        } catch (err) {
            showToast(`Failed to load PDF: ${err.message}`);
        }
    }

    function renderRotateGrid() {
        const grid = $('rotateGrid');
        const activeCount = rotateState.pages.filter((p) => !p.deleted).length;
        $('rotateSummary').textContent = `${activeCount} of ${rotateState.pages.length} pages kept`;

        grid.innerHTML = rotateState.pages.map((p, idx) => `
            <div class="thumb-card ${p.deleted ? 'deleted' : ''}">
                <div class="thumb-preview">
                    <img src="${p.thumbUrl}" alt="Page ${p.origIndex + 1}" style="transform: rotate(${p.rotation}deg)">
                </div>
                <div class="thumb-label">
                    <span>Page ${p.origIndex + 1}</span>
                    <span class="muted">${((p.rotation % 360) + 360) % 360}°</span>
                </div>
                <div class="thumb-controls">
                    <button type="button" class="btn btn-ghost btn-xs" title="Rotate Left" data-act="rotL" data-idx="${idx}">↺</button>
                    <button type="button" class="btn btn-ghost btn-xs" title="Rotate Right" data-act="rotR" data-idx="${idx}">↻</button>
                    <button type="button" class="btn btn-ghost btn-xs" title="Move Left" data-act="left" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''}>←</button>
                    <button type="button" class="btn btn-ghost btn-xs" title="Move Right" data-act="right" data-idx="${idx}" ${idx === rotateState.pages.length - 1 ? 'disabled' : ''}>→</button>
                    <button type="button" class="btn btn-ghost btn-xs btn-danger-ghost" title="${p.deleted ? 'Restore' : 'Delete'}" data-act="del" data-idx="${idx}">${p.deleted ? '↩' : '✕'}</button>
                </div>
            </div>
        `).join('');

        grid.querySelectorAll('button').forEach((btn) => {
            btn.addEventListener('click', () => {
                const idx = Number(btn.dataset.idx);
                const act = btn.dataset.act;
                const p = rotateState.pages[idx];
                if (act === 'rotL') p.rotation -= 90;
                else if (act === 'rotR') p.rotation += 90;
                else if (act === 'left' && idx > 0) {
                    [rotateState.pages[idx - 1], rotateState.pages[idx]] = [rotateState.pages[idx], rotateState.pages[idx - 1]];
                } else if (act === 'right' && idx < rotateState.pages.length - 1) {
                    [rotateState.pages[idx], rotateState.pages[idx + 1]] = [rotateState.pages[idx + 1], rotateState.pages[idx]];
                } else if (act === 'del') {
                    p.deleted = !p.deleted;
                }
                renderRotateGrid();
            });
        });
    }

    async function exportRotatedPdf() {
        const kept = rotateState.pages.filter((p) => !p.deleted);
        if (!kept.length) {
            showToast('Keep at least 1 page before exporting.');
            return;
        }
        try {
            const src = await window.PDFLib.PDFDocument.load(rotateState.bytes);
            const outDoc = await window.PDFLib.PDFDocument.create();
            for (const item of kept) {
                const [copied] = await outDoc.copyPages(src, [item.origIndex]);
                const existingAngle = copied.getRotation().angle || 0;
                const newAngle = ((existingAngle + item.rotation) % 360 + 360) % 360;
                copied.setRotation(window.PDFLib.degrees(newAngle));
                outDoc.addPage(copied);
            }
            const bytes = await outDoc.save();
            downloadBytes(bytes, `${baseName(rotateState.name)}-edited.pdf`);
            showToast(`Exported ${kept.length} pages!`);
        } catch (err) {
            showToast(`Export failed: ${err.message}`);
        }
    }

    // =========================================================
    // 4. IMAGES TO PDF
    // =========================================================
    const imgItems = [];

    function readImageAsDataUrl(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(file);
        });
    }

    function convertDataUrlToPngBytes(dataUrl) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => {
                const canvas = document.createElement('canvas');
                canvas.width = img.naturalWidth;
                canvas.height = img.naturalHeight;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0);
                canvas.toBlob(async (blob) => {
                    if (!blob) return reject(new Error('PNG conversion failed'));
                    resolve({ bytes: await blob.arrayBuffer(), width: img.naturalWidth, height: img.naturalHeight });
                }, 'image/png');
            };
            img.onerror = reject;
            img.src = dataUrl;
        });
    }

    async function handleImgFiles(files) {
        for (const file of files) {
            if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
                showToast(`Skipped unsupported file: ${file.name}`);
                continue;
            }
            try {
                const dataUrl = await readImageAsDataUrl(file);
                const rawBytes = await file.arrayBuffer();
                imgItems.push({
                    name: file.name,
                    type: file.type,
                    size: file.size,
                    dataUrl,
                    bytes: rawBytes
                });
            } catch (_) {
                showToast(`Could not read image: ${file.name}`);
            }
        }
        renderImgGrid();
    }

    function renderImgGrid() {
        const controls = $('imgControls');
        const grid = $('imgGrid');
        if (!imgItems.length) {
            controls.hidden = true;
            grid.innerHTML = '';
            return;
        }
        controls.hidden = false;
        $('imgSummary').textContent = `${imgItems.length} image${imgItems.length === 1 ? '' : 's'} ready`;

        grid.innerHTML = imgItems.map((item, idx) => `
            <div class="thumb-card">
                <div class="thumb-preview">
                    <img src="${item.dataUrl}" alt="${escapeHtml(item.name)}">
                </div>
                <div class="thumb-label">
                    <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escapeHtml(item.name)}">${idx + 1}. ${escapeHtml(item.name)}</span>
                </div>
                <div class="thumb-controls">
                    <button type="button" class="btn btn-ghost btn-xs" data-act="left" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''}>←</button>
                    <button type="button" class="btn btn-ghost btn-xs" data-act="right" data-idx="${idx}" ${idx === imgItems.length - 1 ? 'disabled' : ''}>→</button>
                    <button type="button" class="btn btn-ghost btn-xs btn-danger-ghost" data-act="del" data-idx="${idx}">✕</button>
                </div>
            </div>
        `).join('');

        grid.querySelectorAll('button').forEach((btn) => {
            btn.addEventListener('click', () => {
                const idx = Number(btn.dataset.idx);
                const act = btn.dataset.act;
                if (act === 'left' && idx > 0) [imgItems[idx - 1], imgItems[idx]] = [imgItems[idx], imgItems[idx - 1]];
                else if (act === 'right' && idx < imgItems.length - 1) [imgItems[idx], imgItems[idx + 1]] = [imgItems[idx + 1], imgItems[idx]];
                else if (act === 'del') imgItems.splice(idx, 1);
                renderImgGrid();
            });
        });
    }

    async function exportImagesToPdf() {
        if (!ensurePdfLib() || !imgItems.length) return;
        const sizeKey = $('imgPageSize').value;
        const orient = $('imgOrientation').value;
        const margin = Number($('imgMargin').value) || 0;

        const btn = $('imgExportBtn');
        btn.disabled = true;
        btn.textContent = 'Building PDF…';
        try {
            const doc = await window.PDFLib.PDFDocument.create();
            const PAGE_SIZES = {
                A4: [595.28, 841.89],
                Letter: [612, 792]
            };

            for (const item of imgItems) {
                let embedded;
                if (item.type === 'image/jpeg') {
                    embedded = await doc.embedJpg(item.bytes);
                } else if (item.type === 'image/png') {
                    embedded = await doc.embedPng(item.bytes);
                } else {
                    const converted = await convertDataUrlToPngBytes(item.dataUrl);
                    embedded = await doc.embedPng(converted.bytes);
                }

                const iw = embedded.width;
                const ih = embedded.height;

                if (sizeKey === 'Fit') {
                    const pw = iw + margin * 2;
                    const ph = ih + margin * 2;
                    const page = doc.addPage([pw, ph]);
                    page.drawImage(embedded, { x: margin, y: margin, width: iw, height: ih });
                } else {
                    let [pw, ph] = PAGE_SIZES[sizeKey] || PAGE_SIZES.A4;
                    if (orient === 'landscape') [pw, ph] = [ph, pw];
                    const page = doc.addPage([pw, ph]);
                    const maxW = Math.max(10, pw - margin * 2);
                    const maxH = Math.max(10, ph - margin * 2);
                    const ratio = Math.min(maxW / iw, maxH / ih);
                    const dw = iw * ratio;
                    const dh = ih * ratio;
                    page.drawImage(embedded, {
                        x: (pw - dw) / 2,
                        y: (ph - dh) / 2,
                        width: dw,
                        height: dh
                    });
                }
            }

            const bytes = await doc.save();
            downloadBytes(bytes, 'images-to-pdf.pdf');
            showToast(`Created PDF with ${imgItems.length} page${imgItems.length === 1 ? '' : 's'}!`);
        } catch (err) {
            showToast(`Image conversion failed: ${err.message}`);
        } finally {
            btn.disabled = false;
            btn.textContent = 'Create & Download PDF';
        }
    }

    // =========================================================
    // 5. PDF TO IMAGES
    // =========================================================
    const p2iState = { name: '', size: 0, pageCount: 0, bytes: null, rendered: [] };

    async function handleP2iFile(files) {
        if (!ensurePdfJs()) return;
        const file = files[0];
        if (!file) return;
        try {
            const bytes = await file.arrayBuffer();
            const doc = await window.pdfjsLib.getDocument({ data: bytes.slice(0) }).promise;
            p2iState.name = file.name;
            p2iState.size = file.size;
            p2iState.pageCount = doc.numPages;
            p2iState.bytes = bytes;
            p2iState.rendered = [];
            $('p2iInfo').innerHTML = `<span><strong>${escapeHtml(file.name)}</strong></span><span class="file-sub">${doc.numPages} pages • ${formatBytes(file.size)}</span>`;
            $('p2iControls').hidden = false;
            $('p2iGrid').innerHTML = '';
            $('p2iDownloadAllBtn').hidden = true;
        } catch (err) {
            showToast('Could not open PDF (encrypted or invalid).');
        }
    }

    async function renderPdfToImages() {
        if (!p2iState.bytes || !ensurePdfJs()) return;
        const scale = Number($('p2iScale').value) || 1.5;
        const format = $('p2iFormat').value;
        const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
        const quality = (Number($('p2iQuality').value) || 90) / 100;
        const ext = format === 'jpeg' ? 'jpg' : 'png';

        const btn = $('p2iRenderBtn');
        btn.disabled = true;
        $('p2iProgress').hidden = false;
        $('p2iGrid').innerHTML = '';
        p2iState.rendered = [];

        try {
            const doc = await window.pdfjsLib.getDocument({ data: p2iState.bytes.slice(0) }).promise;
            for (let i = 1; i <= doc.numPages; i++) {
                const pct = Math.round((i / doc.numPages) * 100);
                $('p2iProgressFill').style.width = `${pct}%`;
                $('p2iProgressText').textContent = `Rendering page ${i} of ${doc.numPages}…`;

                const page = await doc.getPage(i);
                const viewport = page.getViewport({ scale });
                const canvas = document.createElement('canvas');
                canvas.width = viewport.width;
                canvas.height = viewport.height;
                const ctx = canvas.getContext('2d');
                if (format === 'jpeg') {
                    ctx.fillStyle = '#ffffff';
                    ctx.fillRect(0, 0, canvas.width, canvas.height);
                }
                await page.render({ canvasContext: ctx, viewport }).promise;
                const dataUrl = format === 'jpeg' ? canvas.toDataURL(mime, quality) : canvas.toDataURL(mime);
                const filename = `${baseName(p2iState.name)}-page-${i}.${ext}`;
                p2iState.rendered.push({ page: i, dataUrl, filename, w: canvas.width, h: canvas.height });
            }

            $('p2iGrid').innerHTML = p2iState.rendered.map((item, idx) => `
                <div class="thumb-card">
                    <div class="thumb-preview">
                        <img src="${item.dataUrl}" alt="Page ${item.page}">
                    </div>
                    <div class="thumb-label">
                        <span>Page ${item.page}</span>
                        <span class="muted">${item.w}×${item.h}</span>
                    </div>
                    <button type="button" class="btn btn-secondary btn-xs" data-idx="${idx}">Download ${ext.toUpperCase()}</button>
                </div>
            `).join('');

            $('p2iGrid').querySelectorAll('button').forEach((b) => {
                b.addEventListener('click', () => {
                    const item = p2iState.rendered[Number(b.dataset.idx)];
                    downloadDataUrl(item.dataUrl, item.filename);
                });
            });

            $('p2iDownloadAllBtn').hidden = false;
            showToast(`Rendered ${doc.numPages} pages as ${ext.toUpperCase()}!`);
        } catch (err) {
            showToast(`Render failed: ${err.message}`);
        } finally {
            btn.disabled = false;
            $('p2iProgress').hidden = true;
        }
    }

    // Bind events
    function initEvents() {
        bindDropzone('mergeDropzone', 'mergeInput', handleMergeFiles);
        $('mergeRunBtn').addEventListener('click', runMerge);
        $('mergeClearBtn').addEventListener('click', () => {
            mergeFiles.length = 0;
            renderMergeList();
        });

        bindDropzone('splitDropzone', 'splitInput', handleSplitFile);
        $('splitRange').addEventListener('input', updateSplitPreview);
        document.querySelectorAll('[data-preset]').forEach((chip) => {
            chip.addEventListener('click', () => {
                const n = splitState.pageCount;
                if (!n) return;
                const p = chip.dataset.preset;
                if (p === 'all') $('splitRange').value = `1-${n}`;
                else if (p === 'odd') $('splitRange').value = Array.from({ length: n }, (_, i) => i + 1).filter((x) => x % 2 === 1).join(', ');
                else if (p === 'even') $('splitRange').value = Array.from({ length: n }, (_, i) => i + 1).filter((x) => x % 2 === 0).join(', ');
                else if (p === 'first-half') $('splitRange').value = `1-${Math.max(1, Math.ceil(n / 2))}`;
                else if (p === 'second-half') $('splitRange').value = `${Math.min(n, Math.ceil(n / 2) + 1)}-${n}`;
                updateSplitPreview();
            });
        });
        $('splitExtractBtn').addEventListener('click', () => extractSplit(false));
        $('splitSingleBtn').addEventListener('click', () => extractSplit(true));
        $('splitClearBtn').addEventListener('click', () => {
            splitState.bytes = null;
            $('splitControls').hidden = true;
        });

        bindDropzone('rotateDropzone', 'rotateInput', handleRotateFile);
        $('rotateAllLeftBtn').addEventListener('click', () => {
            rotateState.pages.forEach((p) => { p.rotation -= 90; });
            renderRotateGrid();
        });
        $('rotateAllRightBtn').addEventListener('click', () => {
            rotateState.pages.forEach((p) => { p.rotation += 90; });
            renderRotateGrid();
        });
        $('rotateRestoreBtn').addEventListener('click', () => {
            rotateState.pages.sort((a, b) => a.origIndex - b.origIndex);
            rotateState.pages.forEach((p) => { p.rotation = 0; p.deleted = false; });
            renderRotateGrid();
        });
        $('rotateExportBtn').addEventListener('click', exportRotatedPdf);
        $('rotateClearBtn').addEventListener('click', () => {
            rotateState.bytes = null;
            rotateState.pages = [];
            $('rotateControls').hidden = true;
            $('rotateGrid').innerHTML = '';
        });

        bindDropzone('imgDropzone', 'imgInput', handleImgFiles);
        $('imgExportBtn').addEventListener('click', exportImagesToPdf);
        $('imgClearBtn').addEventListener('click', () => {
            imgItems.length = 0;
            renderImgGrid();
        });

        bindDropzone('p2iDropzone', 'p2iInput', handleP2iFile);
        $('p2iFormat').addEventListener('change', () => {
            $('p2iQualityWrap').hidden = $('p2iFormat').value !== 'jpeg';
        });
        $('p2iQuality').addEventListener('input', () => {
            $('p2iQualityVal').textContent = `${$('p2iQuality').value}%`;
        });
        $('p2iRenderBtn').addEventListener('click', renderPdfToImages);
        $('p2iDownloadAllBtn').addEventListener('click', async () => {
            for (let i = 0; i < p2iState.rendered.length; i++) {
                const item = p2iState.rendered[i];
                downloadDataUrl(item.dataUrl, item.filename);
                if (i < p2iState.rendered.length - 1) await sleep(220);
            }
            showToast(`Started downloading ${p2iState.rendered.length} images.`);
        });
        $('p2iClearBtn').addEventListener('click', () => {
            p2iState.bytes = null;
            p2iState.rendered = [];
            $('p2iControls').hidden = true;
            $('p2iGrid').innerHTML = '';
            $('p2iDownloadAllBtn').hidden = true;
        });
    }

    initTheme();
    initTabs();
    initEvents();
})();
