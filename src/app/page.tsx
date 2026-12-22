"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { CalendarClock, CheckCircle2, ExternalLink, Loader2, RadioTower, RefreshCw, Square, Video, Factory, Settings2, LogIn, LogOut } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type Asset = { id: string; name: string; asset_type: string; mime_type: string; duration_seconds: number | null };
type Session = {
  id: string; source_asset_id: string; title: string; description: string;
  scheduled_start_at: string; privacy_status: string; status: string;
  youtube_broadcast_id: string | null; watch_url: string | null; last_error: string | null;
};

const statusLabel: Record<string, string> = {
  draft: "Siap dijadwalkan", preparing: "Menyiapkan", scheduled: "Terjadwal",
  starting: "Memulai", live: "Sedang LIVE", ended: "Selesai", failed: "Gagal", cancelled: "Dibatalkan",
};

export default function YouTubeLivePage() {
  const supabase = useMemo(() => createClient(), []);
  const isLivePage = usePathname() === "/live";
  const [assets, setAssets] = useState<Asset[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [authChecking, setAuthChecking] = useState(true);
  const [userEmail, setUserEmail] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [assetId, setAssetId] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [scheduledAt, setScheduledAt] = useState("");
  const [privacy, setPrivacy] = useState("private");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    const { data, error: invokeError } = await supabase.functions.invoke("youtube-live", { body: { action: "list" } });
    if (invokeError || data?.error) setError(data?.error || invokeError?.message || "Gagal memuat data LIVE.");
    else {
      const selected = data.assets || [];
      setSessions(data.sessions || []);
      setAssets(selected);
      if (!selected.some((asset: Asset) => asset.id === assetId)) setAssetId(selected[0]?.id || "");
    }
    setLoading(false);
  }, [supabase, assetId]);

  useEffect(() => {
    let active = true;
    const checkSession = async () => {
      const { data, error: sessionError } = await supabase.auth.getSession();
      if (!active) return;
      if (sessionError || !data.session) {
        window.location.replace("/login");
        return;
      }
      setUserEmail(data.session.user.email || "");
      setAuthChecking(false);
    };
    void checkSession();
    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) {
        setUserEmail("");
        window.location.replace("/login");
      } else {
        setUserEmail(session.user.email || "");
      }
    });
    return () => {
      active = false;
      authListener.subscription.unsubscribe();
    };
  }, [supabase]);

  useEffect(() => {
    if (!authChecking) void load();
  }, [load, authChecking]);

  async function logout() {
    await supabase.auth.signOut();
    window.location.assign("/login");
  }

  async function prepare() {
    setBusy("prepare"); setError(""); setNotice("");
    if (!assetId || !assets.some((asset) => asset.id === assetId) || !title.trim() || !scheduledAt) {
      setError("Tentukan video dari halaman Video Jadi, isi judul, dan tentukan waktu mulai LIVE.");
      setBusy(""); return;
    }
    const start = new Date(scheduledAt);
    if (!Number.isFinite(start.getTime()) || start.getTime() < Date.now() + 5 * 60 * 1000) {
      setError("Jadwalkan minimal 5 menit dari sekarang.");
      setBusy(""); return;
    }
    const { data, error: invokeError } = await supabase.functions.invoke("youtube-live", {
      body: { action: "prepare", asset_id: assetId, title: title.trim(), description, scheduled_start_at: start.toISOString(), privacy_status: privacy },
    });
    if (invokeError || data?.error) setError(data?.error || invokeError?.message || "Gagal menyiapkan broadcast YouTube.");
    else {
      setNotice("Broadcast dan stream YouTube berhasil dibuat. Langkah berikutnya: jadwalkan pengiriman melalui Railway.");
      setTitle(""); setDescription(""); setScheduledAt("");
      await load();
    }
    setBusy("");
  }

  async function schedule(sessionId: string) {
    setBusy(sessionId); setError(""); setNotice("");
    const { data, error: invokeError } = await supabase.functions.invoke("youtube-live", { body: { action: "schedule", session_id: sessionId } });
    if (invokeError || data?.error) setError(data?.error || invokeError?.message || "Gagal menjadwalkan LIVE.");
    else { setNotice(data.message || "LIVE berhasil dijadwalkan."); await load(); }
    setBusy("");
  }

  async function removeLiveAsset(assetId: string, restoreToVideoJadi: boolean) {
    const message = restoreToVideoJadi
      ? "Kembalikan video ini ke Video Jadi? Video akan dihapus dari daftar Video Live, tetapi file Google Drive tetap aman."
      : "Hapus video ini dari daftar Video Live? File asli di Google Drive tidak akan dihapus.";
    if (!window.confirm(message)) return;
    setBusy(assetId); setError(""); setNotice("");
    const { data, error: invokeError } = await supabase.functions.invoke("youtube-live", {
      body: { action: restoreToVideoJadi ? "unselect_asset" : "remove_asset", asset_id: assetId },
    });
    if (invokeError || data?.error) {
      setError(data?.error || invokeError?.message || "Video gagal dihapus dari daftar LIVE.");
    } else {
      setNotice(restoreToVideoJadi
        ? "Video dikembalikan ke Video Jadi. File Google Drive tetap aman."
        : "Video dihapus dari daftar Video Live. File Google Drive tetap aman.");
      await load();
    }
    setBusy("");
  }

  async function stop(sessionId: string) {
    if (!window.confirm("Hentikan jadwal atau siaran LIVE ini?")) return;
    setBusy(sessionId); setError(""); setNotice("");
    const { data, error: invokeError } = await supabase.functions.invoke("youtube-live", { body: { action: "stop", session_id: sessionId } });
    if (invokeError || data?.error) setError(data?.error || invokeError?.message || "Gagal menghentikan LIVE.");
    else { setNotice(data.message || "LIVE dihentikan."); await load(); }
    setBusy("");
  }

  if (authChecking) {
    return (
      <div className="shell live-workspace-shell" style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>
        <p style={{ color: "var(--muted)", fontSize: 13 }}>Memeriksa sesi LIVE...</p>
      </div>
    );
  }

  return (
    <div className="shell live-workspace-shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark brand-logo-mark"><img src="/kbmusik-symbol.svg" alt="KBMusik logo"/></span><span>KBMusik<small>LIVE WORKSPACE</small></span></div>
        <div className="workspace-label">MENU UTAMA</div>
        <nav>
          <a className={isLivePage ? "nav-item" : "nav-item active"} href="/"><Video size={17}/>Video Live</a>
          <a className={isLivePage ? "nav-item active" : "nav-item"} href="/live"><RadioTower size={17}/>LIVE</a>
          <a className="nav-item" href="https://kbmusik.web.id/"><Factory size={17}/>Produksi</a>
          <a className="nav-item" href="/pengaturan"><Settings2 size={17}/>Pengaturan</a>
          {!userEmail && <a className="nav-item" href="/login"><LogIn size={17}/>Login</a>}
        </nav>
        <div className="sidebar-bottom"><span className="status-dot"/>LIVE Workspace</div>
      </aside>
      <div className="main-area"><main className="video-page">
      <header className="topbar"><div><span className="eyebrow">KBMUSIK / LIVE BROADCAST</span><h1>{isLivePage ? "LIVE" : "Video Live"}</h1></div><div className="top-actions"><span className="cloud-state">{userEmail}</span><button className="home-login-link" onClick={() => void logout()}><LogOut size={15}/> Keluar</button><div className="avatar">{userEmail.charAt(0).toUpperCase() || "E"}</div></div></header>
      {isLivePage && <header className="video-header">
        <div className="video-header-title"><span className="eyebrow">KBMUSIK / LIVE BROADCAST</span><h1>LIVE</h1><p>Atur jadwal siaran langsung dan pantau status broadcast YouTube.</p></div>
        <button className="refresh-button" onClick={() => void load()} disabled={loading}><RefreshCw size={15}/> Muat ulang</button>
      </header>}

      {error && <div className="feedback error">{error}</div>}
      {notice && <div className="feedback success"><CheckCircle2 size={16}/>{notice}</div>}


      {!isLivePage && <>
        <header className="video-header">
          <div className="video-header-title">
            <span className="eyebrow">KBMUSIK / PUSTAKA VIDEO</span>
            <h1>Video Live</h1>
            <p>Video yang ditambahkan dari menu Video Jadi di Studio akan muncul di pustaka ini.</p>
          </div>
          <button className="refresh-button" onClick={() => void load()} disabled={loading}>
            {loading ? <Loader2 className="spin" size={15}/> : <RefreshCw size={15}/>} Muat ulang
          </button>
        </header>
        <div className="section-heading">
          <div><h3>Pustaka video</h3><p>{assets.length} video tersedia untuk digunakan pada siaran LIVE.</p></div>
          <span className="step-tag">VIDEO LIBRARY</span>
        </div>
        {loading ? <div className="empty-state"><Loader2 className="spin" size={22}/> Memuat pustaka video...</div> :
          assets.length === 0 ? <div className="empty-state">
            Belum ada video di pustaka. Buka Produksi → Video Jadi, lalu klik “Jadikan Video Live” pada video yang ingin digunakan.
          </div> :
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))", gap: 14 }}>
            {assets.map((asset) => (
              <section key={asset.id} className="youtube-publications-panel" style={{ padding: 18 }}>
                <div className="youtube-connect-icon" style={{ marginLeft: 0 }}><Video size={24}/></div>
                <h2 style={{ fontSize: 15, lineHeight: 1.5, overflowWrap: "anywhere" }}>{asset.name}</h2>
                <p style={{ color: "var(--muted)", fontSize: 12 }}>{asset.mime_type || "Video"}{asset.duration_seconds ? " · " + Math.round(asset.duration_seconds / 60) + " menit" : ""}</p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
                  <a className="youtube-connect-button" href="/live" style={{ display: "inline-flex", textDecoration: "none" }}>
                    <RadioTower size={15}/> Gunakan untuk LIVE
                  </a>
                  <button className="delete-button" onClick={() => void removeLiveAsset(asset.id, false)} disabled={busy !== ""}>
                    {busy === asset.id ? <Loader2 className="spin" size={14}/> : null} Hapus
                  </button>
                  <button className="refresh-button" onClick={() => void removeLiveAsset(asset.id, true)} disabled={busy !== ""}>
                    Kembalikan ke Video Jadi
                  </button>
                </div>
              </section>
            ))}
          </div>
        }
      </>}
 
      {isLivePage && <>
      <section className="youtube-connect-card" style={{ maxWidth: "none", textAlign: "left", padding: 24 }}>
        <div className="youtube-connect-icon" style={{ marginLeft: 0 }}><RadioTower size={28}/></div>
        <span className="eyebrow">SIARAN BARU</span>
        <h2 style={{ marginTop: 8 }}>Buat jadwal YouTube LIVE</h2>
        <p className="youtube-connect-description">Pilih video yang sudah ditentukan dari halaman Video Jadi di KBMusik Studio. KBMusik akan membuat broadcast dan stream YouTube, lalu Railway khusus LIVE mengirim video pada waktu yang ditentukan.</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 14, marginTop: 18 }}>
          <label className="form-field"><span>Video sumber</span>
            <select value={assetId} onChange={(e) => setAssetId(e.target.value)} disabled={loading || !assets.length}>
              {!assets.length && <option value="">Belum ada video yang ditentukan dari Video Jadi</option>}
              {assets.map((asset) => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
            </select>
          </label>
          <label className="form-field"><span>Judul LIVE</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} placeholder="Contoh: Christmas Eve — Peaceful Piano" />
          </label>
          <label className="form-field"><span>Waktu mulai (zona waktu perangkat)</span>
            <input type="datetime-local" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} />
          </label>
          <label className="form-field"><span>Privasi siaran</span>
            <select value={privacy} onChange={(e) => setPrivacy(e.target.value)}>
              <option value="private">Private — uji coba</option>
              <option value="unlisted">Unlisted</option>
              <option value="public">Public</option>
            </select>
          </label>
        </div>
        <label className="form-field" style={{ display: "block", marginTop: 14 }}><span>Deskripsi (opsional)</span>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={5000} placeholder="Deskripsi siaran LIVE..." />
        </label>
        <button className="youtube-connect-button" style={{ marginTop: 16 }} onClick={() => void prepare()} disabled={busy !== "" || loading || !assets.length || !title.trim() || !scheduledAt}>
          {busy === "prepare" ? <Loader2 className="spin" size={16}/> : <Video size={16}/>} Siapkan broadcast YouTube
        </button>
        <p className="youtube-connect-description" style={{ marginTop: 12 }}>Langkah ini membuat broadcast terjadwal di YouTube, tetapi belum memulai streaming. Kunci stream disimpan terenkripsi dan tidak ditampilkan di browser.</p>
      </section>

      <div className="section-heading" style={{ marginTop: 24 }}>
        <div><h3>Jadwal dan riwayat LIVE</h3><p>Setiap siaran dibuat terpisah dan dapat memiliki waktu mulai sendiri.</p></div>
        <span className="step-tag">LIVE QUEUE</span>
      </div>

      {loading ? <div className="empty-state"><Loader2 className="spin" size={22}/> Memuat sesi LIVE...</div> :
        sessions.length === 0 ? <div className="empty-state">Belum ada sesi YouTube LIVE.</div> :
        <div style={{ display: "grid", gap: 12 }}>
          {sessions.map((session) => (
            <section key={session.id} className="youtube-publications-panel" style={{ padding: 18 }}>
              <div className="card-heading">
                <div><h2>{session.title}</h2><p>{new Date(session.scheduled_start_at).toLocaleString()} · {statusLabel[session.status] || session.status}</p></div>
                <span className="step-tag">{session.privacy_status.toUpperCase()}</span>
              </div>
              {session.last_error && <p className="feedback error">{session.last_error}</p>}
              <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 14 }}>
                {session.watch_url && <a className="refresh-button" href={session.watch_url} target="_blank" rel="noreferrer"><ExternalLink size={14}/> Buka YouTube</a>}
                {["draft", "failed"].includes(session.status) && <button className="youtube-connect-button" onClick={() => void schedule(session.id)} disabled={busy !== ""}>{busy === session.id ? <Loader2 className="spin" size={15}/> : <CalendarClock size={15}/>} Jadwalkan otomatis</button>}
                {["scheduled", "starting", "live"].includes(session.status) && <button className="refresh-button" onClick={() => void stop(session.id)} disabled={busy !== ""}><Square size={14}/> Hentikan LIVE</button>}
              </div>
            </section>
          ))}
        </div>
      }

      <section className="youtube-publications-panel" style={{ marginTop: 16 }}>
        <div className="card-heading"><div><h2>Pemisahan layanan</h2><p>Railway hanya menjalankan transport YouTube LIVE.</p></div></div>
        <p style={{ color: "var(--muted)", fontSize: 11, lineHeight: 1.7, marginBottom: 0 }}>Fitur ini tidak menggunakan worker render, antrean produksi, atau publikasi video biasa. Video sumber dibaca dari Google Drive dan dikirim langsung ke endpoint ingest YouTube.</p>
      </section>
      </>}

        </main></div>
    </div>
  );
}
