# Panduan Pengguna dan Aturan Noema

Terjemahan dari [panduan utama](user-guide.md). Panduan ini digunakan oleh jendela bantuan dan asisten AI Noema.

## 1. Konsep dan model data

Noema adalah alat belajar bahasa yang berpusat pada **makna**. Konten dan progres disimpan dalam basis data SQLite `noema.db` di folder Vault; konten dan progres dapat diekspor terpisah sebagai JSON.

- **Leksem (Lexeme)** adalah kata atau frasa dalam suatu bahasa, dengan ejaan, pelafalan, dan tag.
- **Makna (Sense) adalah kartu**: setiap definisi merupakan makna dan kartu tersendiri, dengan progres dan hubungan masing-masing. Perbedaan nuansa atau tingkat formalitas dicatat dalam `note` dan `register` pada makna yang sama.
- **Hubungan makna** bersifat dua arah dan tidak transitif: A yang berhubungan dengan B dan B dengan C tidak otomatis menghubungkan A dengan C. Rekomendasi hanya ditautkan bila dipilih.
  - `synonym` dalam satu bahasa adalah sinonim; antarbahasa adalah terjemahan dan tidak memerlukan kelas kata yang sama.
  - `antonym` adalah antonim dan `contrast` adalah kata yang mudah tertukar; keduanya hanya dalam bahasa yang sama.
- **Graf lokal** menampilkan tetangga satu langkah dari suatu makna; rekomendasi melihat satu langkah lagi tanpa menyimpan hubungan otomatis.
- **Bahasa sistem** menentukan bahasa antarmuka, definisi, dan terjemahan. Terjemahan antarmuka Indonesia dan Korea masih belum lengkap; bagian yang belum diterjemahkan menggunakan bahasa Inggris. Beberapa bahasa dapat dipelajari sekaligus. Jika bahasa kartu sama dengan bahasa sistem, kartu bersifat monolingual dan tidak menampilkan terjemahan.

## 2. Status dan tingkat penguasaan kartu

Status menentukan apakah kartu dijadwalkan; penguasaan menunjukkan kekuatan ingatan.

- **Terkunci**: definisi dalam bahasa sistem belum ada. Kartu tidak masuk ulasan atau dihitung jatuh tempo. Lengkapi definisi di detail kartu; jadwal sebelumnya dilanjutkan, sedangkan kartu yang belum dimulai menjadi diarsipkan.
- **Diarsipkan**: definisi lengkap tetapi belum ditambahkan ke ulasan atau dijeda secara manual. Jadwal lama tetap tersimpan; pilih Tambahkan ke ulasan untuk melanjutkan.
- **Sedang diulas**: dijadwalkan dengan FSRS dan muncul saat jatuh tempo.

Saat menambah kata secara manual, opsi mulai ulasan untuk kata utama dicentang secara default. Kata terjemahan, kata baru di ujung hubungan, dan kartu paket konten pada awalnya terkunci jika belum lengkap atau diarsipkan.

Di **Jelajahi**, pilih paket dan buka **Jelajahi dan pilih**. Beralih antara kartu, huruf/bunyi, dan soal; kartu dapat ditampilkan sebagai daftar atau kisi. Klik kata atau makna di daftar maupun kisi untuk melihat detail; gunakan kotak centang untuk memilih. Kartu yang tidak memiliki definisi bahasa sistem ditandai terkunci; lengkapi setelah ditambahkan agar dapat diulas. Pilih semua, hapus pilihan, atau pilih item tertentu, lalu tambahkan. Item yang sudah ditambahkan menghilang dari daftar dan hitungan; kartu yang diperlukan soal ikut ditambahkan. Paket bawaan memakai kartu Anda sendiri bila kata itu hanya punya satu makna di kedua sisi; isi dan progresnya tidak berubah. Jika maknanya berbeda, pilih **Tetap tambahkan** di daftar. Kartu Anda yang belum punya definisi ditandai **Melengkapi kartu Anda** dan hanya kolom kosong yang diisi. **Tambahkan semua** mengimpor seluruh paket.

### Penguasaan Lv.0–Lv.6

Penguasaan dihitung dari stabilitas ingatan FSRS dan hanya untuk tampilan serta filter; kartu tidak berhenti diulas setelah dikuasai.

| Tingkat | Stabilitas | Jatuh tempo default saat diubah manual |
| --- | --- | --- |
| Lv.0 | belum dinilai | hari ini; kembali ke belum diulas |
| Lv.1 | ≥ 0 hari | 1 hari |
| Lv.2 | ≥ 3 hari | 3 hari |
| Lv.3 | ≥ 10 hari | 10 hari |
| Lv.4 | ≥ 30 hari | 30 hari |
| Lv.5 | ≥ 90 hari | 90 hari |
| Lv.6 | ≥ 180 hari | 180 hari; terus diulas setiap 180 hari |

Penguasaan kartu yang tidak terkunci dapat diubah di baris status. Perubahan menetapkan stabilitas dan jatuh tempo default tingkat tersebut, mempertahankan kesulitan sebelumnya atau memakai 5, dan membuka arsip untuk mulai ulasan.

## 3. Jadwal FSRS-5 dan statistik

Noema memakai FSRS-5 dengan target retensi 90% dan interval maksimum 180 hari. Nilai: **Again** (lupa), **Hard** (sulit), **Good** (ingat), **Easy** (mudah). Kartu yang mencapai batas tetap diulas setiap 180 hari.

Di pengaturan, tanggal dasar ulasan berikutnya dapat memakai **tanggal terjadwal** (default; bila terlambat dihitung dari tanggal semula, minimal besok) atau **tanggal ulasan sebenarnya** (dihitung dari hari ini). Setiap penilaian dicatat di Vault. Statistik menampilkan jumlah ulasan, kartu baru, hari berturut-turut, tingkat ingatan, peta 12 minggu, dan riwayat tujuh hari. **Fokus soal** menampilkan 10 kata yang paling sering diuji dan 10 dengan tingkat salah tertinggi, per kata atau per arti; kata bertanda “Belum ditambahkan” bisa langsung ditambahkan.

Soal yang jatuh tempo muncul sebelum kartu kata. Jawaban soal juga memperbarui kata yang ditautkan: jawaban yang ditulis sendiri dihitung “Ingat”, pilihan dihitung “Sulit”, dan jawaban salah dihitung “Lupa”. Sebelum jatuh tempo, jawaban benar tidak mengubah penguasaan; jawaban salah memajukan ulasan berikutnya. Penguasaan berbicara tidak terikat aturan ini. Di kartu, gunakan “Latih soal terkait”. Latihan membaca instan dapat dijawab di Noema atau di obrolan AI; hanya kata yang dipilih yang diperbarui.

**Bersama teman, tebak gaya, dan teka-teki silang** ada di **Latihan** dan tidak memerlukan AI atau internet. Pada **Bersama teman**, dua orang membaca satu situasi lalu melihat peran masing-masing; pada **Tebak gaya**, satu orang memperagakan kata dan yang lain menebak. Keduanya tidak memengaruhi ulasan. **Teka-teki silang** (Inggris dan Indonesia) mendahulukan kartu yang jatuh tempo: dijawab sendiri dihitung **Good**, setelah salah atau memakai petunjuk **Hard**, dan melihat jawaban selalu **Again**.

## 4. Koleksi kartu dan pengeditan

Cari kata, definisi, dan tag; saring bahasa, status, penguasaan, dan urutan. Beralih antara kisi kartu dan daftar. Pilih satu kata untuk memilih semua makna yang ditampilkan, atau pilih makna dengan nomor ①②③; gunakan bilah tindakan untuk memulai ulasan atau mengarsipkan sekaligus.

Di detail, edit kelas kata, ragam bahasa, pelafalan, definisi, catatan, dan contoh, atau hapus suatu makna. Sebelum penghapusan ditampilkan dampak pada hubungan, progres, dan rujukan soal; jika itu makna terakhir, katanya juga dihapus. Kartu dari paket dapat ditambahkan lagi, tetapi sebagai versi asli: suntingan Anda tidak disimpan, dan Anda diingatkan sebelum menghapus. Edit ejaan di judul tanpa mengganti ID, makna, hubungan, atau progres.

Kata duplikat dapat digabung ke kata tujuan. Dua makna dari satu kata juga dapat digabung: makna tujuan mempertahankan ID, progres, dan bidang yang sudah diisi; bidang kosong dilengkapi dari sumber, kolokasi, contoh, tag, serta hubungan digabung tanpa duplikat, dan rujukan soal/bacaan dialihkan. Progres sumber dihapus; dampak ditampilkan sebelum konfirmasi.

## 5. Pemodelan kata dan terjemahan

Satu terjemahan adalah satu kata; pisahkan beberapa makna atau kata, dan letakkan pembatas makna dalam definisi atau `note`. Gunakan bentuk kamus tanpa artikel, imbuhan, atau akhiran gramatikal. Terjemahan kata sifat Mandarin tidak memakai akhiran 「的」 kecuali karakter itu bagian tak terpisahkan dari kata, misalnya 「目的」「標的」「的確」; sistem tidak menghapusnya secara otomatis. Gabungkan atau edit duplikat yang ada secara manual.

Gunakan Zhuyin untuk Mandarin tradisional, IPA untuk bahasa Inggris, dan romanisasi untuk Korea; bahasa dengan ejaan yang sudah menunjukkan pelafalan, seperti Indonesia, tidak memerlukan penanda tambahan. Catat pelafalan berbeda pada masing-masing makna.

## 6. Mode AI dan fitur

Kartu, ulasan, graf, soal, dan statistik dapat digunakan secara offline tanpa AI atau API Key. Fitur AI berbagi aturan prompt dan validasi:

- **A — Prompt Bridge**: salin prompt ke Gemini, ChatGPT, atau Claude, lalu tempel jawaban untuk diimpor; tanpa kunci.
- **B — Cloud API**: endpoint kompatibel OpenAI; atur `NOEMA_AI_BASE_URL`, `NOEMA_AI_MODEL`, dan `NOEMA_AI_API_KEY` di `.env.local`.
- **C — Local LLM**: client yang sama ke Ollama/LM Studio; atur base URL dan model, kunci dapat dihilangkan.

Di ponsel hanya mode A (salin prompt) yang ditampilkan; mode B dan C tersedia di komputer.

AI dapat mengisi bidang satu kartu dan hubungan yang diminta; membuat maksimal 20 kartu dari topik/daftar; melengkapi catatan dan contoh untuk maksimal 15 kartu tanpa menimpa catatan; membuat soal pilihan ganda atau isian; menjelaskan jawaban dan membuat latihan serupa; menilai percakapan/terjemahan; dan menjawab pertanyaan berdasarkan panduan ini. Hasil ditinjau sebelum disimpan. Soal dapat dipratinjau dan dicoba tanpa mencatat nilai; soal yang disimpan dapat diedit atau dihapus, dan penghapusan juga menghapus progresnya. Pada latihan serupa atau instan, jawab dan serahkan dahulu, lalu pilih soal yang ingin disimpan.

## 7. Vault, impor, ekspor, dan keamanan

Pembuatan manual, pengeditan, AI, dan impor memakai validasi skema, penggabungan, dan pemeriksaan referensi yang sama; kegagalan tidak menulis data. Kata dengan bahasa dan ejaan sama digabung ke leksem yang ada; definisi identik menggunakan makna yang ada dan mengalihkan referensi, sedangkan definisi berbeda ditambahkan sebagai makna baru.

Konten dan progres terpisah; ekspor konten tidak mencakup progres, pengaturan, atau API Key. Vault JSON lama dimigrasikan ke SQLite dan disimpan dalam `legacy-json-backup/`; basis data dengan versi lebih baru dari yang didukung tidak dibuka. Atur `NOEMA_VAULT=../Noema-Vault` di `.env.local` untuk menentukan folder. SQLite adalah berkas biner dan perubahan dua arah tidak dapat digabung otomatis dengan Git; gunakan cadangan satu arah atau ekspor/impor JSON untuk pertukaran. API Key hanya disimpan di `.env.local`, bukan di Vault atau ekspor.
