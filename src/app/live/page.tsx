"use client";

import { ArrowLeft, RadioTower, CalendarClock, Video, Server, ShieldCheck } from "lucide-react";

const steps = [
  { icon: Video, title: "Siapkan video", detail: "Pilih video sumber yang akan diputar selama siaran LIVE." },
  { icon: CalendarClock, title: "Atur jadwal", detail: "Tentukan tanggal, jam mulai, zona waktu, dan durasi siaran." },
  { icon: ShieldCheck, title: "Hubungkan YouTube LIVE", detail: "Akses YouTube LIVE akan diminta terpisah dari izin upload video biasa." },
  { icon: Server, title: "Streaming melalui Railway", detail: "Railway akan dipakai khusus untuk proses streaming LIVE, tidak untuk render atau publikasi biasa." },
];

export default function YouTubeLivePage() {
  return (
    <main className="video-page">
      <header className="video-header">
        <a href="/" className="back-link"><ArrowLeft size={16}/> Studio</a>
        <div className="video-header-title">
          <span className="eyebrow">KBMUSIK / LIVE BROADCAST</span>
          <h1>YouTube LIVE</h1>
          <p>Siapkan video dan jadwalkan siaran langsung ke channel Stillora Ambient.</p>
        </div>
      </header>

      <section className="youtube-connect-card" style={{ maxWidth: "none", textAlign: "left", padding: 24 }}>
        <div className="youtube-connect-icon" style={{ marginLeft: 0 }}><RadioTower size={28}/></div>
        <span className="eyebrow">WORKSPACE LIVE TERPISAH</span>
        <h2 style={{ marginTop: 8 }}>Persiapan YouTube LIVE</h2>
        <p className="youtube-connect-description">Menu LIVE disiapkan sebagai alur terpisah. Proses render video biasa dan worker render KBMusik tidak akan digunakan oleh fitur ini.</p>
        <div className="connected-status" style={{ marginTop: 16 }}>Tahap pembangunan — belum terhubung ke layanan streaming</div>
      </section>

      <div className="section-heading" style={{ marginTop: 24 }}>
        <div><h3>Alur siaran LIVE</h3><p>Empat bagian yang akan diselesaikan sebelum siaran otomatis dapat dijalankan.</p></div>
        <span className="step-tag">LIVE SETUP</span>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 12 }}>
        {steps.map((step, index) => {
          const Icon = step.icon;
          return (
            <section key={step.title} className="youtube-publications-panel" style={{ padding: 18 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
                <span className="step-tag">{String(index + 1).padStart(2, "0")}</span>
                <Icon size={19}/>
              </div>
              <h2 style={{ fontSize: 14, margin: "0 0 7px" }}>{step.title}</h2>
              <p style={{ color: "var(--muted)", fontSize: 11, lineHeight: 1.6, margin: 0 }}>{step.detail}</p>
            </section>
          );
        })}
      </div>

      <section className="youtube-publications-panel" style={{ marginTop: 16 }}>
        <div className="card-heading"><div><h2>Keamanan proses render</h2><p>Menu ini berada di jalur terpisah dan belum memulai proses apa pun.</p></div></div>
        <p style={{ color: "var(--muted)", fontSize: 11, lineHeight: 1.7, marginBottom: 0 }}>Tidak ada render yang dihentikan, dimulai ulang, atau diubah. Fitur LIVE baru akan menjalankan streaming setelah konfigurasi YouTube LIVE dan service Railway khusus LIVE selesai disiapkan.</p>
      </section>
    </main>
  );
}
