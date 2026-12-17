# Tools Tracking & Diagnosa Iklan Shopee

Aplikasi web lokal-first dengan sinkronisasi cloud (Netlify Blobs) dan pembaca screenshot opsional (Anthropic Claude API) untuk mengevaluasi perubahan setting iklan Shopee Ads menggunakan pola **Before / Transisi / Learning / After**.

## Catatan Penting Deploy
- **Functions & Netlify Blobs tidak berjalan pada deploy drag-and-drop statis.**
- Gunakan **Git (GitHub/GitLab)** yang terhubung ke Netlify atau **Netlify CLI** (`netlify deploy --prod`).

## Langkah Deploy via Git + Netlify
1. Simpan seluruh file proyek ini di sebuah repositori Git.
2. Buka Netlify → **Add new site** → **Import an existing project**.
3. Hubungkan repositori Anda. Netlify otomatis membaca `netlify.toml` (publish `.`, functions `netlify/functions`).
4. Masuk ke **Site configuration → Environment variables**, lalu tambahkan:
   - `APP_PASSCODE` (**wajib**): passcode untuk mengamankan endpoint sinkronisasi & baca screenshot.
   - `ANTHROPIC_API_KEY` *(opsional)*: API key Anthropic jika ingin mengaktifkan tombol **Baca Screenshot**.
   - `CLAUDE_MODEL` *(opsional)*: nama model Claude yang mendukung input gambar (misalnya model Claude Sonnet terbaru sesuai dokumentasi Anthropic).
5. Trigger deploy ulang.

## Menjalankan Lokal dengan Netlify CLI
```bash
npm install
npx netlify dev
