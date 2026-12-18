# Kantor Virtual: tim AI konten audio-visual

Kantor virtual berisi 6 "karyawan" AI (pakai Claude) yang ngerjain konten sosmed
kamera / film / teknologi AV secara berurutan, plus papan tugas dan chat per karyawan.

| Meja | Nama | Kerjaan |
|---|---|---|
| 🔎 | Raka, Riset Tren | Cari kabar terbaru pakai web search, rangkum fakta + angle |
| ✍️ | Sinta, Copywriter | Hook, caption, hashtag, naskah VO buat video |
| 🎬 | Bima, Art Director | Shot list / susunan slide, gaya visual, prompt cover |
| 🌀 | Gilang, Motion Graphic | Rancangan animasi per beat, kinetic type, transisi, cue SFX |
| ✅ | Dewi, Editor / QC | Cek klaim, typo, risiko hak cipta, caption final |
| 📅 | Joni, Scheduler | Usul tanggal & jam posting (WIB) |

Alurnya: **Antrian → Lagi dikerjain → Tunggu approval → Disetujui**.
Setiap tugas selalu berhenti di *Tunggu approval*; nggak ada yang diposting otomatis.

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
- `OFFICE_MODEL` (default `claude-opus-5-5`)

Data tugas disimpan di `data/tasks.json` (tidak ikut di-commit).

## Ngubah tim

Semua karyawan ada di `agents.js`: ganti nama, tambah peran, atau ubah instruksinya
di `system`. Urutan kerja diatur di `PIPELINE`.

## Biaya

Satu tugas = 6 panggilan Claude (riset bisa sampai 5 web search). Perkiraan kasar
sekitar US$0,25–0,7 per tugas dengan model default, tergantung panjang hasil. Angka
pastinya cek di Claude Console. Mau lebih hemat: `OFFICE_MODEL=claude-sonnet-5-5`.
