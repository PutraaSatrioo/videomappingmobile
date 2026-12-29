# AGENTS.md — Peta Proyek VideoMappingMobile (XR Budaya Indonesia)

Panduan singkat untuk AI agar tidak perlu membaca seluruh file setiap update.

## Ringkasan Proyek
Aplikasi web AR/XR berbasis kamera HP (`getUserMedia`) untuk mendeteksi fauna Indonesia memakai **YOLO11n ONNX** (`onnxruntime-web@1.20.1`, WASM 1 thread) langsung di browser. Saat target berada di tengah reticle busur, user menarik & melepas panah untuk menangkap fauna; status disinkronkan ke **Supabase** (`fauna_state`).

## Struktur File Web (root)
- `index.html` (~205 baris) — struktur DOM, modal, SVG busur, load CDN (`supabase-js@2`, `onnxruntime-web@1.20.1`), lalu `app.js`, `bow.js`, `detector.js`.
- `style.css` (~628 baris) — seluruh styling & keyframe animasi.
- `app.js` (~345 baris) — konstanta global, state, DOM refs, kredensial Supabase, `startAutoSync()`, `fetchLatestState()`, `handleDatabaseUpdate()`, `refreshActionState()`, `catchFauna()`, koleksi, toast hint, fullscreen, modal.
- `bow.js` (~215 baris) — `renderBowTension()`, `animateStringRecoil()`, `resetBowTension()`, pointer drag/release (`FIRE_THRESHOLD = 52`, `MAX_PULL = 88`), `playBowReleaseAndOrbAnimation()`.
- `detector.js` (~242 baris) — `startCamera()`, `loadDetectorModel()`, `analyzeCameraFrame()` (ONNX 320x320, conf 0.45), `renderDetectionLabels()`, `updateDetectionState()`, serta fallback warna HSV (`rgbToHsv`, `isGalaxyColor`, `analyzeColorFrame`).

## Folder `track/` & Training
- `track/badak_harimau.onnx` (~10,5 MB) — model aktif yang dimuat `index.html`.
- `track/harimau_sumatra.onnx` (~10,5 MB) — model cadangan/lama.
- `track/train_model.py` — training YOLO & ekspor ONNX (dipanggil oleh `train_gpu.bat`).
- `track/generate_from_single_image.py` — generator dataset sintetis dari PNG transparan.
- `track/augment_dataset.py` — augmentasi dataset.
- `track/badak_sumatra/`, `track/harimau_sumatra/`, `track/merak_jawa/` — sumber gambar per kelas.
- `train_gpu.bat` — menjalankan training di RTX 3050 via `.venv`.

## Konfigurasi & Pemetaan Penting
- Kelas model: `0: harimau_sumatra`, `1: badak_sumatra`, `2: merak_jawa`.
- Tabel Supabase: `fauna_state` (kolom utama: `id`, `name`, `island`, `is_caught`, `caught_at`).
- Default target: `all` (menerima Harimau & Badak).
- LocalStorage keys: `xr_supabase_url`, `xr_supabase_key`, `xr_target_id`.
- Environment Python: `.venv` (Python 3.12, `ultralytics 8.4.265`, `onnx 1.24.0`, `onnxslim`, `torch 2.16.0+cpu` — perlu CUDA wheel jika ingin pakai RTX 3050).

## Catatan Hemat Token
- Ubah tampilan/animasi → baca `style.css` saja.
- Ubah tarikan panah/animasi bola cahaya → baca `bow.js` saja.
- Ubah kamera/ONNX/fallback warna → baca `detector.js` saja.
- Ubah Supabase/koleksi/modal/state → baca `app.js` saja.
- Wajib jalankan lewat **HTTPS / `localhost`** agar kamera berfungsi.
