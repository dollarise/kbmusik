"use client";

import { useEffect, useState } from "react";
import { AudioWaveform, Clapperboard, CloudUpload, Clock3, FolderOpen, Gauge, ListMusic, Settings2, Youtube, LogIn, LogOut } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

const nav = [
  { label: "Studio", icon: AudioWaveform, active: true },
  { label: "Antrean Render", icon: Gauge },
  { label: "Video Jadi", icon: FolderOpen },
  { label: "Publikasi YouTube", icon: Youtube },
  { label: "Pengaturan", icon: Settings2 },
  { label: "Dashboard", icon: AudioWaveform },
];

const durations = ["1 Jam", "2 Jam", "3 Jam", "4 Jam", "5 Jam", "6 Jam", "8 Jam"];

export default function Home() {
  const [email, setEmail] = useState("");
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getSession().then(({ data }) => {
      setEmail(data.session?.user.email ?? "");
      setSignedIn(Boolean(data.session));
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setEmail(session?.user.email ?? "");
      setSignedIn(Boolean(session));
    });
    return () => listener.subscription.unsubscribe();
  }, []);
  async function logout() {
    const supabase = createClient();
    await supabase.auth.signOut();
    window.location.assign("/login");
  }
  return (
    <main className="shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark"><AudioWaveform size={21}/></span><span>kbmusik<small>INSTRUMEN</small></span></div>
        <div className="workspace-label">WORKSPACE</div>
        <nav>{nav.filter(({label}) => label !== "Dashboard").map(({label, icon: Icon, active}) => <a className={active ? "nav-item active" : "nav-item"} href={label === "Video Jadi" ? "/video-jadi" : label === "Publikasi YouTube" ? "/youtube" : label === "Login" ? "/login" : "#"} key={label}><Icon size={18}/>{label}</a>)}</nav>
        <div className="sidebar-bottom"><div className="status-dot"/> Sistem siap digunakan <span className="version">v0.1</span></div>
      </aside>
      <section className="main-area">
        <header className="topbar"><div><span className="eyebrow">AMBIENT PRODUCTION</span><h1>Studio</h1></div><div className="top-actions">{signedIn ? <><span className="cloud-state">{email}</span><button className="home-login-link" onClick={logout}><LogOut size={15}/> Keluar</button></> : <a href="/login" className="home-login-link"><LogIn size={15}/> Masuk</a>}<div className="avatar">{signedIn ? (email.charAt(0).toUpperCase() || "K") : "K"}</div></div></header>
        <div className="content">
          <section className="welcome"><div><span className="eyebrow">YOUR CREATIVE WORKSPACE</span><h2>Mulai produksi baru</h2><p>Bangun suasana, susun audio, lalu hasilkan video ambient berdurasi panjang.</p></div><div className="welcome-icon"><AudioWaveform size={34}/></div></section>
          <div className="section-heading"><div><h3>Produksi video</h3><p>Tentukan durasi dan siapkan materi produksi.</p></div><span className="step-tag">LANGKAH 01 / 03</span></div>
          <section className="panel"><div className="panel-title"><div className="panel-icon"><Clapperboard size={19}/></div><div><h4>Pengaturan produksi</h4><p>Durasi video akhir</p></div></div><div className="duration-grid">{durations.map((d, i) => <button className={i === 3 ? "duration selected" : "duration"} key={d}>{d}{i === 3 && <span>POPULER</span>}</button>)}</div><div className="field-grid"><label>Judul produksi<input placeholder="Contoh: Rainy Evening by the Fireplace"/></label><label>Nama proyek<input placeholder="Nama internal (opsional)"/></label></div><div className="asset-grid"><div className="asset-card"><div className="asset-icon"><ListMusic size={20}/></div><div><b>Musik ambient</b><p>Pilih satu file audio utama</p></div><button className="secondary">Pilih audio</button></div><div className="asset-card"><div className="asset-icon"><Clapperboard size={20}/></div><div><b>Video latar</b><p>Pilih satu video background</p></div><button className="secondary">Pilih video</button></div></div><div className="panel-footer"><span>Pastikan materi sudah tersedia sebelum render.</span><button className="primary" disabled> <Clapperboard size={16}/> Buat produksi</button></div></section>
          <div className="section-heading lower"><div><h3>Ringkasan workspace</h3><p>Pantau proses produksi dan publikasi.</p></div></div>
          <div className="stats-grid"><div className="stat-card"><span className="stat-icon"><Clock3 size={18}/></span><span>Dalam antrean</span><strong>0</strong></div><div className="stat-card"><span className="stat-icon"><Gauge size={18}/></span><span>Sedang dirender</span><strong>0</strong></div><div className="stat-card"><span className="stat-icon"><FolderOpen size={18}/></span><span>Video selesai</span><strong>0</strong></div><div className="stat-card"><span className="stat-icon"><CloudUpload size={18}/></span><span>Siap dipublikasikan</span><strong>0</strong></div></div>
          <footer>kbmusik <span>•</span> Independent Ambient Production Workspace</footer>
        </div>
      </section>
    </main>
  );
}
