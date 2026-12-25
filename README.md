# PixelPlay

Situs info jadwal rilis dan berita game untuk PC, PlayStation, Xbox, dan Nintendo Switch. Akun pengguna dikelola dengan Supabase Auth dan profilnya disimpan di tabel PostgreSQL `public.profiles`.

## Fitur

- Daftar akun dengan nama panggilan, email, kata sandi, platform, genre, dan frekuensi bermain.
- Login, opsi "Ingat saya", dan logout.
- Akun pertama yang mendaftar otomatis menjadi `admin`; akun berikutnya menjadi `user`.
- Halaman admin untuk mempromosikan atau menurunkan role akun.
- Proteksi admin terakhir dan Row Level Security di Supabase.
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

Jangan buka halaman lewat `file://`. Jalankan server statis dari root project:

```powershell
python -m http.server 5500 --bind ::
```

Lalu buka `http://localhost:5500/HTML/form.html`.

## Konfigurasi Supabase

- URL project dan publishable key ada di `JS/supabase-config.js`.
- Skema database, RLS, trigger akun pertama, dan fungsi `admin_set_role` ada di `supabase/schema.sql`.
- Hanya URL dan publishable/anon key yang boleh ada di frontend. Jangan pernah menaruh `service_role` key atau database password di repo.
- Setelah situs dipasang di domain produksi, tambahkan domain itu di **Authentication → URL Configuration** Supabase (Site URL dan Redirect URLs).
- Konfirmasi email dinonaktifkan agar pengguna umum bisa langsung mendaftar tanpa SMTP sendiri. Jika ingin mengaktifkannya, siapkan custom SMTP terlebih dahulu.

## Tes

```powershell
node --test tests/auth.test.js
```

## Catatan hosting

- Deploy seluruh isi folder project, bukan hanya folder `HTML/`, karena halaman memuat `../CSS`, `../JS`, dan `../img`.
- Halaman utama berada di `HTML/index.html`. Untuk hosting statis, akses `/HTML/index.html` atau tambahkan redirect dari root ke halaman tersebut.
- Supabase Free dapat di-pause setelah 1 minggu tidak aktif dan tidak menyediakan backup otomatis.
