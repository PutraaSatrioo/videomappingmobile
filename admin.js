// admin.js — Mode Dashboard Admin untuk Laptop/Desktop (tanpa kamera)

function isMobileMode() {
    return window.matchMedia('(pointer: coarse)').matches ||
           /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
           window.innerWidth <= 900;
}

function initAdminDashboard() {
    isAdminMode = true;

    // Sembunyikan UI kamera HP dan tampilkan dashboard admin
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
        .subscribe();

    // Realtime daftar pemain online (Presence)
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
            }
        });
}

async function refreshAdminData() {
    if (!db) return;
    const { data, error } = await db
        .from('fauna_state')
        .select('*')
        .order('id', { ascending: true });

    const listEl = document.getElementById('admin-fauna-list');
    if (error) {
        listEl.innerHTML = `<p class="admin-empty">Gagal memuat data: ${error.message}</p>`;
        return;
    }

    const items = data || [];
    const caughtCount = items.filter(item => item.is_caught).length;
    document.getElementById('admin-caught-count').innerText = `${caughtCount}/${items.length}`;

    if (items.length === 0) {
        listEl.innerHTML = '<p class="admin-empty">Belum ada data di tabel fauna_state.</p>';
        return;
    }

    listEl.innerHTML = items.map(item => {
        const statusClass = item.is_caught ? 'badge-caught' : 'badge-free';
        const statusText = item.is_caught ? 'Tertangkap' : 'Belum Tertangkap';
        const catcher = item.caught_by ? `Oleh: ${item.caught_by}` : '';
        const time = item.caught_at ? new Date(item.caught_at).toLocaleString('id-ID') : '-';
        return `
            <div class="admin-row">
                <div>
                    <strong>${item.name}</strong>
                    <div class="admin-meta">${item.island} · ${time} ${catcher ? '· ' + catcher : ''}</div>
                </div>
                <span class="admin-badge ${statusClass}">${statusText}</span>
            </div>
        `;
    }).join('');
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

    document.getElementById('admin-online-count').innerText = players.length;
    const listEl = document.getElementById('admin-players-list');

    if (players.length === 0) {
        listEl.innerHTML = '<p class="admin-empty">Belum ada pemain online di HP.</p>';
        return;
    }

    listEl.innerHTML = players.map(p => {
        const time = p.joined_at ? new Date(p.joined_at).toLocaleTimeString('id-ID') : '';
        return `
            <div class="admin-row">
                <div>
                    <strong>${p.name || 'Pemain'}</strong>
                    <div class="admin-meta">Masuk pukul ${time}</div>
                </div>
                <span class="admin-badge badge-online">${p.status || 'bermain'}</span>
            </div>
        `;
    }).join('');
}

async function resetAllFauna() {
    if (!db) return;
    if (!confirm('Reset semua fauna menjadi belum tertangkap?')) return;

    const { error } = await db
        .from('fauna_state')
        .update({ is_caught: false, caught_at: null })
        .not('id', 'is', null);

    if (error) {
        alert('Gagal mereset: ' + error.message);
        return;
    }
    refreshAdminData();
}
