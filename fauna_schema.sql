-- ============================================================
-- Schema & Seed Supabase untuk XR Budaya Indonesia (fauna_state)
-- Cara pakai: Copy-paste seluruh isi file ini ke Supabase SQL Editor, lalu klik Run.
-- ============================================================

-- 1. Buat tabel fauna_state
CREATE TABLE IF NOT EXISTS public.fauna_state (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    island TEXT NOT NULL,
    is_caught BOOLEAN NOT NULL DEFAULT FALSE,
    caught_at TIMESTAMPTZ NULL
);

-- 2. Isi data awal (sinkron dengan fauna_state.json)
INSERT INTO public.fauna_state (id, name, island, is_caught, caught_at)
VALUES
    ('harimau_sumatra', 'Harimau Sumatra', 'Sumatra', FALSE, NULL),
    ('badak_sumatra',   'Badak Sumatra',   'Sumatra', FALSE, NULL)
    -- Uncomment baris di bawah jika kelas merak_jawa sudah diaktifkan di aplikasi:
    -- ,('merak_jawa',     'Merak Jawa',      'Jawa',    FALSE, NULL)
ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    island = EXCLUDED.island;

-- 3. Aktifkan Row Level Security (RLS) & kebijakan akses untuk Publishable/Anon Key
ALTER TABLE public.fauna_state ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read fauna_state" ON public.fauna_state;
CREATE POLICY "Allow public read fauna_state"
    ON public.fauna_state
    FOR SELECT
    USING (true);

DROP POLICY IF EXISTS "Allow public update fauna_state" ON public.fauna_state;
CREATE POLICY "Allow public update fauna_state"
    ON public.fauna_state
    FOR UPDATE
    USING (true)
    WITH CHECK (true);

-- 4. Aktifkan Supabase Realtime untuk tabel fauna_state
ALTER PUBLICATION supabase_realtime ADD TABLE public.fauna_state;

-- ============================================================
-- Query bantu (opsional, jalankan terpisah jika diperlukan):
-- Reset semua fauna jadi belum tertangkap:
-- UPDATE public.fauna_state SET is_caught = FALSE, caught_at = NULL;
-- ============================================================
