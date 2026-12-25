# PixelPlay

Situs info jadwal rilis dan berita game untuk PC, PlayStation, Xbox, dan Nintendo Switch. Akun pengguna dikelola dengan Supabase Auth dan profilnya disimpan di tabel PostgreSQL `public.profiles`.

## Fitur

- Daftar akun dengan nama panggilan, email, kata sandi, platform, genre, dan frekuensi bermain.
- Login, opsi "Ingat saya", dan logout.
- Semua pendaftar baru mendapat role `user`. Hanya akun pemilik dengan email yang cocok di Supabase Auth dan profil serta role `admin` dapat melihat daftar akun.
- Panel admin bersifat baca saja. Pada instalasi baru, verifikasi kepemilikan akun sebelum menetapkan role pemilik secara manual di database.
- Halaman beranda, berita, tentang, daftar, login, dan admin dalam HTML/CSS/JavaScript biasa.

## Teknologi

- HTML, CSS, JavaScript
- [Supabase](https://supabase.com/) (Auth + PostgreSQL + Row Level Security)
- `@supabase/supabase-js` yang disimpan lokal di `JS/vendor/supabase.min.js`
- Tes otomatis memakai Node.js built-in test runner

## Struktur

```text
CSS/style.css
HTML/
  index.html, about.html, berita.html, form.html, login.html, admin.html
JS/
  app.js, supabase-config.js, vendor/supabase.min.js
img/
supabase/schema.sql
tests/auth.test.js
```

## Menjalankan secara lokal

Jalankan server lokal dari root project agar pencarian poster Steam tersedia:

```powershell
python serve.py
```

Lalu buka `http://localhost:5500/HTML/berita.html`. Jadwal dari Wikipedia dan pencarian poster berganti bulan mengikuti waktu Jakarta, termasuk saat tab tetap terbuka. Saat kartu mendekati layar, situs mencari poster di Steam, IGDB melalui Backloggd, metadata Steam melalui SteamCMD, lalu artikel Wikipedia. Untuk beberapa edisi khusus, sampul game dasar dapat digunakan. Jika gambar tidak ditemukan, kartu menampilkan nama game. Server statis biasa tidak menyediakan `/api/poster` dan `/api/cover`.

Klik kartu di Beranda, Berita, atau arsip untuk membuka `berita.html?game=...&date=...`. Ringkasan dibuat dari jadwal rilis. `/api/news` mengambil deskripsi dan berita Steam, dengan Google News sebagai cadangan jika Steam tidak memiliki berita. Jadwal dan kabar diperbarui setiap Senin mulai pukul 00.00 WIB saat halaman terbuka atau dikunjungi kembali. Daftar rilis juga berganti pada awal bulan. Teks sumber bisa berbahasa Inggris.

## Konfigurasi Supabase

- URL project dan publishable key ada di `JS/supabase-config.js`.
- Skema database, RLS, trigger pendaftaran, dan fungsi `is_admin` ada di `supabase/schema.sql`.
- Hanya URL dan publishable/anon key yang boleh ada di frontend. Jangan pernah menaruh `service_role` key atau database password di repo.
- Setelah situs dipasang di domain produksi, tambahkan domain itu di **Authentication → URL Configuration** Supabase (Site URL dan Redirect URLs).
- Konfirmasi email dinonaktifkan agar pengguna umum bisa langsung mendaftar tanpa SMTP sendiri. Jika ingin mengaktifkannya, siapkan custom SMTP terlebih dahulu.

## Email mingguan

- Netlify membutuhkan `BREVO_API_KEY` (rahasia, izin email transaksional) dan `BREVO_SENDER_EMAIL` (alamat terverifikasi). Jangan simpan nilainya di Git. Setelah mengganti variabel, deploy ulang.
- Pengguna dapat ikut saat mendaftar atau lewat Beranda setelah login. Pendaftaran akun saja tidak mengaktifkan email. Tautan konfirmasi berlaku 24 jam dan bisa diminta ulang setelah satu jam. Berhenti melalui Beranda atau tautan di email.
- Netlify Blobs `weekly-mail` menyimpan email, platform saat berlangganan, status, waktu persetujuan, token acak dan penanda minggu pengiriman. Saat berhenti, alamat dan preferensi dihapus dari data langganan. Jika menghapus akun secara manual, hapus juga entri dengan ID yang sama di Blobs.
- `weekly.mjs` dijadwalkan Senin pukul 08.00 WIB, dengan pemeriksaan antrean tiap jam sampai 21.00 WIB. Ringkasan berisi maksimal enam jadwal Senin–Minggu dan tautan berita. Tidak ada kiriman jika tidak ada rilis yang cocok. Batas aplikasi 250 ringkasan per Senin, bergantung pada waktu eksekusi, kuota Brevo dan Netlify. Periksa log fungsi untuk kegagalan.
- `python serve.py` tidak mengirim email. Uji alur dan jadwal tanpa mengirim ke pengguna dengan `npm ci` dan `npm test` (Node.js 22.12+).

## Tes

```powershell
node --test tests/auth.test.js
```

## Catatan hosting

- Netlify menjalankan `npm run build` untuk menyalin berkas situs ke `dist/`. `netlify/functions/game.mjs` melayani `/api/poster`, `/api/cover`, dan `/api/news` tanpa server Python. Pengaturan ada di `netlify.toml`.
- Halaman utama berada di `HTML/index.html`. File `index.html` di root mengarahkan pengunjung ke halaman tersebut.
- Supabase Free dapat di-pause setelah 1 minggu tidak aktif dan tidak menyediakan backup otomatis.
