// create.js — Mode "Buat": auto-tracking 4 tanda sudut hitam (OpenCV.js lazy-load),
// perspective warp ke 2048x2048, fallback geser titik manual, dan upload ke Supabase.

const FISH_STORAGE_BUCKET = 'fish-textures';
const FISH_TABLE_NAME = 'live_fishes';
const FISH_TEXTURE_SIZE = 2048;
const OPENCV_CDN_URL = 'https://docs.opencv.org/4.10.0/opencv.js';

let appMode = 'cari'; // 'cari' | 'buat'
let isUploadingFish = false;
let opencvLoadingPromise = null;
let lastSourceCanvas = null; // Menyimpan foto asli untuk re-warp manual
let manualCorners = [
    { x: 0.1, y: 0.1 }, // TL
    { x: 0.9, y: 0.1 }, // TR
    { x: 0.9, y: 0.9 }, // BR
    { x: 0.1, y: 0.9 }  // BL
];
let isManualMode = false;
let activeHandleIdx = -1;

function loadOpenCVLazy() {
    if (window.cv && window.cv.Mat) return Promise.resolve(window.cv);
    if (opencvLoadingPromise) return opencvLoadingPromise;

    opencvLoadingPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = OPENCV_CDN_URL;
        script.async = true;
        script.onload = () => {
            if (window.cv && window.cv.Mat) {
                resolve(window.cv);
            } else if (window.cv) {
                window.cv.onRuntimeInitialized = () => resolve(window.cv);
            } else {
                reject(new Error('OpenCV gagal inisialisasi.'));
            }
        };
        script.onerror = () => {
            opencvLoadingPromise = null;
            reject(new Error('OpenCV gagal dimuat.'));
        };
        document.head.appendChild(script);
    });
    return opencvLoadingPromise;
}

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
        // Mulai muat OpenCV.js di background saat user masuk mode Buat
        loadOpenCVLazy().catch(() => {});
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

function drawSquareCenterCrop(source, srcW, srcH, canvas) {
    const ctx2d = canvas.getContext('2d');
    const side = Math.min(srcW, srcH);
    const sx = (srcW - side) / 2;
    const sy = (srcH - side) / 2;
    ctx2d.clearRect(0, 0, FISH_TEXTURE_SIZE, FISH_TEXTURE_SIZE);
    ctx2d.drawImage(source, sx, sy, side, side, 0, 0, FISH_TEXTURE_SIZE, FISH_TEXTURE_SIZE);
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
        // Batasi sisi terpanjang sumber ke 1600px agar deteksi OpenCV ringan di HP
        const maxDim = 1600;
        const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
        srcCanvas.width = Math.round(img.naturalWidth * scale);
        srcCanvas.height = Math.round(img.naturalHeight * scale);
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

function detectFourCornerMarkers(srcCanvas) {
    const cv = window.cv;
    const src = cv.imread(srcCanvas);
    const gray = new cv.Mat();
    const thresh = new cv.Mat();
    const contours = new cv.MatVector();
    const hierarchy = new cv.Mat();

    try {
        const w = src.cols;
        const h = src.rows;
        const minArea = (w * h) * 0.0005;
        const maxArea = (w * h) * 0.08;

        cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
        cv.adaptiveThreshold(gray, thresh, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY_INV, 25, 10);
        cv.findContours(thresh, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);

        // Kelompokkan kandidat kontur marker hitam ke 4 kuadran
        const quadrants = { tl: null, tr: null, br: null, bl: null };
        const bestDist = { tl: Infinity, tr: Infinity, br: Infinity, bl: Infinity };

        for (let i = 0; i < contours.size(); i++) {
            const c = contours.get(i);
            const area = cv.contourArea(c);
            if (area >= minArea && area <= maxArea) {
                const rect = cv.boundingRect(c);
                const aspect = rect.width / Math.max(1, rect.height);
                if (aspect >= 0.4 && aspect <= 2.5) {
                    const cx = rect.x + rect.width / 2;
                    const cy = rect.y + rect.height / 2;

                    const isLeft = cx < w * 0.5;
                    const isTop = cy < h * 0.5;
                    const qKey = isTop ? (isLeft ? 'tl' : 'tr') : (isLeft ? 'bl' : 'br');
                    const cornerX = isLeft ? 0 : w;
                    const cornerY = isTop ? 0 : h;
                    const dist = Math.hypot(cx - cornerX, cy - cornerY);

                    if (dist < bestDist[qKey]) {
                        bestDist[qKey] = dist;
                        quadrants[qKey] = { x: cx / w, y: cy / h };
                    }
                }
            }
            c.delete();
        }

        if (quadrants.tl && quadrants.tr && quadrants.br && quadrants.bl) {
            return [quadrants.tl, quadrants.tr, quadrants.br, quadrants.bl];
        }
        return null;
    } finally {
        src.delete();
        gray.delete();
        thresh.delete();
        contours.delete();
        hierarchy.delete();
    }
}

function warpWithCorners(srcCanvas, cornersNorm, outCanvas) {
    const cv = window.cv;
    const w = srcCanvas.width;
    const h = srcCanvas.height;
    const src = cv.imread(srcCanvas);
    const dst = new cv.Mat();
    const srcPts = cv.matFromArray(4, 1, cv.CV_32FC2, [
        cornersNorm[0].x * w, cornersNorm[0].y * h,
        cornersNorm[1].x * w, cornersNorm[1].y * h,
        cornersNorm[2].x * w, cornersNorm[2].y * h,
        cornersNorm[3].x * w, cornersNorm[3].y * h
    ]);
    const dstPts = cv.matFromArray(4, 1, cv.CV_32FC2, [
        0, 0,
        FISH_TEXTURE_SIZE, 0,
        FISH_TEXTURE_SIZE, FISH_TEXTURE_SIZE,
        0, FISH_TEXTURE_SIZE
    ]);
    const M = cv.getPerspectiveTransform(srcPts, dstPts);

    try {
        cv.warpPerspective(src, dst, M, new cv.Size(FISH_TEXTURE_SIZE, FISH_TEXTURE_SIZE));
        cv.imshow(outCanvas, dst);
    } finally {
        src.delete();
        dst.delete();
        srcPts.delete();
        dstPts.delete();
        M.delete();
    }
}

async function processSourceImage(srcCanvas) {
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
    manualBtn.style.display = 'none';

    // Tampilkan center-crop dulu sambil menunggu deteksi sudut
    drawSquareCenterCrop(srcCanvas, srcCanvas.width, srcCanvas.height, outCanvas);
    statusEl.innerText = 'Mendeteksi sudut...';

    // Beri 1 frame agar UI sempat merender sebelum OpenCV bekerja
    await new Promise(r => setTimeout(r, 40));

    try {
        await loadOpenCVLazy();
        // Deteksi sudut pada salinan kecil (maks 640px) agar HP tidak ngehang
        const detectCanvas = document.createElement('canvas');
        const detScale = Math.min(1, 640 / Math.max(srcCanvas.width, srcCanvas.height));
        detectCanvas.width = Math.max(1, Math.round(srcCanvas.width * detScale));
        detectCanvas.height = Math.max(1, Math.round(srcCanvas.height * detScale));
        detectCanvas.getContext('2d').drawImage(srcCanvas, 0, 0, detectCanvas.width, detectCanvas.height);

        const corners = detectFourCornerMarkers(detectCanvas);
        manualBtn.style.display = 'inline-flex';
        manualBtn.innerText = 'Atur Sudut';

        if (corners) {
            manualCorners = corners;
            warpWithCorners(srcCanvas, corners, outCanvas);
            statusEl.innerText = 'Gambar berhasil diluruskan (2048×2048)';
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
    } catch (err) {
        statusEl.innerText = 'OpenCV gagal dimuat — memakai center-crop 2048×2048';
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

    if (isManualMode && lastSourceCanvas && window.cv && window.cv.Mat) {
        warpWithCorners(lastSourceCanvas, manualCorners, outCanvas);
        isManualMode = false;
        document.getElementById('manual-crop-canvas').style.display = 'none';
        document.getElementById('manual-overlay').style.display = 'none';
        document.getElementById('manual-handles').style.display = 'none';
        outCanvas.style.display = 'block';
        statusEl.innerText = 'Gambar berhasil diluruskan (2048×2048)';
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
        // Bebaskan memori canvas sumber agar HP tetap ringan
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
