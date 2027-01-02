        async function startCamera() {
            try {
                try {
                    await loadDetectorModel();
                } catch (modelError) {
                    modelLoadFailed = true;
                    useColorFallback = true;
                    console.warn('Model ONNX gagal dimuat, menggunakan deteksi warna sebagai fallback.', modelError.message);
                }
                const stream = await navigator.mediaDevices.getUserMedia({
                    video: {
                        facingMode: 'environment',
                        width: { ideal: 640 },
                        height: { ideal: 480 }
                    },
                    audio: false
                });
                videoEl.srcObject = stream;
                videoEl.onloadedmetadata = () => {
                    if (useColorFallback) {
                        setInterval(analyzeColorFrame, 250);
                        console.info('Deteksi warna aktif (fallback, setiap 250ms).');
                    } else {
                        setInterval(analyzeCameraFrame, 220);
                        console.info('Deteksi ONNX aktif setiap 220ms.');
                    }
                };
            } catch (err) {
                console.error('Gagal membuka kamera:', err);
                alert('Gagal membuka kamera. Pastikan halaman dibuka melalui HTTPS.');
            }
        }

        async function loadDetectorModel() {
            if (!window.ort) throw new Error('ONNX Runtime Web gagal dimuat. Periksa koneksi internet.');
            try {
                ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/';
                ort.env.wasm.numThreads = 1;
                detectorSession = await ort.InferenceSession.create(DETECTION_MODEL_URL, {
                    executionProviders: ['wasm'],
                    graphOptimizationLevel: 'all'
                });
                console.info('Model deteksi badak dan harimau siap.');
            } catch (error) {
                document.getElementById('target-text').innerText = 'Model belum tersedia. Jalankan training terlebih dahulu.';
                console.error(`Tidak bisa memuat model ${DETECTION_MODEL_URL}:`, error);
                throw error;
            }
        }

        let cachedInputBuffer = null;

        async function analyzeCameraFrame() {
            if (!detectorSession || videoEl.readyState < 2 || isAnalyzingFrame || isPulling || isFiringAnim || document.hidden || (typeof appMode !== 'undefined' && appMode === 'buat')) return;
            isAnalyzingFrame = true;
            try {
                const size = MODEL_INPUT_SIZE;
                if (canvasEl.width !== size || canvasEl.height !== size) {
                    canvasEl.width = size;
                    canvasEl.height = size;
                }
                ctx.drawImage(videoEl, 0, 0, size, size);
                const rgba = ctx.getImageData(0, 0, size, size).data;
                const planeSize = size * size;
                if (!cachedInputBuffer || cachedInputBuffer.length !== planeSize * 3) {
                    cachedInputBuffer = new Float32Array(planeSize * 3);
                }
                const input = cachedInputBuffer;
                for (let i = 0; i < planeSize; i++) {
                    input[i] = rgba[i * 4] / 255;
                    input[planeSize + i] = rgba[i * 4 + 1] / 255;
                    input[planeSize * 2 + i] = rgba[i * 4 + 2] / 255;
                }
                const outputs = await detectorSession.run({ [detectorSession.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, size, size]) });
                const output = outputs[detectorSession.outputNames[0]], d = output.data, dims = output.dims;
                const rows = dims.length === 2 && dims[1] === 6 ? dims[0] : dims.length === 3 && dims[0] === 1 && dims[2] === 6 ? dims[1] : 0;
                const found = [];
                for (let i = 0; i < rows; i++) {
                    const base = i * 6, conf = d[base + 4], cls = Math.round(d[base + 5]);
                    if (conf < DETECTION_CONFIDENCE || (cls !== 0 && cls !== 1)) continue;
                    const x1 = d[base], y1 = d[base + 1], x2 = d[base + 2], y2 = d[base + 3];
                    found.push({ cls, conf, cx: (x1+x2)/(2*size), cy: (y1+y2)/(2*size), x1:x1/size, y1:y1/size, x2:x2/size, y2:y2/size });
                }
                // Saring hanya hewan yang berada di tengah layar (area bidikan reticle panah)
                let centerCandidate = null;
                let minCenterDist = Infinity;

                for (const item of found) {
                    const dx = item.cx - 0.5;
                    const dy = item.cy - 0.5;
                    const dist = Math.hypot(dx, dy);

                    // Hanya pertimbangkan jika benar-benar di tengah layar
                    if (Math.abs(dx) <= TARGET_CENTER_TOLERANCE && Math.abs(dy) <= TARGET_CENTER_TOLERANCE) {
                        if (dist < minCenterDist) {
                            minCenterDist = dist;
                            centerCandidate = item;
                        }
                    }
                }

                // Hanya render label untuk hewan di tengah layar (abaikan hewan di samping)
                renderDetectionLabels(centerCandidate ? [centerCandidate] : []);

                // Tentukan fauna ID dari hewan di tengah layar
                const faunaId = centerCandidate !== null ? CLASS_TO_ID[centerCandidate.cls] : null;
                const detectedFauna = faunaId ? (faunaStateMap[faunaId] || {
                    id: faunaId,
                    name: FAUNA_CLASS_NAMES[centerCandidate.cls] || faunaId,
                    island: 'Sumatra',
                    is_caught: false
                }) : null;

                // Cek kesesuaian target (mode 'all' / 'auto' menerima Harimau maupun Badak)
                const isTargetMatching = detectedFauna !== null && (
                    currentTargetId === 'all' ||
                    currentTargetId === 'auto' ||
                    currentTargetId === detectedFauna.id ||
                    !currentTargetId
                );

                const isTargetInCenter = isTargetMatching;
                consecutiveNoDetect = isTargetInCenter ? 0 : consecutiveNoDetect + 1;
                updateDetectionState(isTargetInCenter, centerCandidate, detectedFauna);
            } catch (error) {
                console.error('Inferensi kamera gagal:', error);
                renderDetectionLabels([]); updateDetectionState(false, null, null);
            } finally { isAnalyzingFrame = false; }
        }

        function renderDetectionLabels(items) {
            // Label persentase melayang dihilangkan agar tampilan kamera bersih
            const layer = document.getElementById('detection-labels');
            if (layer) layer.replaceChildren();
        }

        function updateDetectionState(detectedNow, centerAnimal = null, detectedFauna = null) {
            const animalChanged = (currentCenterAnimal?.cls !== centerAnimal?.cls) || (!currentCenterAnimal !== !centerAnimal);
            const stateChanged = (detectedNow !== isObjectDetected);
            isObjectDetected = detectedNow;
            currentCenterAnimal = centerAnimal;
            if (detectedFauna) {
                activeTargetFauna = detectedFauna;
            } else if (!detectedNow) {
                activeTargetFauna = null;
            }
            if ((stateChanged || animalChanged) && !isPulling && !isFiringAnim) {
                refreshActionState();
            }
        }

        // ===== DETEKSI WARNA (FALLBACK tanpa model ONNX) =====
        // Harimau galaxy punya warna ungu/biru/magenta unik.
        // Kita konversi piksel ke HSV dan hitung berapa banyak piksel
        // yang masuk range warna galaxy di area tengah kamera.

        function rgbToHsv(r, g, b) {
            r /= 255; g /= 255; b /= 255;
            const max = Math.max(r, g, b), min = Math.min(r, g, b);
            const d = max - min;
            let h = 0, s = max === 0 ? 0 : d / max, v = max;
            if (d !== 0) {
                if (max === r) h = ((g - b) / d + 6) % 6;
                else if (max === g) h = (b - r) / d + 2;
                else h = (r - g) / d + 4;
                h *= 60;
            }
            return [h, s, v];
        }

        function isGalaxyColor(r, g, b) {
            const [h, s, v] = rgbToHsv(r, g, b);
            // Rentang warna harimau galaxy:
            // Ungu/violet: H 240-310, S > 0.15, V > 0.12
            // Biru-ungu:   H 210-240, S > 0.2, V > 0.12
            // Magenta:     H 280-340, S > 0.15, V > 0.12
            // Cyan galaxy: H 170-210, S > 0.2, V > 0.15
            if (v < 0.10) return false; // terlalu gelap
            if (s < 0.12) return false; // terlalu abu-abu

            // Ungu/violet/magenta range (H: 210-330)
            if (h >= 200 && h <= 330 && s >= 0.15 && v >= 0.10) return true;
            // Cyan-biru galaxy (H: 170-210)
            if (h >= 160 && h < 200 && s >= 0.20 && v >= 0.15) return true;

            return false;
        }

        function analyzeColorFrame() {
            if (videoEl.readyState < 2 || isAnalyzingFrame) return;
            isAnalyzingFrame = true;

            try {
                const size = COLOR_DETECT_SIZE;
                canvasEl.width = size;
                canvasEl.height = size;
                ctx.drawImage(videoEl, 0, 0, size, size);
                const rgba = ctx.getImageData(0, 0, size, size).data;

                let totalPixels = 0;
                let galaxyPixels = 0;
                let centerGalaxyPixels = 0;
                let centerTotalPixels = 0;

                // Definisi area tengah (40% tengah dari kedua sumbu)
                const centerMargin = 0.3;
                const centerMinX = Math.floor(size * centerMargin);
                const centerMaxX = Math.floor(size * (1 - centerMargin));
                const centerMinY = Math.floor(size * centerMargin);
                const centerMaxY = Math.floor(size * (1 - centerMargin));

                for (let y = 0; y < size; y++) {
                    for (let x = 0; x < size; x++) {
                        const idx = (y * size + x) * 4;
                        const r = rgba[idx], g = rgba[idx + 1], b = rgba[idx + 2];
                        totalPixels++;

                        const isCenter = x >= centerMinX && x <= centerMaxX &&
                                         y >= centerMinY && y <= centerMaxY;
                        if (isCenter) centerTotalPixels++;

                        if (isGalaxyColor(r, g, b)) {
                            galaxyPixels++;
                            if (isCenter) centerGalaxyPixels++;
                        }
                    }
                }

                const globalRatio = galaxyPixels / totalPixels;
                const centerRatio = centerTotalPixels > 0 ? centerGalaxyPixels / centerTotalPixels : 0;

                // Deteksi berhasil jika cukup banyak piksel galaxy, terutama di tengah
                const detectedNow = globalRatio >= COLOR_MIN_RATIO && centerRatio >= COLOR_CENTER_WEIGHT * COLOR_MIN_RATIO;

                if (detectedNow) {
                    consecutiveColorDetect++;
                    // Butuh 2 frame berturut-turut untuk menghindari false positive
                    if (consecutiveColorDetect >= 2) {
                        updateDetectionState(true);
                    }
                } else {
                    consecutiveColorDetect = 0;
                    updateDetectionState(false);
                }

            } catch (error) {
                console.error('Analisis warna gagal:', error);
                updateDetectionState(false);
            } finally {
                isAnalyzingFrame = false;
            }
        }

