// admin.js: Mode konsol operator untuk laptop/desktop (tanpa kamera)

function isMobileMode() {
    return window.matchMedia('(pointer: coarse)').matches ||
           /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
           window.innerWidth <= 900;
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text == null ? '' : String(text);
    return div.innerHTML;
}

function setAdminConnection(text, stateClass) {
    const el = document.getElementById('admin-connection-status');
    if (!el) return;
    el.textContent = text;
    el.className = 'admin-subtitle' + (stateClass ? ` ${stateClass}` : '');
}

let adminFeedbackTimer = null;
function showAdminFeedback(message, isError = false) {
    const el = document.getElementById('admin-feedback');
    if (!el) return;
    el.textContent = message;
    el.className = 'admin-feedback ' + (isError ? 'is-error' : 'is-success');
    el.hidden = false;
    clearTimeout(adminFeedbackTimer);
    adminFeedbackTimer = setTimeout(() => {
        el.hidden = true;
    }, 4000);
}

function initAdminDashboard() {
    isAdminMode = true;

    // Sembunyikan UI kamera HP dan tampilkan konsol admin
    document.getElementById('camera-feed').style.display = 'none';
    document.getElementById('detection-labels').style.display = 'none';
    const vignette = document.querySelector('.vignette');
    if (vignette) vignette.style.display = 'none';
    const uiLayer = document.querySelector('.ui-layer');
    if (uiLayer) uiLayer.style.display = 'none';
    document.getElementById('admin-dashboard').style.display = 'block';

    syncDefaultCredentials();
    const savedUrl = localStorage.getItem('xr_supabase_url') || DEFAULT_URL;
    const savedKey = localStorage.getItem('xr_supabase_key') || DEFAULT_KEY;
    db = window.supabase.createClient(savedUrl, savedKey);

    refreshAdminData();

    // Realtime perubahan status fauna_state
    db.channel('admin-fauna-updates')
        .on('postgres_changes', {
            event: '*',
            schema: 'public',
            table: 'fauna_state'
        }, () => {
            refreshAdminData();
        })
        .subscribe((status) => {
            if (status === 'SUBSCRIBED') {
                setAdminConnection('Terhubung ke Supabase. Kamera dimatikan di mode laptop.', 'status-live');
            } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
                setAdminConnection('Koneksi realtime terganggu. Gunakan tombol Muat ulang.', 'status-error');
            }
        });

    // Realtime daftar pemain aktif (Presence)
    presenceChannel = db.channel('xr-presence', {
        config: { presence: { key: 'admin-' + Math.floor(100 + Math.random() * 900) } }
    });
    presenceChannel
        .on('presence', { event: 'sync' }, () => {
            renderOnlinePlayers();
        })
        .subscribe(async (status) => {
            if (status === 'SUBSCRIBED') {
                await presenceChannel.track({
                    name: 'Admin (Laptop)',
                    device: 'admin',
                    status: 'monitoring',
                    joined_at: new Date().toISOString()
                });
                renderOnlinePlayers();
            }
        });
}

async function refreshAdminData() {
    if (!db) return;

    const refreshBtn = document.getElementById('admin-refresh-btn');
    const listEl = document.getElementById('admin-fauna-list');
    if (refreshBtn) {
        refreshBtn.disabled = true;
        refreshBtn.textContent = 'Memuat...';
    }

    const { data, error } = await db
        .from('fauna_state')
        .select('*')
        .order('id', { ascending: true });

    if (refreshBtn) {
        refreshBtn.disabled = false;
        refreshBtn.textContent = 'Muat ulang';
    }

    if (error) {
        setAdminConnection('Gagal mengambil data dari Supabase.', 'status-error');
        listEl.innerHTML = `<p class="admin-state is-error">Gagal memuat data: ${escapeHtml(error.message)}</p>`;
        return;
    }

    const items = data || [];
    const caughtCount = items.filter(item => item.is_caught).length;
    document.getElementById('admin-caught-count').textContent = `${caughtCount}/${items.length}`;
    document.getElementById('admin-last-updated').textContent = new Date().toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
    });

    if (items.length === 0) {
        listEl.innerHTML = '<p class="admin-state">Belum ada data di tabel fauna_state.</p>';
        return;
    }

    const rowsHtml = items.map(item => {
        const statusClass = item.is_caught ? 'tag-caught' : 'tag-free';
        const statusText = item.is_caught ? 'Tertangkap' : 'Belum';
        const catcher = item.caught_by ? escapeHtml(item.caught_by) : '-';
        const time = item.caught_at
            ? new Date(item.caught_at).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' })
            : '-';
        return `
            <tr>
                <td class="col-name">${escapeHtml(item.name)}</td>
                <td class="col-muted">${escapeHtml(item.island)}</td>
                <td><span class="admin-tag ${statusClass}">${statusText}</span></td>
                <td class="col-muted">${catcher}</td>
                <td class="col-muted col-time">${escapeHtml(time)}</td>
            </tr>
        `;
    }).join('');

    listEl.innerHTML = `
        <table class="admin-table">
            <thead>
                <tr>
                    <th scope="col">Fauna</th>
                    <th scope="col">Wilayah</th>
                    <th scope="col">Status</th>
                    <th scope="col">Penangkap</th>
                    <th scope="col">Waktu</th>
                </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
        </table>
    `;
}

function renderOnlinePlayers() {
    if (!presenceChannel) return;
    const state = presenceChannel.presenceState();
    const players = [];

    Object.values(state).forEach(entries => {
        entries.forEach(entry => {
            if (entry.device !== 'admin') players.push(entry);
        });
    });

    document.getElementById('admin-online-count').textContent = String(players.length);
    const listEl = document.getElementById('admin-players-list');

    if (players.length === 0) {
        listEl.innerHTML = '<p class="admin-state">Belum ada pemain yang membuka mode HP.</p>';
        return;
    }

    listEl.innerHTML = players.map(p => {
        const time = p.joined_at
            ? new Date(p.joined_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
            : '-';
        const statusLabel = p.status ? escapeHtml(p.status) : 'bermain';
        return `
            <div class="admin-roster-row">
                <div>
                    <strong class="admin-player-name">${escapeHtml(p.name || 'Pemain')}</strong>
                    <div class="admin-player-time">Masuk ${escapeHtml(time)}</div>
                </div>
                <span class="admin-tag tag-online">${statusLabel}</span>
            </div>
        `;
    }).join('');
}

async function resetAllFauna() {
    if (!db) return;
    if (!confirm('Reset semua fauna menjadi belum tertangkap?')) return;

    const resetBtn = document.getElementById('admin-reset-btn');
    if (resetBtn) {
        resetBtn.disabled = true;
        resetBtn.textContent = 'Mereset...';
    }

    const { error } = await db
        .from('fauna_state')
        .update({ is_caught: false, caught_at: null })
        .not('id', 'is', null);

    if (resetBtn) {
        resetBtn.disabled = false;
        resetBtn.textContent = 'Reset semua fauna';
    }

    if (error) {
        showAdminFeedback('Gagal mereset: ' + error.message, true);
        return;
    }

    showAdminFeedback('Semua fauna berhasil direset ke status belum tertangkap.');
    refreshAdminData();
}
