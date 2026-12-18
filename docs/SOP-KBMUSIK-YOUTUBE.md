# SOP KBMusik — Metadata & Publikasi YouTube

## Aturan metadata
- Gunakan judul persis dari catatan/judul video KBMusik; jangan mengubah atau memakai ulang judul.
- Isi deskripsi bahasa Inggris sesuai tema musik, dengan kalimat yang menarik dan ikon yang relevan.
- Buat tag relevan, dipisahkan koma, tanpa pengulangan atau keyword stuffing. Total panjang gabungan tag maksimal 500 karakter.
- Pilih hanya playlist YouTube yang sudah ada dan paling sesuai dengan tema musik.
- Privasi publikasi: Public.

## Thumbnail
- Saat render selesai, ambil satu frame representatif dari video hasil render.
- Buat thumbnail 16:9 dengan teks singkat yang relevan dengan tema.
- Simpan thumbnail ke bucket `kbmusik-thumbnails` dan kaitkan dengan hasil render.
- Saat video dikirim ke YouTube, pasang thumbnail otomatis jika izin channel mengizinkan.
- Kegagalan thumbnail tidak boleh menggagalkan render atau upload video; tampilkan sebagai peringatan.

## Penjadwalan
- Waktu dihitung berdasarkan zona `Asia/Jakarta` (WIB), lalu ditampilkan juga dalam `America/New_York` (ET) dengan penyesuaian daylight saving time.
- Tanggal tayang paling awal adalah dua hari kalender setelah video dibuat. Jika slot tersebut sudah lewat atau penuh, gunakan slot berikutnya yang tersedia.
- Maksimal dua video per tanggal WIB: pukul 06.00 WIB dan 09.00 WIB.
- Slot yang sudah digunakan oleh publikasi aktif atau video yang telah dipublikasikan tidak boleh dipakai lagi. Jadwal yang dibatalkan tidak memblokir slot.
- Publisher KBMusik mengirim video saat waktu jadwal tiba dengan status privasi Public.

## Catatan operasional
- Metadata otomatis saat ini menggunakan aturan tema berbasis judul dan daftar tag/deskripsi terkurasi; bukan layanan AI eksternal.
- Railway tetap khusus untuk kebutuhan YouTube LIVE. Render dan publikasi video reguler tetap menggunakan alur KBMusik yang sudah ada.
- Perubahan implementasi diuji pada branch fitur dan tidak diterapkan ke Production sampai ditinjau dan disetujui.
