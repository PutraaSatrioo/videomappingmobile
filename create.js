// create.js — Mode "Buat": capture foto gambar ikan dari kertas (center-crop 2048x2048) dan upload ke Supabase

const FISH_STORAGE_BUCKET = 'fish-textures';
const FISH_TABLE_NAME = 'live_fishes';
const FISH_TEXTURE_SIZE = 2048;

let appMode = 'cari'; // 'cari' | 'buat'
let isUploadingFish = false;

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

    const canvas = document.getElementById('fish-capture-canvas');
    drawSquareCenterCrop(videoEl, videoEl.videoWidth, videoEl.videoHeight, canvas);

    canvas.toBlob((blob) => {
        if (!blob) {
            showHint('Gagal memproses foto dari kamera.');
            return;
        }
        uploadFishBlob(blob);
    }, 'image/jpeg', 0.9);
}

function handleFishGalleryFile(event) {
    const file = event.target.files && event.target.files[0];
    if (!file || isUploadingFish) return;

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
        const canvas = document.getElementById('fish-capture-canvas');
        drawSquareCenterCrop(img, img.naturalWidth, img.naturalHeight, canvas);
        URL.revokeObjectURL(objectUrl);

        canvas.toBlob((blob) => {
            if (!blob) {
                showHint('Gagal memproses gambar dari galeri.');
                return;
            }
            uploadFishBlob(blob);
        }, 'image/jpeg', 0.9);
    };
    img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        showHint('Gambar tidak bisa dibaca. Gunakan JPG/PNG/WebP.');
    };
    img.src = objectUrl;
    event.target.value = '';
}

async function uploadFishBlob(blob) {
    if (!db || isUploadingFish) {
        if (!db) showHint('Koneksi Supabase belum siap.');
        return;
    }

    isUploadingFish = true;
    const captureBtn = document.getElementById('btn-capture-fish');
    const guide = document.getElementById('create-guide');
    if (captureBtn) captureBtn.disabled = true;
    if (guide) guide.innerText = 'Mengirim ikan ke akuarium...';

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
        if (guide) guide.innerText = 'Berhasil! Ikan akan muncul di layar Unity.';
        showHint('Ikan berhasil dikirim ke akuarium!');
    } catch (err) {
        if (guide) guide.innerText = 'Gagal mengirim. Coba foto ulang.';
        showHint('Gagal mengirim: ' + (err.message || err));
    } finally {
        isUploadingFish = false;
        if (captureBtn) captureBtn.disabled = false;
    }
}
