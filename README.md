# Campus OS

**Tugas Teknik Pemrograman – Kelas 1SIMC**
Kelompok Exora – Universitas Internasional Batam

Campus OS adalah aplikasi web untuk membantu mahasiswa mengatur tugas yang menumpuk,
menyusun jadwal belajar, dan memahami tugas dengan bantuan AI Assistant.

## Anggota Kelompok

| No | Nama | NPM |
|----|------|-----|
| 1 | Alpine | 2631050 |
| 2 | Christian Komali | 2631006 |
| 3 | Fernando Nio | 2631069 |
| 4 | Kelvin | 2631052 |
| 5 | Raymond Chuo | 2631007 |

## Coba Langsung

Web online (AI Assistant sudah aktif): **https://campusos2026exora.pythonanywhere.com**

Daftar akun baru, lalu coba menu **My Tasks**, **Calendar**, **Focus Time**, dan **AI Assistant**.

## Fitur

- **Dashboard** – tugas paling mendesak, statistik, dan deadline terdekat
- **My Tasks** – tambah, edit, hapus, filter, dan cari tugas berdasarkan status dan prioritas
- **Task Details** – checklist langkah pengerjaan setiap tugas
- **Calendar** – tampilan deadline per bulan, rencana belajar, dan export ke Google Calendar (.ics)
- **Focus Time** – timer fokus untuk belajar
- **AI Assistant** – menjelaskan tugas, memecah tugas menjadi langkah kecil, dan membantu membagi waktu sampai deadline (AI membimbing, tidak mengerjakan tugas)
- **Profile & Settings** – data profil, pengingat, dan tema terang/gelap
- **Akun** – daftar, masuk, dan lupa password

## Teknologi

- Python 3 + Flask
- SQLite (database)
- HTML, CSS, JavaScript
- Google Gemini API (AI Assistant)

## Menjalankan di Komputer Sendiri

1. Install paket:
   ```
   pip install -r requirements.txt
   ```
2. Salin `.env.example` menjadi `.env`, lalu isi `GEMINI_API_KEY` dengan API key gratis
   dari https://aistudio.google.com/apikey
3. Jalankan:
   ```
   python app.py
   ```
4. Buka http://127.0.0.1:5000 di browser.

> API key tidak disertakan di repo ini demi keamanan.
