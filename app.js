        const DEFAULT_URL = 'https://yxwotdesrbxiyhxmhdyk.supabase.co';
        const DEFAULT_KEY = 'sb_publishable_DA1M1KetGyTfwoea35gWNw_UtYwOTbA';
        const CREDS_VERSION = '2026-12-29-yxwot';
        const DEFAULT_TARGET = 'all';
        const CLASS_TO_ID = { 0: 'harimau_sumatra', 1: 'badak_sumatra', 2: 'merak_jawa' };
        const FAUNA_CLASS_IDS = { harimau_sumatra: 0, badak_sumatra: 1, merak_jawa: 2 };
        const FAUNA_CLASS_NAMES = { 0: 'Harimau Sumatra', 1: 'Badak Sumatra', 2: 'Merak Jawa' };
        const DEFAULT_HINT_MSG = 'Arahkan fauna yang dipilih ke tengah layar, lalu tarik dan lepaskan anak panah untuk menangkapnya!';
        const DETECTION_MODEL_URL = './track/badak_harimau.onnx';
        const MODEL_INPUT_SIZE = 320;
        const DETECTION_CONFIDENCE = 0.45;
        const TARGET_CENTER_TOLERANCE = 0.20; // Hanya hewan di area tengah layar (reticle busur)

        let currentCenterAnimal = null; // Menyimpan hewan yang berada pas di tengah layar
        let faunaStateMap = {};         // Menyimpan data semua fauna dari Supabase
        let activeTargetFauna = null;   // Fauna yang sedang aktif dibidik di tengah layar

        // Deteksi warna HSV untuk harimau galaxy (ungu/biru/magenta)
        // Jika model ONNX tidak tersedia, fallback ke deteksi warna.
        const COLOR_DETECT_SIZE = 160; // resolusi analisis warna
        const COLOR_MIN_RATIO = 0.03;  // minimal 3% piksel berwarna galaxy
        const COLOR_CENTER_WEIGHT = 0.6; // area tengah harus punya konsentrasi warna

        let db = null;
        let isAdminMode = false;
        let presenceChannel = null;
        let playerName = localStorage.getItem('xr_player_name') || '';
        let myCollection = [];
        let currentTargetId = localStorage.getItem('xr_target_id') || DEFAULT_TARGET;
        let currentFauna = null;
        let isObjectDetected = false;
        let isCatchingNow = false;
        let isFiringAnim = false;
        let hintTimeout = null;
        let detectorSession = null;
        let isAnalyzingFrame = false;
        let modelLoadFailed = false;
        let useColorFallback = false;
        let consecutiveNoDetect = 0;
        let consecutiveColorDetect = 0;

        // Variabel interaksi tarik panah ke bawah
        let isPulling = false;
        let pullStartY = 0;
        let currentPull = 0;
        let hasTriggeredReadyHaptic = false;
        let recoilFrameId = null;
        const FIRE_THRESHOLD = 52;
        const MAX_PULL = 88;

        const videoEl = document.getElementById('camera-feed');
        const canvasEl = document.getElementById('vision-canvas');
        const ctx = canvasEl.getContext('2d', {
            willReadFrequently: true
        });

        const bowStage = document.getElementById('bow-stage');
        const arrowGroup = document.getElementById('arrow-group');
        const bowString = document.getElementById('bow-string');
        const bowLimbOuter = document.getElementById('bow-limb-outer');
        const bowLimbInner = document.getElementById('bow-limb-inner');
        const bowTipLeft = document.getElementById('bow-tip-left');
        const bowTipRight = document.getElementById('bow-tip-right');

        // Menggambar kelenturan busur & tali

        function initMobileFlow() {
            const savedName = (localStorage.getItem('xr_player_name') || '').trim();
            if (savedName) {
                playerName = savedName;
                startCamera();
                loadCredentials();
            } else {
                const loginModal = document.getElementById('login-modal');
                if (loginModal) loginModal.style.display = 'flex';
            }
        }

        function submitPlayerName() {
            const input = document.getElementById('input-player-name');
            const nameVal = (input ? input.value : '').trim();
            if (!nameVal) {
                alert('Masukkan nama kamu terlebih dahulu.');
                return;
            }
            playerName = nameVal;
            localStorage.setItem('xr_player_name', playerName);
            const loginModal = document.getElementById('login-modal');
            if (loginModal) loginModal.style.display = 'none';
            startCamera();
            loadCredentials();
        }

        function syncDefaultCredentials() {
            if (localStorage.getItem('xr_creds_version') !== CREDS_VERSION) {
                localStorage.setItem('xr_supabase_url', DEFAULT_URL);
                localStorage.setItem('xr_supabase_key', DEFAULT_KEY);
                localStorage.setItem('xr_creds_version', CREDS_VERSION);
            }
        }

        function loadCredentials() {
            syncDefaultCredentials();
            const savedUrl = localStorage.getItem('xr_supabase_url') || DEFAULT_URL;
            const savedKey = localStorage.getItem('xr_supabase_key') || DEFAULT_KEY;
            let savedTarget = localStorage.getItem('xr_target_id');
            // Jika belum diatur atau masih settingan lama, defaultkan ke 'all' agar badak langsung bisa dideteksi & ditangkap
            if (!savedTarget || savedTarget === 'harimau_sumatra') {
                savedTarget = DEFAULT_TARGET;
                localStorage.setItem('xr_target_id', DEFAULT_TARGET);
            }

            document.getElementById('input-url').value = savedUrl;
            document.getElementById('input-key').value = savedKey;
            document.getElementById('input-target').value = savedTarget;

            currentTargetId = savedTarget;
            db = window.supabase.createClient(savedUrl, savedKey);
            startAutoSync();
            joinPresenceChannel();
        }

        function joinPresenceChannel() {
            if (!db) return;
            presenceChannel = db.channel('xr-presence', {
                config: { presence: { key: playerName } }
            });
            presenceChannel.subscribe(async (status) => {
                if (status === 'SUBSCRIBED') {
                    await presenceChannel.track({
                        name: playerName,
                        device: isAdminMode ? 'admin' : 'mobile',
                        status: isAdminMode ? 'monitoring' : 'bermain',
                        joined_at: new Date().toISOString()
                    });
                }
            });
        }

        function saveCredentials() {
            const urlVal = document.getElementById('input-url').value.trim().replace(/\/$/, '');
            const keyVal = document.getElementById('input-key').value.trim();
            const targetVal = document.getElementById('input-target').value.trim() || DEFAULT_TARGET;

            if (!urlVal.startsWith('https://')) {
                alert('Masukkan Supabase Project URL yang valid (diawali https://)');
                return;
            }

            localStorage.setItem('xr_supabase_url', urlVal);
            localStorage.setItem('xr_supabase_key', keyVal);
            localStorage.setItem('xr_target_id', targetVal);
            location.reload();
        }

        function startAutoSync() {
            fetchLatestState();
            setInterval(() => {
                if (!isCatchingNow && !isPulling && !isFiringAnim && !document.hidden) fetchLatestState();
            }, 5000);

            db.channel('fauna-updates')
                .on('postgres_changes', {
                    event: 'UPDATE',
                    schema: 'public',
                    table: 'fauna_state'
                }, payload => {
                    if (payload.new && !isCatchingNow && !isFiringAnim) {
                        handleDatabaseUpdate(payload.new, false);
                    }
                })
                .subscribe();
        }

        async function fetchLatestState() {
            const {
                data,
                error
            } = await db
                .from('fauna_state')
                .select('*');

            if (error) {
                document.getElementById('status-badge').innerText = 'Koneksi Gagal';
                return;
            }

            if (data && Array.isArray(data)) {
                data.forEach(item => {
                    faunaStateMap[item.id] = item;
                    if (item.is_caught) {
                        addToCollection(item);
                    } else {
                        removeFromCollection(item.id);
                    }
                });
                if (!currentFauna && data.length > 0) {
                    currentFauna = faunaStateMap['harimau_sumatra'] || data[0];
                }
                if (!isFiringAnim && !isPulling) {
                    refreshActionState();
                }
            }
        }

        function handleDatabaseUpdate(fauna, fromLocalCatch) {
            const wasCaught = faunaStateMap[fauna.id] ? faunaStateMap[fauna.id].is_caught : null;
            faunaStateMap[fauna.id] = fauna;
            if (activeTargetFauna && activeTargetFauna.id === fauna.id) {
                activeTargetFauna = fauna;
            }
            if (currentFauna && currentFauna.id === fauna.id) {
                currentFauna = fauna;
            }

            if (fauna.is_caught) {
                addToCollection(fauna);
                if (!isFiringAnim) {
                    refreshActionState();
                }
                if (!fromLocalCatch && wasCaught === false && !isFiringAnim && activeTargetFauna?.id === fauna.id) {
                    arrowGroup.style.setProperty('--release-y', '16px');
                    playBowReleaseAndOrbAnimation();
                }
            } else {
                removeFromCollection(fauna.id);
                if (!isFiringAnim) {
                    refreshActionState();
                }
            }
        }

        function refreshActionState() {
            const pillCatch = document.getElementById('pill-catch');
            const pillCaught = document.getElementById('pill-caught');
            const badge = document.getElementById('status-badge');
            const targetText = document.getElementById('target-text');

            targetText.classList.remove('fire-ready');

            // 1. Nama hewan di tengah atas menyesuaikan hewan yang ada di tengah layar (statis di UI, tanpa emot)
            if (currentCenterAnimal) {
                const centerName = FAUNA_CLASS_NAMES[currentCenterAnimal.cls] || 'Fauna';
                badge.innerText = centerName;
                badge.style.background = isObjectDetected ? 'rgba(16, 185, 129, 0.45)' : 'rgba(239, 68, 68, 0.45)';
                badge.style.borderColor = isObjectDetected ? 'rgba(52, 211, 153, 0.85)' : 'rgba(248, 113, 113, 0.85)';
                badge.style.color = '#fff';
            } else {
                const activeFauna = activeTargetFauna || currentFauna;
                badge.innerText = activeFauna ? (activeFauna.island || 'Sumatra') : 'Sumatra';
                badge.style.background = 'rgba(0, 0, 0, 0.35)';
                badge.style.borderColor = 'rgba(255, 255, 255, 0.18)';
                badge.style.color = 'rgba(255, 255, 255, 0.85)';
            }

            // Tentukan fauna aktif untuk status indikator tertangkap
            const targetAnimal = activeTargetFauna || (currentCenterAnimal ? faunaStateMap[CLASS_TO_ID[currentCenterAnimal.cls]] : null) || currentFauna;
            const isTargetCaught = targetAnimal && (faunaStateMap[targetAnimal.id]?.is_caught || targetAnimal.is_caught);

            if (isTargetCaught) {
                pillCaught.classList.add('active-caught');
            } else {
                pillCaught.classList.remove('active-caught');
            }

            // 2. Logika busur panah & teks instruksi
            if (isObjectDetected && activeTargetFauna) {
                // Hewan di tengah adalah target yang tepat (Badak atau Harimau) -> BUSUR MENYALA HIJAU
                bowStage.classList.add('detected');
                pillCatch.classList.add('active-ready');
                if (activeTargetFauna.is_caught) {
                    targetText.innerText = `${activeTargetFauna.name} sudah tertangkap!`;
                } else {
                    targetText.innerText = `Tarik panah ke bawah untuk menangkap ${activeTargetFauna.name}!`;
                }
            } else if (currentCenterAnimal) {
                // Ada hewan di tengah tetapi bukan target yang dipilih
                const centerName = FAUNA_CLASS_NAMES[currentCenterAnimal.cls] || 'Fauna';
                bowStage.classList.remove('detected');
                pillCatch.classList.remove('active-ready');
                targetText.innerText = `Bukan target! Ini ${centerName}`;
            } else {
                // Tidak ada hewan di tengah (kosong atau hanya di samping layar)
                bowStage.classList.remove('detected');
                pillCatch.classList.remove('active-ready');
                const defaultName = (currentTargetId !== 'all' && currentFauna) ? currentFauna.name : 'fauna';
                targetText.innerText = `Arahkan panah ke ${defaultName}`;
            }
        }


        async function catchFauna() {
            if (!db || isCatchingNow || !isObjectDetected) return;

            isCatchingNow = true;

            // Target ID yang ditangkap sesuai dengan hewan yang sedang di-lock di tengah kamera
            const targetIdToCatch = activeTargetFauna ? activeTargetFauna.id : (currentCenterAnimal ? CLASS_TO_ID[currentCenterAnimal.cls] : (currentTargetId !== 'all' ? currentTargetId : 'harimau_sumatra'));

            let {
                data,
                error
            } = await db
                .from('fauna_state')
                .update({
                    is_caught: true,
                    caught_at: new Date().toISOString(),
                    caught_by: playerName || 'Pemain'
                })
                .eq('id', targetIdToCatch)
                .select()
                .single();

            // Fallback jika kolom caught_by belum ditambahkan di Supabase
            if (error && error.message && error.message.toLowerCase().includes('caught_by')) {
                const retry = await db
                    .from('fauna_state')
                    .update({
                        is_caught: true,
                        caught_at: new Date().toISOString()
                    })
                    .eq('id', targetIdToCatch)
                    .select()
                    .single();
                data = retry.data;
                error = retry.error;
            }

            isCatchingNow = false;

            if (error) {
                alert('Gagal menangkap: ' + error.message);
            } else if (data) {
                handleDatabaseUpdate(data, true);
            }
        }

        function addToCollection(fauna) {
            if (!myCollection.some(item => item.id === fauna.id)) {
                myCollection.push(fauna);
                if (!isFiringAnim) renderCollection();
            }
        }

        function removeFromCollection(id) {
            const prevLen = myCollection.length;
            myCollection = myCollection.filter(item => item.id !== id);
            if (myCollection.length !== prevLen && !isFiringAnim) renderCollection();
        }

        function renderCollection() {
            document.getElementById('count-label').innerText = `${myCollection.length}/2`;
            const listEl = document.getElementById('collection-list');
            if (myCollection.length === 0) {
                listEl.innerHTML = '<p style="color: #94a3b8; font-size: 13px;">Belum ada fauna yang tertangkap.</p>';
                return;
            }
            listEl.innerHTML = myCollection.map(item => `
        <div class="card-item">
          <h3>${item.name}</h3>
          <p>Asal Wilayah: Pulau ${item.island}</p>
        </div>
      `).join('');
        }

        function showHint(customMessage) {
            const toast = document.getElementById('hint-toast');
            toast.innerText = customMessage || DEFAULT_HINT_MSG;
            toast.classList.add('show');
            clearTimeout(hintTimeout);
            hintTimeout = setTimeout(() => {
                toast.classList.remove('show');
            }, 3200);
        }

        // Fitur Full Screen (Layar Penuh)
        function toggleFullScreen() {
            const doc = window.document;
            const docEl = doc.documentElement;

            const requestFullScreen = docEl.requestFullscreen || docEl.mozRequestFullScreen || docEl.webkitRequestFullScreen || docEl.msRequestFullscreen;
            const cancelFullScreen = doc.exitFullscreen || doc.mozCancelFullScreen || doc.webkitExitFullscreen || doc.msExitFullscreen;
            const isFullScreen = doc.fullscreenElement || doc.mozFullScreenElement || doc.webkitFullscreenElement || doc.msFullscreenElement;

            if (!isFullScreen) {
                if (requestFullScreen) {
                    const promise = requestFullScreen.call(docEl);
                    if (promise && typeof promise.catch === 'function') {
                        promise.catch(() => {
                            showHint('Browser membatasi layar penuh otomatis. Pilih "Tambah ke Layar Utama" di menu browser untuk mode penuh.');
                        });
                    }
                } else {
                    showHint('Pilih "Tambah ke Layar Utama" di menu browser Safari untuk mode layar penuh.');
                }
            } else {
                if (cancelFullScreen) {
                    cancelFullScreen.call(doc);
                }
            }
        }

        function updateFullscreenIcon() {
            const isFullScreen = document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement || document.msFullscreenElement;
            const enterIcon = document.getElementById('icon-fs-enter');
            const exitIcon = document.getElementById('icon-fs-exit');
            if (enterIcon && exitIcon) {
                enterIcon.style.display = isFullScreen ? 'none' : 'block';
                exitIcon.style.display = isFullScreen ? 'block' : 'none';
            }
        }

        document.addEventListener('fullscreenchange', updateFullscreenIcon);
        document.addEventListener('webkitfullscreenchange', updateFullscreenIcon);

        function toggleSettings(show) {
            document.getElementById('settings-modal').style.display = show ? 'flex' : 'none';
        }

        function toggleCollection(show) {
            document.getElementById('inventory-modal').style.display = show ? 'flex' : 'none';
        }

