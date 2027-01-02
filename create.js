// create.js — Mode "Buat": auto-detect sudut kertas putih + pure-JS perspective warp (1024x1024)
// Tanpa OpenCV.js (0 KB download tambahan, tidak bikin browser HP ngehang).

const FISH_STORAGE_BUCKET = 'fish-textures';
const FISH_TABLE_NAME = 'live_fishes';
const FISH_TEXTURE_SIZE = 1024;
const MARKER_INSET_RATIO = 0.08; // Inset sedikit dari tepi kertas agar tanda L hitam tidak ikut masuk UV

let appMode = 'cari'; // 'cari' | 'buat'
let isUploadingFish = false;
let lastSourceCanvas = null;
let manualCorners = [
    { x: 0.1, y: 0.1 }, // TL
    { x: 0.9, y: 0.1 }, // TR
    { x: 0.9, y: 0.9 }, // BR
    { x: 0.1, y: 0.9 }  // BL
];
let isManualMode = false;
let activeHandleIdx = -1;

function setAppMode(mode) {
    appMode = mode === 'buat' ? 'buat' : 'cari';

    const bowStageEl = document.getElementById('bow-stage');
    const createStageEl = document.getElementById('create-stage');
    const pillCatch = document.getElementById('pill-catch');
    const pillCaught = document.getElementById('pill-caught');
    const badge = document.getElementById('status-badge');

    if (appMode === 'buat') {
        if (bowStageEl) bowStageEl.style.display = 'none';
        if (createStageEl) createStageEl.style.display = 'flex';
        if (pillCatch) pillCatch.classList.remove('active-ready');
        if (pillCaught) pillCaught.classList.add('active-caught');
        if (badge) {
            badge.innerText = 'Mode Buat';
            badge.style.background = 'rgba(212, 163, 89, 0.35)';
            badge.style.borderColor = 'rgba(212, 163, 89, 0.85)';
            badge.style.color = '#fff';
        }
    } else {
        if (bowStageEl) bowStageEl.style.display = 'flex';
        if (createStageEl) createStageEl.style.display = 'none';
        if (pillCaught) pillCaught.classList.remove('active-caught');
        if (pillCatch) pillCatch.classList.add('active-ready');
        if (typeof refreshActionState === 'function') refreshActionState();
    }
}

function resetCreateStage() {
    isManualMode = false;
    activeHandleIdx = -1;
    document.getElementById('create-step-capture').style.display = 'flex';
    document.getElementById('create-step-preview').style.display = 'none';
    document.getElementById('manual-crop-canvas').style.display = 'none';
    document.getElementById('manual-overlay').style.display = 'none';
    document.getElementById('manual-handles').style.display = 'none';
    document.getElementById('fish-capture-canvas').style.display = 'block';
    document.getElementById('btn-toggle-manual').style.display = 'none';
    document.getElementById('btn-send-fish').innerText = 'Kirim Ikan ke Akuarium';
    document.getElementById('btn-send-fish').disabled = false;
}

function captureFishFromCamera() {
    if (isUploadingFish) return;
    if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth) {
        showHint('Kamera belum siap. Tunggu sebentar lalu coba lagi.');
        return;
    }
    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = videoEl.videoWidth;
    srcCanvas.height = videoEl.videoHeight;
    srcCanvas.getContext('2d').drawImage(videoEl, 0, 0);
    processSourceImage(srcCanvas);
}

function handleFishGalleryFile(event) {
    const file = event.target.files && event.target.files[0];
    if (!file || isUploadingFish) return;

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
        const srcCanvas = document.createElement('canvas');
        const maxDim = 1280;
        const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
        srcCanvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        srcCanvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        srcCanvas.getContext('2d').drawImage(img, 0, 0, srcCanvas.width, srcCanvas.height);
        URL.revokeObjectURL(objectUrl);
        processSourceImage(srcCanvas);
    };
    img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        showHint('Gambar tidak bisa dibaca. Gunakan JPG/PNG/WebP.');
    };
    img.src = objectUrl;
    event.target.value = '';
}

// Deteksi cepat 4 sudut kertas putih memakai flood-fill dari tengah (abaikan pantulan/ikon di luar kertas)
function detectPaperCornersFast(srcCanvas) {
    const dw = 180;
    const dh = Math.max(1, Math.round(srcCanvas.height * (dw / srcCanvas.width)));
    const tmp = document.createElement('canvas');
    tmp.width = dw;
    tmp.height = dh;
    const tctx = tmp.getContext('2d', { willReadFrequently: true });
    tctx.drawImage(srcCanvas, 0, 0, dw, dh);
    const data = tctx.getImageData(0, 0, dw, dh).data;

    // Hitung ambang kecerahan berdasarkan area tengah (tempat kertas berada)
    let centerSum = 0;
    let centerCount = 0;
    const cx0 = Math.floor(dw * 0.35), cx1 = Math.floor(dw * 0.65);
    const cy0 = Math.floor(dh * 0.35), cy1 = Math.floor(dh * 0.65);
    for (let y = cy0; y < cy1; y++) {
        for (let x = cx0; x < cx1; x++) {
            const idx = (y * dw + x) * 4;
            centerSum += 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
            centerCount++;
        }
    }
    const centerAvg = centerSum / Math.max(1, centerCount);
    const thresh = Math.max(135, centerAvg * 0.72);

    // Mask biner piksel terang
    const bright = new Uint8Array(dw * dh);
    for (let y = 0; y < dh; y++) {
        for (let x = 0; x < dw; x++) {
            const idx = (y * dw + x) * 4;
            const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
            if (lum >= thresh) bright[y * dw + x] = 1;
        }
    }

    // Flood-fill (BFS) dari area tengah agar hanya mengambil blob kertas utama
    const visited = new Uint8Array(dw * dh);
    const qx = new Int32Array(dw * dh);
    const qy = new Int32Array(dw * dh);
    let head = 0, tail = 0;

    // Cari titik awal terang terdekat di sekitar tengah gambar
    const midX = Math.floor(dw / 2);
    const midY = Math.floor(dh / 2);
    for (let dy = -12; dy <= 12; dy += 4) {
        for (let dx = -12; dx <= 12; dx += 4) {
            const sx = midX + dx, sy = midY + dy;
            if (sx >= 0 && sx < dw && sy >= 0 && sy < dh) {
                const pos = sy * dw + sx;
                if (bright[pos] && !visited[pos]) {
                    visited[pos] = 1;
                    qx[tail] = sx; qy[tail] = sy; tail++;
                }
            }
        }
    }

    if (tail === 0) return null;

    let tl = null, tr = null, br = null, bl = null;
    let minSum = Infinity, maxSum = -Infinity;
    let minDiff = Infinity, maxDiff = -Infinity;

    while (head < tail) {
        const x = qx[head], y = qy[head];
        head++;

        const sum = x + y;
        const diff = x - y;
        if (sum < minSum) { minSum = sum; tl = { x, y }; }
        if (sum > maxSum) { maxSum = sum; br = { x, y }; }
        if (diff > maxDiff) { maxDiff = diff; tr = { x, y }; }
        if (diff < minDiff) { minDiff = diff; bl = { x, y }; }

        // 4-neighbor expansion
        if (x > 0) { const p = y * dw + (x - 1); if (bright[p] && !visited[p]) { visited[p] = 1; qx[tail] = x - 1; qy[tail] = y; tail++; } }
        if (x < dw - 1) { const p = y * dw + (x + 1); if (bright[p] && !visited[p]) { visited[p] = 1; qx[tail] = x + 1; qy[tail] = y; tail++; } }
        if (y > 0) { const p = (y - 1) * dw + x; if (bright[p] && !visited[p]) { visited[p] = 1; qx[tail] = x; qy[tail] = y - 1; tail++; } }
        if (y < dh - 1) { const p = (y + 1) * dw + x; if (bright[p] && !visited[p]) { visited[p] = 1; qx[tail] = x; qy[tail] = y + 1; tail++; } }
    }

    const ratio = tail / (dw * dh);
    if (!tl || !tr || !br || !bl || ratio < 0.12 || ratio > 0.96) {
        return null;
    }

    // Normalisasi ke [0..1] dan inset sedikit agar tanda L hitam tidak ikut masuk
    const cx = (tl.x + tr.x + br.x + bl.x) / 4;
    const cy = (tl.y + tr.y + br.y + bl.y) / 4;
    const inset = (p) => ({
        x: Math.min(0.99, Math.max(0.01, (p.x + (cx - p.x) * MARKER_INSET_RATIO) / dw)),
        y: Math.min(0.99, Math.max(0.01, (p.y + (cy - p.y) * MARKER_INSET_RATIO) / dh))
    });

    return [inset(tl), inset(tr), inset(br), inset(bl)];
}

// Pure-JS perspective/bilinear warp memakai segitiga canvas agar cepat & akurat (tanpa OpenCV.js)
function warpQuadToCanvas(srcCanvas, cornersNorm, outCanvas) {
    const sw = srcCanvas.width;
    const sh = srcCanvas.height;
    const size = FISH_TEXTURE_SIZE;
    outCanvas.width = size;
    outCanvas.height = size;
    const octx = outCanvas.getContext('2d');
    octx.clearRect(0, 0, size, size);
    octx.fillStyle = '#ffffff';
    octx.fillRect(0, 0, size, size);

    const p = cornersNorm.map(c => ({ x: c.x * sw, y: c.y * sh }));
    const sctx = srcCanvas.getContext('2d', { willReadFrequently: true });
    const srcData = sctx.getImageData(0, 0, sw, sh);
    const dstImg = octx.createImageData(size, size);
    const s = srcData.data;
    const d = dstImg.data;

    const tl = p[0], tr = p[1], br = p[2], bl = p[3];

    for (let y = 0; y < size; y++) {
        const v = y / (size - 1);
        const invV = 1 - v;
        const leftX = tl.x * invV + bl.x * v;
        const leftY = tl.y * invV + bl.y * v;
        const rightX = tr.x * invV + br.x * v;
        const rightY = tr.y * invV + br.y * v;

        for (let x = 0; x < size; x++) {
            const u = x / (size - 1);
            const sx = Math.min(sw - 1, Math.max(0, Math.round(leftX + (rightX - leftX) * u)));
            const sy = Math.min(sh - 1, Math.max(0, Math.round(leftY + (rightY - leftY) * u)));
            const sIdx = (sy * sw + sx) * 4;
            const dIdx = (y * size + x) * 4;
            d[dIdx] = s[sIdx];
            d[dIdx + 1] = s[sIdx + 1];
            d[dIdx + 2] = s[sIdx + 2];
            d[dIdx + 3] = 255;
        }
    }
    octx.putImageData(dstImg, 0, 0);
}

function processSourceImage(srcCanvas) {
    lastSourceCanvas = srcCanvas;
    isManualMode = false;

    const captureStep = document.getElementById('create-step-capture');
    const previewStep = document.getElementById('create-step-preview');
    const statusEl = document.getElementById('warp-status');
    const outCanvas = document.getElementById('fish-capture-canvas');
    const manualBtn = document.getElementById('btn-toggle-manual');

    captureStep.style.display = 'none';
    previewStep.style.display = 'flex';
    outCanvas.style.display = 'block';
    document.getElementById('manual-crop-canvas').style.display = 'none';
    document.getElementById('manual-overlay').style.display = 'none';
    document.getElementById('manual-handles').style.display = 'none';
    manualBtn.style.display = 'inline-flex';
    manualBtn.innerText = 'Atur Sudut';

    const detected = detectPaperCornersFast(srcCanvas);
    if (detected) {
        manualCorners = detected;
        warpQuadToCanvas(srcCanvas, manualCorners, outCanvas);
        statusEl.innerText = 'Sudut otomatis terdeteksi (1024×1024)';
    } else {
        manualCorners = [
            { x: 0.1, y: 0.1 },
            { x: 0.9, y: 0.1 },
            { x: 0.9, y: 0.9 },
            { x: 0.1, y: 0.9 }
        ];
        statusEl.innerText = 'Sudut tidak terbaca — geser titik manual';
        enterManualMode();
    }
}

function enterManualMode() {
    if (!lastSourceCanvas) return;
    isManualMode = true;

    const outCanvas = document.getElementById('fish-capture-canvas');
    const manualCanvas = document.getElementById('manual-crop-canvas');
    const overlay = document.getElementById('manual-overlay');
    const handlesWrap = document.getElementById('manual-handles');
    const manualBtn = document.getElementById('btn-toggle-manual');
    const sendBtn = document.getElementById('btn-send-fish');

    manualCanvas.width = lastSourceCanvas.width;
    manualCanvas.height = lastSourceCanvas.height;
    manualCanvas.getContext('2d').drawImage(lastSourceCanvas, 0, 0);

    outCanvas.style.display = 'none';
    manualCanvas.style.display = 'block';
    overlay.style.display = 'block';
    handlesWrap.style.display = 'block';
    manualBtn.style.display = 'none';
    sendBtn.innerText = 'Luruskan & Kirim';

    renderManualHandles();
}

function toggleManualCorners() {
    enterManualMode();
}

function renderManualHandles() {
    const poly = document.getElementById('manual-poly');
    if (poly) {
        poly.setAttribute(
            'points',
            manualCorners.map(c => `${c.x * 100},${c.y * 100}`).join(' ')
        );
    }
    const handles = document.querySelectorAll('.corner-handle');
    handles.forEach(h => {
        const idx = Number(h.getAttribute('data-idx'));
        const pt = manualCorners[idx];
        if (pt) {
            h.style.left = `${pt.x * 100}%`;
            h.style.top = `${pt.y * 100}%`;
        }
    });
}

(function bindManualHandles() {
    const box = document.getElementById('warp-preview-box');
    if (!box) return;

    box.addEventListener('pointerdown', (e) => {
        if (!isManualMode || !e.target.classList.contains('corner-handle')) return;
        activeHandleIdx = Number(e.target.getAttribute('data-idx'));
        e.target.setPointerCapture(e.pointerId);
    });

    box.addEventListener('pointermove', (e) => {
        if (!isManualMode || activeHandleIdx < 0) return;
        const rect = box.getBoundingClientRect();
        const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
        const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
        manualCorners[activeHandleIdx] = { x, y };
        renderManualHandles();
    });

    const release = () => { activeHandleIdx = -1; };
    box.addEventListener('pointerup', release);
    box.addEventListener('pointercancel', release);
})();

function confirmAndUploadFish() {
    if (isUploadingFish) return;
    const outCanvas = document.getElementById('fish-capture-canvas');
    const statusEl = document.getElementById('warp-status');

    if (isManualMode && lastSourceCanvas) {
        warpQuadToCanvas(lastSourceCanvas, manualCorners, outCanvas);
        isManualMode = false;
        document.getElementById('manual-crop-canvas').style.display = 'none';
        document.getElementById('manual-overlay').style.display = 'none';
        document.getElementById('manual-handles').style.display = 'none';
        outCanvas.style.display = 'block';
        statusEl.innerText = 'Gambar berhasil diluruskan (1024×1024)';
    }

    outCanvas.toBlob((blob) => {
        if (!blob) {
            statusEl.innerText = 'Gagal memproses gambar.';
            return;
        }
        uploadFishBlob(blob);
    }, 'image/jpeg', 0.9);
}

async function uploadFishBlob(blob) {
    if (!db || isUploadingFish) {
        if (!db) showHint('Koneksi Supabase belum siap.');
        return;
    }

    isUploadingFish = true;
    const sendBtn = document.getElementById('btn-send-fish');
    const statusEl = document.getElementById('warp-status');
    if (sendBtn) {
        sendBtn.disabled = true;
        sendBtn.innerText = 'Mengirim...';
    }
    if (statusEl) statusEl.innerText = 'Mengirim ke akuarium...';

    try {
        const fileName = `fish_${Date.now()}.jpg`;
        const { error: uploadError } = await db.storage
            .from(FISH_STORAGE_BUCKET)
            .upload(fileName, blob, {
                contentType: 'image/jpeg',
                upsert: false
            });

        if (uploadError) throw new Error(uploadError.message);

        const { data: urlData } = db.storage
            .from(FISH_STORAGE_BUCKET)
            .getPublicUrl(fileName);

        const publicUrl = urlData && urlData.publicUrl;
        if (!publicUrl) throw new Error('Public URL tidak ditemukan.');

        const { error: insertError } = await db
            .from(FISH_TABLE_NAME)
            .insert({
                image_url: publicUrl,
                spawned: false
            });

        if (insertError) throw new Error(insertError.message);

        if (navigator.vibrate) navigator.vibrate([50, 40, 80]);
        if (statusEl) statusEl.innerText = 'Berhasil dikirim! Ikan akan muncul di layar Unity.';
        showHint('Ikan berhasil dikirim ke akuarium!');
        lastSourceCanvas = null;
        isManualMode = false;
    } catch (err) {
        if (statusEl) statusEl.innerText = 'Gagal mengirim: ' + (err.message || err);
        showHint('Gagal mengirim: ' + (err.message || err));
    } finally {
        isUploadingFish = false;
        if (sendBtn) {
            sendBtn.disabled = false;
            sendBtn.innerText = 'Kirim Ikan ke Akuarium';
        }
    }
}
