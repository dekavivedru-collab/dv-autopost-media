# Kantor Virtual: tim AI konten isometric faceless (EN + ID)

Kantor virtual berisi 7 "karyawan" AI (pakai Claude) yang bikin konten video pendek
**tanpa syuting**: animasi isometric 3D + motion graphic, voice-over AI, dua bahasa
(Inggris untuk pasar global, Indonesia untuk lokal), untuk TikTok, Reels, dan Shorts.

Dua jenis konten:

- **Utama: How it works**, menjelaskan cara kerja sesuatu lewat dunia isometric.
- **Pancingan: Cozy build**, bangun kamar/kota mini isometric, satisfying, buat narik follower.

| Meja | Nama | Model | Kerjaan |
|---|---|---|---|
| 🔎 | Raka, Riset Tren | Sonnet | Fakta + tren dalam & luar negeri (maks 2 web search) |
| ✍️ | Sinta, Scriptwriter | Haiku | Hook, naskah VO, teks layar, caption: EN + ID |
| 🧊 | Bima, Art Director Isometric | Haiku | Scene per beat + prompt gambar/video AI |
| 🌀 | Gilang, Motion Graphic | Haiku | Animasi per beat, hook visual, cue SFX |
| ✅ | Dewi, Editor / QC | Sonnet | Cek fakta, bahasa, hak cipta, caption final |
| 📅 | Joni, Scheduler | Haiku | Jadwal posting EN (jam AS) & ID, dalam WIB |
| 📈 | Maya, Growth Strategist | Sonnet | Laporan mingguan, proyeksi, rencana konten, monetisasi |

Alur tugas: **Antrian → Lagi dikerjain → Tunggu approval → Disetujui**. Semua tugas
berhenti di *Tunggu approval*; nggak ada yang diposting otomatis.

Catatan: tim ini bikin **naskah, rancangan visual, prompt, dan rancangan animasi**.
Gambar/video dan voice-over-nya sendiri dibuat di tool lain (misal OpenArt, TTS), dan
biayanya terpisah dari hitungan di sini.

## Maya, Growth Strategist

- Isi target (follower, pemasukan per hari, tangga target), budget AI bulanan, dan jumlah
  konten per hari di panel **Strategi & target**.
- Tiap minggu isi angka: follower akun EN & ID, views, pemasukan, konten terbaik.
- Klik **Jalankan Maya sekarang** untuk laporan pertama. Setelah itu Maya jalan otomatis
  tiap 7 hari selama server nyala: cek update algoritma & tren, bandingkan dengan target,
  bikin proyeksi bulan ke bulan, dan rencana konten minggu depan (langsung masuk antrian
  kalau opsinya dicentang).

## Budget

Budget AI bulanan diatur di panel Strategi. Header menampilkan pemakaian vs budget
(peringatan di 80%). Kalau budget habis, antrian berhenti (tugas tetap aman di antrian)
dan chat ditolak sampai budget dinaikkan atau ganti bulan. Satu langkah yang lagi jalan
bisa bikin pemakaian lewat sedikit dari budget.

## Cara jalanin

Butuh Node.js 18+ dan akun Claude Console (API).

```bash
cd virtual-office
npm install
ant auth login        # atau: export ANTHROPIC_API_KEY=sk-ant-...
npm start
```

Buka http://127.0.0.1:3000.

Pengaturan lewat environment variable:

- `PORT` (default `3000`)
- `HOST` (default `127.0.0.1`, cuma bisa dibuka dari komputer sendiri. Jangan dibuka ke
  internet: belum ada login, dan tiap tugas pakai kuota API)
- `OFFICE_MODEL` (kosongkan = mode hemat Sonnet/Haiku per karyawan; isi untuk memaksa satu model ke semua)

Data tugas disimpan di `data/tasks.json` (tidak ikut di-commit).

## Ngubah tim

Semua karyawan ada di `agents.js`: ganti nama, tambah peran, atau ubah instruksinya
di `system`. Urutan kerja diatur di `PIPELINE`.

## Biaya

Kantor ini pakai **Claude API**, ditagih dari saldo (prepaid credits) akun Claude Console,
bukan dari langganan claude.ai. Buka halaman, lihat papan, approve: gratis. Yang bayar
cuma tiap karyawan kerja (tugas) dan tiap pesan chat.

Biaya dihitung otomatis dari jumlah token yang dikirim balik API, lalu ditampilkan
dalam rupiah:

- pojok kanan atas: total bulan ini (tugas + chat),
- tiap kartu tugas dan tiap langkah karyawan (plus jumlah token & web search),
- tiap balasan chat.

Kurs default Rp16.500/USD. Ganti sesuai kurs hari itu:

```bash
KURS_USD_IDR=16300 npm start
```

Angkanya **perkiraan** dari harga publik per token (`biaya.js`). Tagihan resmi tetap
yang di menu Usage Claude Console. Pasang batas pengeluaran bulanan di Console biar
aman. Catatan pengeluaran disimpan di `data/buku-kas.json`.

Taksiran per bulan per karyawan ada di bagian bawah dashboard. Awalnya pakai perkiraan
token, lalu otomatis pakai rata-rata asli setelah tiap karyawan kerja 3 kali. Gambaran
awal (kurs Rp16.500): ±Rp87rb/bulan untuk 1 konten/hari, ±Rp165rb untuk 2, ±Rp240rb
untuk 3, belum termasuk chat.
