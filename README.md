# Mouse Workspace

Mouse Workspace adalah aplikasi Windows untuk mengirim satu prompt ke hingga tiga profil AI sekaligus. Anda bisa membaca jawaban berdampingan, mencoba ulang profil yang gagal, lalu mengekspor jawaban pilihan ke Markdown.

![Daftar profil Mouse Workspace dalam tema Terang](docs/workspace.png)

## Mulai di Windows

1. Unduh **Mouse-Workspace.exe** dari [GitHub Releases](https://github.com/miftahnurul/mouse-workspace/releases/latest).
2. Jalankan EXE portable di Windows 64-bit. Aplikasi membuka antarmuka lokal di browser. Biarkan proses aplikasi berjalan selama digunakan.
3. Coba profil **Demo** untuk melihat alur perbandingan tanpa akun AI.

## Membandingkan jawaban Muse

1. Tambahkan satu profil untuk setiap akun Muse. Masuk lewat jendela Chrome atau Edge yang dibuka aplikasi. Setiap profil memakai sesi browser terpisah tanpa kunci API Muse.
2. Gunakan **Cek kuota** untuk membaca persentase yang terlihat di Muse. Jika angkanya tidak terbaca, periksa langsung di Muse.
3. Periksa percakapan aktif tiap akun, pilih profil tujuan, lalu kirim satu prompt. Aplikasi mengumpulkan jawaban secara otomatis. Jika Muse meminta persetujuan, lanjutkan di jendela akun terkait.
4. Bandingkan jawaban dan pilih hasil yang ingin disimpan sebagai berkas Markdown.

![Perbandingan dua jawaban demo dalam tema Biru Malam](docs/comparison.png)

Kedua tangkapan layar menggunakan data demo. Tersedia tiga tema, yaitu Terang, Grafit, dan Biru Malam.

**Status eksperimental.** Pengiriman dan pembacaan kuota Muse telah diuji dengan halaman simulasi. Hasil pada akun nyata belum diverifikasi. Perubahan tampilan Muse dapat memengaruhi otomatisasi.

## Data dan privasi

Prompt dikirim ke layanan yang dipilih. Riwayat tersimpan di browser lokal dan dapat dihapus lewat menu **Riwayat**. Sesi Muse dapat tetap aktif di komputer. Untuk profil OpenAI dan Gemini, aplikasi menyimpan kunci API di Windows Credential Manager. Jangan bagikan folder sesi atau berkas ekspor yang berisi data pribadi.

## Menjalankan dari kode sumber

Gunakan Python 3.10 atau lebih baru di Windows. Untuk Muse, pasang Google Chrome atau Microsoft Edge. Dari direktori proyek, jalankan perintah berikut di PowerShell.

```powershell
python -m pip install -r requirements.txt
python server.py --open
```

Alamat lokal bawaan adalah [127.0.0.1:8765](http://127.0.0.1:8765/). Tekan Ctrl+C di terminal untuk menghentikan server.

Font DM Sans disertakan bersama [lisensinya](dm-sans-license.txt).
