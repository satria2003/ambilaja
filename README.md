# ambilaja

Aplikasi web lokal untuk mengunduh audio, video, thumbnail, dan subtitle dari YouTube, TikTok, Instagram, Facebook, X, SoundCloud, Vimeo, dan 1000+ situs lain yang didukung [`yt-dlp`](https://github.com/yt-dlp/yt-dlp).

Dibangun dengan **FastAPI**, **yt-dlp**, dan **FFmpeg** (otomatis terpasang lewat `imageio-ffmpeg`, tanpa perlu instalasi FFmpeg terpisah).

## Fitur

- **Audio** — MP3, M4A, OPUS (`128` / `192` / `256` / `320 kbps`), WAV, dan FLAC.
- **Video** — MP4 dengan pilihan resolusi (`360p` hingga `4K` atau kualitas terbaik).
- **Thumbnail** — Gambar sampul resolusi tertinggi (JPG).
- **Subtitle** — Unduh subtitle berformat SRT beserta pilihan bahasa (termasuk subtitle otomatis).
- **Potong Durasi (Trim)** — Ambil bagian tertentu saja, misalnya `1:30` sampai `2:45` (audio & video).
- **Playlist** — Unduh hingga 50 item sekaligus, otomatis dikemas menjadi satu berkas ZIP.
- **Riwayat Lokal** — Menyimpan 30 unduhan terakhir di browser beserta tombol unduh/buka ulang.
- **Tema Terang & Gelap** — Antarmuka bersih dengan dukungan pintasan keyboard (`/` untuk fokus ke kolom tautan).

## Prasyarat

- **Python 3.10+**
- Koneksi internet

*(FFmpeg tidak perlu diinstal manual karena sudah disertakan otomatis melalui paket `imageio-ffmpeg`.)*

## Cara Instalasi & Menjalankan

### 1. Clone repositori

```bash
git clone https://github.com/satria2003/ambilaja.git
cd ambilaja
```

### 2. Buat virtual environment & instal dependensi

**Windows (PowerShell / CMD):**

```powershell
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
```

**macOS / Linux:**

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

### 3. Jalankan server

- **Windows:** klik dua kali [`run.bat`](run.bat) — browser akan otomatis membuka `http://127.0.0.1:8000`. Jangan tutup jendela terminal selama aplikasi digunakan.
- **Manual (Windows / macOS / Linux):**

```bash
# Windows
.venv\Scripts\python.exe -m uvicorn app:app --host 127.0.0.1 --port 8000

# macOS / Linux
.venv/bin/uvicorn app:app --host 127.0.0.1 --port 8000
```

Lalu buka `http://127.0.0.1:8000` di browser.

## Struktur Proyek

```text
ambilaja/
├── app.py              # Backend FastAPI (API info, konversi, status, unduh, pembersihan)
├── requirements.txt    # Daftar dependensi Python
├── run.bat             # Skrip peluncur cepat untuk Windows
└── static/
    ├── index.html      # Halaman utama
    ├── style.css       # Gaya tampilan (mode terang & gelap)
    ├── app.js          # Logika antarmuka & riwayat lokal
    └── favicon.svg     # Ikon aplikasi
```

## Batasan & Catatan

- **Durasi maksimal:** 3 jam per video.
- **Playlist maksimal:** 50 item per unduhan ZIP.
- **Antrean:** maksimal 3 proses konversi berjalan bersamaan.
- **Pembersihan otomatis:** berkas sementara di server dihapus otomatis setelah **30 menit**.

## Troubleshooting

- **Download dari YouTube tiba-tiba gagal:** perbarui `yt-dlp` ke versi terbaru:
  ```powershell
  .venv\Scripts\python.exe -m pip install -U yt-dlp
  ```
- **Pesan *"Sign in to confirm you're not a bot"*:** YouTube sedang membatasi permintaan sementara dari IP Anda. Tunggu beberapa menit lalu coba lagi.
- **Instagram / Facebook menolak unduhan:** beberapa konten privat atau dibatasi usia membutuhkan login di situs aslinya sehingga tidak dapat diambil secara anonim.

## Penafian

Gunakan aplikasi ini secara bertanggung jawab dan hanya untuk konten milik sendiri, berlisensi bebas (seperti Creative Commons), atau konten yang Anda miliki izinnya.
