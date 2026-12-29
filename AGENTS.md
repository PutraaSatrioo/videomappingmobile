# AGENTS.md — Peta Proyek VideoMappingMobile (Kalana)

Panduan singkat untuk AI agar tidak perlu membaca seluruh file setiap update.

## Ringkasan Proyek
Aplikasi web AR/XR berbasis kamera HP (`getUserMedia`, ideal 640×480) untuk mendeteksi fauna Indonesia memakai **YOLO11n ONNX** (`onnxruntime-web@1.20.1`, WASM 1 thread) langsung di browser. Saat target berada di tengah reticle busur, user menarik & melepas panah untuk menangkap fauna; status disinkronkan ke **Supabase** (`fauna_state`). Di **mode Laptop/Desktop**, kamera dimatikan dan otomatis menampilkan **Dashboard Admin**.

## Struktur File Web (root)
- `index.html` — struktur DOM, modal login nama pemain (`#login-modal`), `#admin-dashboard`, SVG busur, `#arrow-trail`, `#captured-orb` + `.orb-orbit` (6 titik orbit) + `#orb-particles` (16 partikel spiral), load CDN (`supabase-js@2`, `onnxruntime-web@1.20.1`), lalu `app.js`, `bow.js`, `detector.js`, `admin.js`.
- `style.css` — styling & keyframe animasi ringan (GPU `transform3d` + `opacity`, `cubic-bezier(0.42, 0, 0.58, 1)` easy ease).
- `app.js` — konstanta global, state, kredensial Supabase (`CREDS_VERSION`), `syncDefaultCredentials()`, `initMobileFlow()`, `submitPlayerName()`, `joinPresenceChannel()`, `startAutoSync()` (polling 5s + Realtime), `fetchLatestState()`, `handleDatabaseUpdate()`, `refreshActionState()`, `catchFauna()` (kirim `caught_by` dengan fallback), koleksi, toast hint, fullscreen, modal.
- `bow.js` — `renderBowTension()`, `animateStringRecoil()`, `resetBowTension()`, pointer drag/release (`FIRE_THRESHOLD = 52`, `MAX_PULL = 88`), `playBowReleaseAndOrbAnimation()`.
- `detector.js` — `startCamera()` (640×480), `loadDetectorModel()`, `analyzeCameraFrame()` (ONNX 320×320, conf 0.45, reuse `cachedInputBuffer`, pause saat `isPulling`/`isFiringAnim`/`document.hidden`), `renderDetectionLabels()`, `updateDetectionState()`, fallback warna HSV.
- `admin.js` — `isMobileMode()`, `initAdminDashboard()`, `refreshAdminData()`, `renderOnlinePlayers()` (Realtime Presence `xr-presence`), `resetAllFauna()`.
- `fauna_schema.sql` — query SQL lengkap Supabase untuk membuat & seed tabel `public.fauna_state`, RLS, dan Realtime.
- `fauna_state.json` — cerminan schema & data awal lokal untuk backup/migrasi database.

## Folder `track/` & Training
- `track/badak_harimau.onnx` (~10,5 MB) — model aktif yang dimuat `index.html`.
- `track/harimau_sumatra.onnx` (~10,5 MB) — model cadangan/lama.
- `track/train_model.py` — training YOLO & ekspor ONNX (dipanggil oleh `train_gpu.bat`).
- `track/generate_from_single_image.py` — generator dataset sintetis dari PNG transparan.
- `track/augment_dataset.py` — augmentasi dataset.
- `track/badak_sumatra/`, `track/harimau_sumatra/`, `track/merak_jawa/` — sumber gambar per kelas.
- `train_gpu.bat` — menjalankan training di RTX 3050 via `.venv`.

## Peta Animasi Busur, Panah & Orb
Semua elemen & timing terkait busur/panah (gunakan `transform3d` + `opacity` saja agar tetap 60 FPS di HP):
- **DOM (`index.html`):** `#bow-stage`, `#bow-svg`, `#arrow-group`, `.arrow-sparkle`, `#arrow-trail`, `#captured-orb`, `.orb-orbit`, `#orb-particles`.
- **CSS (`style.css`):**
  - `#arrow-group` / `.bow-stage.firing #arrow-group` (`arrowShootUp`, `0.42s`, `cubic-bezier(0.32, 0, 0.67, 0)`, melesat ke `-680px`).
  - `#arrow-trail` / `#arrow-trail.active` (`arrowTrailFade`, `1.15s`, jejak cahaya vertikal yang tertinggal & fade out).
  - `#bow-svg` / `.bow-stage.firing #bow-svg` (`bowGlowSurge`, `0.75s`) & `.bow-stage.arrow-hidden #bow-svg` (fade out/in).
  - `#orb-particles` (`particleGather`, `1.5s`, spiral) → `#captured-orb` + `.orb-orbit` (`orbOrbitSpin`, `1.8s`).
- **JS (`bow.js`):**
  - Tarikan & getaran: `FIRE_THRESHOLD = 52`, `MAX_PULL = 88`, `navigator.vibrate(30)` saat siap tembak, `navigator.vibrate([85, 45, 160])` saat lepas.
  - Urutan di `playBowReleaseAndOrbAnimation()`: panah melesat (`0.42s`) → sembunyikan panah (`420ms`) → mulai kumpulkan partikel spiral (`850ms`) → orb tumbuh (`900ms` jeda, `1.2s` tumbuh) → tahan (`0.9s`) → lintasan curve ke inventori (`1.7s`).

## Konfigurasi & Pemetaan Penting
- Kelas model: `0: harimau_sumatra`, `1: badak_sumatra`, `2: merak_jawa`.
- Supabase URL aktif: `https://yxwotdesrbxiyhxmhdyk.supabase.co` (hanya Publishable Key di frontend; **jangan** taruh Secret Key di JS).
- Tabel Supabase: `fauna_state` (`id`, `name`, `island`, `is_caught`, `caught_at`, opsional `caught_by`).
- Realtime Presence channel: `xr-presence` (key: `playerName` / `admin-xxx`).
- LocalStorage keys: `xr_supabase_url`, `xr_supabase_key`, `xr_creds_version`, `xr_target_id`, `xr_player_name`.
- Environment Python: `.venv` (Python 3.12, `ultralytics 8.4.265`, `onnx 1.24.0`, `onnxslim`, `torch 2.16.0+cpu` — perlu CUDA wheel jika ingin pakai RTX 3050).

## Catatan Hemat Token
- Ubah tampilan/animasi → baca `style.css` saja.
- Ubah tarikan panah/urutan animasi orb → baca `bow.js` saja.
- Ubah kamera/ONNX/fallback warna → baca `detector.js` saja.
- Ubah Supabase/login nama/koleksi/state → baca `app.js` saja.
- Ubah dashboard admin/reset/online players → baca `admin.js` saja.
- Wajib jalankan lewat **HTTPS / `localhost`** agar kamera berfungsi.
