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
            const orb = document.getElementById('captured-orb');
            const pillCaught = document.getElementById('pill-caught');
            const centerPill = document.getElementById('center-pill');
            const colBtn = document.getElementById('btn-col');

            flash.classList.remove('flash-active');
            bowStage.classList.remove('firing', 'arrow-hidden');
            void flash.offsetWidth;

            // Tahap 1: Anak panah berubah terang bercahaya dan menghilang perlahan
            flash.classList.add('flash-active');
            bowStage.classList.add('firing');

            if (navigator.vibrate) navigator.vibrate([85, 45, 160]);

            const startRect = bowStage.getBoundingClientRect();
            const endRect = pillCaught.getBoundingClientRect();

            const startX = startRect.left + startRect.width / 2;
            const startY = startRect.top + startRect.height * 0.28;
            const endX = endRect.left + endRect.width / 2;
            const endY = endRect.top + endRect.height / 2;

            setTimeout(() => {
                bowStage.classList.add('arrow-hidden');
                bowStage.classList.remove('firing');
                arrowGroup.style.transform = 'translateY(0px)';
            }, 900);

            // Tahap 2: Munculkan bola cahaya putih & tahan sejenak di tengah
            setTimeout(() => {
                orb.style.transition = 'none';
                orb.style.left = startX + 'px';
                orb.style.top = startY + 'px';
                orb.style.transform = 'translate(-50%, -50%) scale(0.15)';
                orb.style.opacity = '0';

                requestAnimationFrame(() => {
                    orb.style.transition = 'transform 0.5s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.4s ease';
                    orb.style.transform = 'translate(-50%, -50%) scale(1.18)';
                    orb.style.opacity = '1';

                    // Tahap 3: Luncurkan bola cahaya perlahan ke bilah bawah
                    setTimeout(() => {
                        orb.style.transition = 'left 1.45s cubic-bezier(0.25, 0.85, 0.3, 1), top 1.45s cubic-bezier(0.25, 0.85, 0.3, 1), transform 1.45s ease-in-out, opacity 1.45s ease-in';
                        orb.style.left = endX + 'px';
                        orb.style.top = endY + 'px';
                        orb.style.transform = 'translate(-50%, -50%) scale(0.18)';
                        orb.style.opacity = '0.25';

                        // Tahap 4: Bola cahaya terserap ke inventory/Tertangkap, perbarui hitungan, lalu munculkan panah kembali
                        setTimeout(() => {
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
                        }, 1450);
                    }, 560);
                });
            }, 420);
        }

