        function renderBowTension(pullPx, moveArrow = true) {
            const ratio = Math.min(1, pullPx / MAX_PULL);
            const tipShiftX = ratio * 7;
            const tipShiftY = ratio * 9;

            const leftX = 32 + tipShiftX;
            const rightX = 208 - tipShiftX;
            const tipY = 146 + tipShiftY;

            bowLimbOuter.setAttribute('d', `M ${leftX} ${tipY} C 68 ${104 + ratio * 12}, 172 ${104 + ratio * 12}, ${rightX} ${tipY}`);
            bowLimbInner.setAttribute('d', `M ${leftX + 4} ${tipY - 2} C 72 ${108 + ratio * 12}, 168 ${108 + ratio * 12}, ${rightX - 4} ${tipY - 2}`);
            bowTipLeft.setAttribute('transform', `translate(${tipShiftX}, ${tipShiftY})`);
            bowTipRight.setAttribute('transform', `translate(${-tipShiftX}, ${tipShiftY})`);

            const stringPullY = 147 + pullPx * 1.45;
            bowString.setAttribute('d', `M ${leftX} ${tipY + 1} Q 120 ${stringPullY} ${rightX} ${tipY + 1}`);

            if (moveArrow) {
                arrowGroup.style.transform = `translateY(${pullPx}px)`;
            }
        }

        // Mengembalikan kelenturan tali busur secara mulus
        function animateStringRecoil(fromPull, moveArrow = true, durationMs = 260) {
            if (recoilFrameId) cancelAnimationFrame(recoilFrameId);
            const startTime = performance.now();

            function step(now) {
                const elapsed = now - startTime;
                const t = Math.min(1, elapsed / durationMs);
                const easeOut = 1 - Math.pow(1 - t, 3);
                const val = fromPull * (1 - easeOut);

                renderBowTension(val, moveArrow);

                if (t < 1) {
                    recoilFrameId = requestAnimationFrame(step);
                } else {
                    renderBowTension(0, moveArrow);
                    recoilFrameId = null;
                }
            }

            recoilFrameId = requestAnimationFrame(step);
        }

        function resetBowTension(smooth = true) {
            const startVal = currentPull;
            currentPull = 0;
            hasTriggeredReadyHaptic = false;
            bowStage.classList.remove('pulling', 'ready-to-fire');

            if (smooth && startVal > 0) {
                animateStringRecoil(startVal, true, 280);
            } else {
                if (recoilFrameId) cancelAnimationFrame(recoilFrameId);
                renderBowTension(0, true);
            }
        }

        // Event Listener Tarik Panah ke Bawah
        bowStage.addEventListener('pointerdown', (e) => {
            if (isFiringAnim) return;

            if (recoilFrameId) cancelAnimationFrame(recoilFrameId);
            isPulling = true;
            pullStartY = e.clientY;
            currentPull = 0;
            hasTriggeredReadyHaptic = false;

            bowStage.setPointerCapture(e.pointerId);
            bowStage.classList.add('pulling');
        });

        bowStage.addEventListener('pointermove', (e) => {
            if (!isPulling) return;

            const deltaY = Math.max(0, e.clientY - pullStartY);

            if (!isObjectDetected) {
                currentPull = Math.min(18, deltaY * 0.25);
                renderBowTension(currentPull, true);
                return;
            }

            currentPull = Math.min(MAX_PULL, deltaY);
            renderBowTension(currentPull, true);

            const targetText = document.getElementById('target-text');
            const targetName = activeTargetFauna ? activeTargetFauna.name : (currentFauna ? currentFauna.name : 'Target');

            if (currentPull >= FIRE_THRESHOLD) {
                bowStage.classList.add('ready-to-fire');
                targetText.innerText = 'Lepaskan untuk menembak!';
                targetText.classList.add('fire-ready');

                if (!hasTriggeredReadyHaptic) {
                    hasTriggeredReadyHaptic = true;
                    if (navigator.vibrate) navigator.vibrate(30);
                }
            } else {
                bowStage.classList.remove('ready-to-fire');
                targetText.innerText = `Tarik terus ke bawah (${targetName})`;
                targetText.classList.remove('fire-ready');
            }
        });

        function handlePointerRelease(e) {
            if (!isPulling) return;
            isPulling = false;
            if (bowStage.hasPointerCapture(e.pointerId)) {
                bowStage.releasePointerCapture(e.pointerId);
            }

            const pulledDistance = currentPull;
            bowStage.classList.remove('pulling', 'ready-to-fire');

            if (!isObjectDetected) {
                resetBowTension(true);
                showHint();
                return;
            }

            if (pulledDistance >= FIRE_THRESHOLD) {
                currentPull = 0;
                arrowGroup.style.setProperty('--release-y', `${pulledDistance}px`);
                animateStringRecoil(pulledDistance, false, 240);
                playBowReleaseAndOrbAnimation();
                catchFauna();
            } else {
                resetBowTension(true);
                refreshActionState();
            }
        }

        bowStage.addEventListener('pointerup', handlePointerRelease);
        bowStage.addEventListener('pointercancel', handlePointerRelease);


        function playBowReleaseAndOrbAnimation() {
            if (isFiringAnim) return;
            isFiringAnim = true;

            const flash = document.getElementById('capture-flash');
            const trail = document.getElementById('arrow-trail');
            const orb = document.getElementById('captured-orb');
            const pillCaught = document.getElementById('pill-caught');
            const centerPill = document.getElementById('center-pill');
            const colBtn = document.getElementById('btn-col');

            flash.classList.remove('flash-active');
            if (trail) trail.classList.remove('active');
            bowStage.classList.remove('firing', 'arrow-hidden');
            void flash.offsetWidth;

            // Tahap 1: Anak panah langsung melesat cepat ke atas sambil bercahaya
            arrowGroup.style.transform = '';
            flash.classList.add('flash-active');
            if (trail) trail.classList.add('active');
            bowStage.classList.add('firing');

            if (navigator.vibrate) navigator.vibrate([85, 45, 160]);

            const startRect = bowStage.getBoundingClientRect();
            const endRect = pillCaught.getBoundingClientRect();

            const startX = startRect.left + startRect.width / 2;
            const startY = startRect.top + startRect.height * 0.28;
            const endX = endRect.left + endRect.width / 2;
            const endY = endRect.top + endRect.height / 2;

            const orbParticles = document.getElementById('orb-particles');
            const startTransform = `translate3d(${startX}px, ${startY}px, 0) translate(-50%, -50%)`;
            const endTransform = `translate3d(${endX}px, ${endY}px, 0) translate(-50%, -50%)`;

            // Sembunyikan panah begitu selesai melesat keluar layar (420ms)
            setTimeout(() => {
                bowStage.classList.add('arrow-hidden');
                arrowGroup.style.transform = 'translateY(0px)';
            }, 420);

            // Tunggu busur mereda (850ms), lalu mulai kumpulkan partikel orb (jejak cahaya tetap fade out sendiri hingga 1.15s)
            setTimeout(() => {
                bowStage.classList.remove('firing');

                // Tahap 2: Partikel energi berputar (spiral) menyatu terlebih dahulu sebelum bola muncul
                if (orbParticles) {
                    orbParticles.style.transform = `translate3d(${startX}px, ${startY}px, 0)`;
                    orbParticles.classList.remove('gathering');
                    void orbParticles.offsetWidth;
                    orbParticles.classList.add('gathering');
                }

                orb.style.transition = 'none';
                orb.style.transform = `${startTransform} scale(0.05)`;
                orb.style.opacity = '0';

                // Beri waktu partikel berputar & terkumpul dari berbagai arah (1400ms) sebelum inti bola tumbuh perlahan
                setTimeout(() => {
                    requestAnimationFrame(() => {
                        orb.style.transition = 'transform 1.6s cubic-bezier(0.42, 0, 0.58, 1), opacity 1.5s cubic-bezier(0.42, 0, 0.58, 1)';
                        orb.style.transform = `${startTransform} scale(1.18)`;
                        orb.style.opacity = '1';

                        // Tahap 3: Tahan sejenak agar bola bersinar & partikel mengorbit, lalu melengkung menuju inventori
                        setTimeout(() => {
                            if (orbParticles) orbParticles.classList.remove('gathering');
                            const dx = endX - startX;
                            const dy = endY - startY;
                            const pt = (t, curveX) => {
                                const x = startX + dx * t + curveX;
                                const y = startY + dy * t;
                                return `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`;
                            };

                            orb.animate([
                                { transform: `${pt(0, 0)} scale(1.18) rotate(0deg)`, opacity: 1, offset: 0 },
                                { transform: `${pt(0.22, 68)} scale(1.0) rotate(75deg)`, opacity: 0.98, offset: 0.25 },
                                { transform: `${pt(0.52, 86)} scale(0.72) rotate(165deg)`, opacity: 0.9, offset: 0.55 },
                                { transform: `${pt(0.8, 36)} scale(0.42) rotate(250deg)`, opacity: 0.62, offset: 0.82 },
                                { transform: `${pt(1, 0)} scale(0.18) rotate(320deg)`, opacity: 0.25, offset: 1 }
                            ], {
                                duration: 1700,
                                easing: 'cubic-bezier(0.42, 0, 0.58, 1)',
                                fill: 'forwards'
                            });

                            // Tahap 4: Bola cahaya terserap ke inventory/Tertangkap, lalu munculkan panah kembali
                            setTimeout(() => {
                                orb.getAnimations().forEach(a => a.cancel());
                                orb.style.transition = 'opacity 0.35s cubic-bezier(0.42, 0, 0.58, 1)';
                                orb.style.transform = `${endTransform} scale(0.18)`;
                                orb.style.opacity = '0';
                                isFiringAnim = false;

                                centerPill.classList.remove('absorb-glow');
                                void centerPill.offsetWidth;
                                centerPill.classList.add('absorb-glow');

                                colBtn.classList.add('bump');
                                setTimeout(() => colBtn.classList.remove('bump'), 550);

                                renderCollection();
                                refreshActionState();

                                bowStage.classList.remove('arrow-hidden');
                            }, 1700);
                        }, 1100);
                    });
                }, 1400);
            }, 850);
        }

