"use client";

import { useState } from "react";
import { ArrowLeft, Clapperboard, Sparkles, MessageCircle, Eye, WandSparkles, Volume2, CalendarDays, CheckCircle2 } from "lucide-react";

const series = [
  { id: "choose", number: "01", title: "Choose Your Escape", hook: "Which Room Would You Choose Tonight?", description: "Tiga pilihan tempat atau suasana dalam satu Shorts. Ajak penonton memilih A, B, atau C di komentar.", format: "Pilihan visual · komentar A/B/C", icon: MessageCircle },
  { id: "transform", number: "02", title: "Satisfying Transformations", hook: "Wait Until You See the Final Result…", description: "Perubahan visual yang memuaskan dari kondisi biasa menjadi tempat yang luar biasa.", format: "Transformasi · kejutan visual", icon: WandSparkles },
  { id: "discover", number: "03", title: "Discover This Place", hook: "Would You Stay Here for 24 Hours?", description: "Tempat unik, tersembunyi, atau imajinatif yang membuat penonton penasaran.", format: "Rasa penasaran · eksplorasi", icon: Eye },
  { id: "guess", number: "04", title: "Guess the Sound", hook: "Can You Guess This Sound?", description: "Tantangan menebak suara hujan, api, ombak, atau suasana alam sebelum jawabannya muncul.", format: "Tebak suara · interaksi", icon: Volume2 },
  { id: "daily", number: "05", title: "Daily Escape Challenge", hook: "Your Daily 15-Second Escape.", description: "Serial rutin dengan suasana baru agar penonton punya alasan untuk kembali.", format: "Serial harian · penonton kembali", icon: CalendarDays },
];

export default function YouTubeShortsPage() {
  const [selected, setSelected] = useState(series[0].id);
  const active = series.find((item) => item.id === selected) ?? series[0];

  return (
    <main className="video-page">
      <header className="video-header">
        <a href="/" className="back-link"><ArrowLeft size={16}/> Studio</a>
        <div className="video-header-title">
          <span className="eyebrow">STILLORA AMBIENT / SHORT-FORM</span>
          <h1>YouTube Shorts</h1>
          <p>Ruang kerja khusus Shorts untuk menarik penonton dan mendapatkan subscriber baru.</p>
        </div>
      </header>

      <section className="youtube-publications-panel" style={{ marginBottom: 18 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 13 }}>
          <div className="youtube-connect-icon" style={{ width: 48, height: 48, margin: 0, flexShrink: 0 }}><Clapperboard size={23}/></div>
          <div>
            <span className="eyebrow">STRATEGI CHANNEL</span>
            <h2 style={{ margin: "5px 0" }}>Satu channel · Lima seri konten</h2>
            <p style={{ color: "var(--muted)", fontSize: 11, margin: 0 }}>Semua seri tetap berada dalam dunia visual Stillora Ambient.</p>
          </div>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 17 }}>
          {["Hook kuat di 1–2 detik pertama", "Format vertikal 9:16", "Target penonton Amerika", "Fokus pertumbuhan subscriber"].map((tag) => (
            <span key={tag} className="file-rules" style={{ margin: 0 }}><span>{tag}</span></span>
          ))}
        </div>
      </section>

      <div className="section-heading">
        <div><h3>Lima seri Shorts</h3><p>Pilih seri untuk melihat konsep dan contoh hook.</p></div>
        <span className="step-tag">KONSEP KONTEN</span>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(215px,1fr))", gap: 12 }}>
        {series.map((item) => {
          const Icon = item.icon;
          const isActive = selected === item.id;
          return (
            <button key={item.id} type="button" onClick={() => setSelected(item.id)} aria-pressed={isActive}
              style={{ textAlign: "left", minHeight: 150, padding: 16, borderRadius: 10, border: isActive ? "1px solid #83b7a8" : "1px solid var(--line)", background: isActive ? "#172724" : "var(--surface)", color: "var(--text)", cursor: "pointer" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 15 }}>
                <span className="eyebrow">{item.number} / SERIES</span>
                <Icon size={19} color={isActive ? "#a9d3c8" : "#8492a3"}/>
              </div>
              <b style={{ display: "block", fontSize: 13, marginBottom: 7 }}>{item.title}</b>
              <span style={{ color: "var(--muted)", fontSize: 10, lineHeight: 1.5 }}>{item.format}</span>
              {isActive && <div style={{ marginTop: 12, color: "#a9d3c8", fontSize: 10, display: "flex", alignItems: "center", gap: 5 }}><CheckCircle2 size={13}/> Dipilih</div>}
            </button>
          );
        })}
      </div>

      <section className="youtube-publications-panel" style={{ marginTop: 18 }}>
        <div className="card-heading">
          <div><span className="eyebrow">SERIES {active.number}</span><h2 style={{ marginTop: 6 }}>{active.title}</h2><p>{active.description}</p></div>
          <Sparkles size={22} color="#a9d3c8"/>
        </div>
        <div style={{ padding: 16, border: "1px solid #344b46", borderRadius: 9, background: "#14201f", marginTop: 14 }}>
          <span className="eyebrow">CONTOH HOOK BAHASA INGGRIS</span>
          <p style={{ fontSize: 17, fontWeight: 700, lineHeight: 1.4, margin: "9px 0 0", color: "#e0eee9" }}>{active.hook}</p>
        </div>
        <div className="youtube-note" style={{ marginTop: 14 }}>
          <Sparkles size={17}/>
          <span><b>Tahap awal — ruang konsep</b><small>Halaman ini baru menyiapkan pilihan seri. Pembuatan naskah, visual Flow, audio, render vertikal, preview, video jadi Shorts, dan publikasi akan dibangun sebagai tahapan berikutnya. Belum ada proses render atau publikasi yang dijalankan dari halaman ini.</small></span>
        </div>
      </section>
    </main>
  );
}
