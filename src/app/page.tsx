"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { ArrowLeft, CalendarClock, CheckCircle2, ExternalLink, Loader2, RadioTower, RefreshCw, Square, Video, Settings2, LogIn, LogOut, Factory } from "lucide-react";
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
  const [availableAssets, setAvailableAssets] = useState<Asset[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [authChecking, setAuthChecking] = useState(true);
  const [userEmail, setUserEmail] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [driveNotice, setDriveNotice] = useState("");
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
      setAssets(selected);
      setAvailableAssets(data.available_assets || []);
      setSessions(data.sessions || []);
      setDriveNotice(data.drive_notice || "");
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
      setError("Tambahkan dan pilih video di daftar Video Live, isi judul, dan tentukan waktu mulai LIVE.");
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

  async function changeLiveSelection(assetId: string, selected: boolean) {
    setBusy(assetId); setError(""); setNotice("");
    const { data, error: invokeError } = await supabase.functions.invoke("youtube-live", {
      body: { action: selected ? "select_asset" : "unselect_asset", asset_id: assetId },
    });
    if (invokeError || data?.error) setError(data?.error || invokeError?.message || "Gagal memperbarui pilihan video LIVE.");
    else {
      if (!selected) setAssetId((current) => current === assetId ? "" : current);
      setNotice(selected ? "Video ditambahkan ke daftar Video Live." : "Video dihapus dari daftar pilihan LIVE.");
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
        <div className="brand"><span className="brand-mark"><RadioTower size={19}/></span><span>KBMusik<small>LIVE WORKSPACE</small></span></div>
        <div className="workspace-label">MENU UTAMA</div>
        <nav>
          <a className={isLivePage ? "nav-item" : "nav-item active"} href="/"><Video size={17}/>Video Live</a>
          <a className={isLivePage ? "nav-item active" : "nav-item"} href="/live"><RadioTower size={17}/>LIVE</a>
          <a className="nav-item" href="/settings"><Settings2 size={17}/>Pengaturan</a>
          {!userEmail && <a className="nav-item" href="/login"><LogIn size={17}/>Login</a>}
          <a className="nav-item" href="https://kbmusik.web.id/"><Factory size={17}/>Produksi</a>
        </nav>
        <div className="sidebar-bottom"><span className="status-dot"/>LIVE Workspace</div>
      </aside>
      <div className="main-area"><main className="video-page">
      <header className="topbar"><div><span className="eyebrow">KBMUSIK / LIVE BROADCAST</span><h1>{isLivePage ? "LIVE" : "Video Live"}</h1></div><div className="top-actions"><span className="cloud-state">{userEmail}</span><button className="home-login-link" onClick={() => void logout()}><LogOut size={15}/> Keluar</button><div className="avatar">{userEmail.charAt(0).toUpperCase() || "E"}</div></div></header>
      {!isLivePage && <header className="video-header">
        <a href="https://kbmusik.web.id/" className="back-link"><ArrowLeft size={16}/> Produksi</a>
        <div className="video-header-title">
          <span className="eyebrow">KBMUSIK / LIVE BROADCAST</span>
          <h1>Video Live</h1>
          <p>Daftar video Google Drive yang tersedia untuk digunakan sebagai sumber siaran LIVE.</p>
        </div>
        <button className="refresh-button" onClick={() => void load()} disabled={loading}><RefreshCw size={15}/> Muat ulang</button>
      </header>}
      {isLivePage && <header className="video-header">
        <div className="video-header-title"><span className="eyebrow">KBMUSIK / LIVE BROADCAST</span><h1>LIVE</h1><p>Atur jadwal siaran langsung dan pantau status broadcast YouTube.</p></div>
        <button className="refresh-button" onClick={() => void load()} disabled={loading}><RefreshCw size={15}/> Muat ulang</button>
      </header>}

      {error && <div className="feedback error">{error}</div>}
      {driveNotice && <div className="feedback error">{driveNotice}</div>}
      {notice && <div className="feedback success"><CheckCircle2 size={16}/>{notice}</div>}

      {!isLivePage && <>
      <section className="youtube-publications-panel" style={{ maxWidth: "none", marginBottom: 16 }}>
        <div className="card-heading">
          <div><h2>Video Live — pilihan Mas</h2><p>{assets.length} video yang secara khusus dipilih untuk siaran LIVE.</p></div>
          <span className="count-pill">{assets.length}</span>
        </div>
        {loading ? <p style={{ color: "var(--muted)", fontSize: 11 }}>Memuat daftar pilihan LIVE...</p> :
          assets.length === 0 ? <p style={{ color: "var(--muted)", fontSize: 11 }}>Belum ada video yang dipilih. Tambahkan video dari daftar Google Drive di bawah.</p> :
          <div style={{ display: "grid", gap: 8 }}>
            {assets.map((asset) => (
              <div key={asset.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: 13, borderRadius: 8, border: assetId === asset.id ? "1px solid #83b7a8" : "1px solid #293744", background: assetId === asset.id ? "#1b2d2b" : "#0f151d", color: "#edf2f7" }}>
                <Video size={18} color="#a9d3c8"/>
                <button type="button" onClick={() => setAssetId(asset.id)} style={{ flex: 1, minWidth: 0, textAlign: "left", fontSize: 11, overflowWrap: "anywhere", color: "inherit", background: "transparent", border: 0, cursor: "pointer" }}>{asset.name}</button>
                <span style={{ fontSize: 10, color: "#b8d9cf" }}>{assetId === asset.id ? "Dipilih untuk jadwal" : "Video Live"}</span>
                <button type="button" onClick={() => void changeLiveSelection(asset.id, false)} disabled={busy !== ""} className="refresh-button" style={{ padding: "7px 9px" }}>{busy === asset.id ? <Loader2 className="spin" size={13}/> : "Hapus"}</button>
              </div>
            ))}
          </div>
        }
      </section>

      <section className="youtube-publications-panel" style={{ maxWidth: "none", marginBottom: 16 }}>
        <div className="card-heading">
          <div><h2>Pilih dari Google Drive</h2><p>{availableAssets.length} video tersedia di folder YouTube. Video di sini belum otomatis menjadi video LIVE.</p></div>
          <span className="count-pill">{availableAssets.length}</span>
        </div>
        {loading ? <p style={{ color: "var(--muted)", fontSize: 11 }}>Memuat video Google Drive...</p> :
          availableAssets.length === 0 ? <p style={{ color: "var(--muted)", fontSize: 11 }}>Belum ada video di folder YouTube Google Drive.</p> :
          <div style={{ display: "grid", gap: 8 }}>
            {availableAssets.map((asset) => {
              const selected = assets.some((item) => item.id === asset.id);
              return (
                <div key={asset.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: 13, borderRadius: 8, border: "1px solid #293744", background: "#0f151d", color: "#edf2f7" }}>
                  <Video size={18} color="#a9d3c8"/>
                  <span style={{ flex: 1, minWidth: 0, fontSize: 11, overflowWrap: "anywhere" }}>{asset.name}</span>
                  <button type="button" onClick={() => void changeLiveSelection(asset.id, !selected)} disabled={busy !== ""} className="refresh-button" style={{ padding: "7px 9px" }}>
                    {busy === asset.id ? <Loader2 className="spin" size={13}/> : selected ? "Sudah dipilih" : "Tambahkan ke Video Live"}
                  </button>
                </div>
              );
            })}
          </div>
        }
      </section>

      </>}

      {isLivePage && <>
      <section className="youtube-connect-card" style={{ maxWidth: "none", textAlign: "left", padding: 24 }}>
        <div className="youtube-connect-icon" style={{ marginLeft: 0 }}><RadioTower size={28}/></div>
        <span className="eyebrow">SIARAN BARU</span>
        <h2 style={{ marginTop: 8 }}>Buat jadwal YouTube LIVE</h2>
        <p className="youtube-connect-description">Pilih video yang sudah tersimpan di Google Drive. KBMusik akan membuat broadcast dan stream YouTube, lalu Railway khusus LIVE mengirim video pada waktu yang ditentukan.</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 14, marginTop: 18 }}>
          <label className="form-field"><span>Video sumber</span>
            <select value={assetId} onChange={(e) => setAssetId(e.target.value)} disabled={loading || !assets.length}>
              {!assets.length && <option value="">Belum ada video pilihan LIVE</option>}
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

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { ArrowLeft, CalendarClock, CheckCircle2, ExternalLink, Loader2, RadioTower, RefreshCw, Square, Video, Settings2, LogIn, LogOut, Factory } from "lucide-react";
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
  const [availableAssets, setAvailableAssets] = useState<Asset[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [authChecking, setAuthChecking] = useState(true);
  const [userEmail, setUserEmail] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [driveNotice, setDriveNotice] = useState("");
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
      setAssets(selected);
      setAvailableAssets(data.available_assets || []);
      setSessions(data.sessions || []);
      setDriveNotice(data.drive_notice || "");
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
      setError("Tambahkan dan pilih video di daftar Video Live, isi judul, dan tentukan waktu mulai LIVE.");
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

  async function changeLiveSelection(assetId: string, selected: boolean) {
    setBusy(assetId); setError(""); setNotice("");
    const { data, error: invokeError } = await supabase.functions.invoke("youtube-live", {
      body: { action: selected ? "select_asset" : "unselect_asset", asset_id: assetId },
    });
    if (invokeError || data?.error) setError(data?.error || invokeError?.message || "Gagal memperbarui pilihan video LIVE.");
    else {
      if (!selected) setAssetId((current) => current === assetId ? "" : current);
      setNotice(selected ? "Video ditambahkan ke daftar Video Live." : "Video dihapus dari daftar pilihan LIVE.");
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
        <div className="brand"><span className="brand-mark"><RadioTower size={19}/></span><span>KBMusik<small>LIVE WORKSPACE</small></span></div>
        <div className="workspace-label">MENU UTAMA</div>
        <nav>
          <a className={isLivePage ? "nav-item" : "nav-item active"} href="/"><Video size={17}/>Video Live</a>
          <a className={isLivePage ? "nav-item active" : "nav-item"} href="/live"><RadioTower size={17}/>LIVE</a>
          <a className="nav-item" href="/settings"><Settings2 size={17}/>Pengaturan</a>
          {!userEmail && <a className="nav-item" href="/login"><LogIn size={17}/>Login</a>}
          <a className="nav-item" href="https://kbmusik.web.id/"><Factory size={17}/>Produksi</a>
        </nav>
        <div className="sidebar-bottom"><span className="status-dot"/>LIVE Workspace</div>
      </aside>
      <div className="main-area"><main className="video-page">
      <header className="topbar"><div><span className="eyebrow">KBMUSIK / LIVE BROADCAST</span><h1>{isLivePage ? "LIVE" : "Video Live"}</h1></div><div className="top-actions"><span className="cloud-state">{userEmail}</span><button className="home-login-link" onClick={() => void logout()}><LogOut size={15}/> Keluar</button><div className="avatar">{userEmail.charAt(0).toUpperCase() || "E"}</div></div></header>
      {!isLivePage && <header className="video-header">
        <a href="https://kbmusik.web.id/" className="back-link"><ArrowLeft size={16}/> Produksi</a>
        <div className="video-header-title">
          <span className="eyebrow">KBMUSIK / LIVE BROADCAST</span>
          <h1>Video Live</h1>
          <p>Daftar video Google Drive yang tersedia untuk digunakan sebagai sumber siaran LIVE.</p>
        </div>
        <button className="refresh-button" onClick={() => void load()} disabled={loading}><RefreshCw size={15}/> Muat ulang</button>
      </header>}
      {isLivePage && <header className="video-header">
        <div className="video-header-title"><span className="eyebrow">KBMUSIK / LIVE BROADCAST</span><h1>LIVE</h1><p>Atur jadwal siaran langsung dan pantau status broadcast YouTube.</p></div>
        <button className="refresh-button" onClick={() => void load()} disabled={loading}><RefreshCw size={15}/> Muat ulang</button>
      </header>}

      {error && <div className="feedback error">{error}</div>}
      {driveNotice && <div className="feedback error">{driveNotice}</div>}
      {notice && <div className="feedback success"><CheckCircle2 size={16}/>{notice}</div>}

      {!isLivePage && <>
      <section className="youtube-publications-panel" style={{ maxWidth: "none", marginBottom: 16 }}>
        <div className="card-heading">
          <div><h2>Video Live — pilihan Mas</h2><p>{assets.length} video yang secara khusus dipilih untuk siaran LIVE.</p></div>
          <span className="count-pill">{assets.length}</span>
        </div>
        {loading ? <p style={{ color: "var(--muted)", fontSize: 11 }}>Memuat daftar pilihan LIVE...</p> :
          assets.length === 0 ? <p style={{ color: "var(--muted)", fontSize: 11 }}>Belum ada video yang dipilih. Tambahkan video dari daftar Google Drive di bawah.</p> :
          <div style={{ display: "grid", gap: 8 }}>
            {assets.map((asset) => (
              <div key={asset.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: 13, borderRadius: 8, border: assetId === asset.id ? "1px solid #83b7a8" : "1px solid #293744", background: assetId === asset.id ? "#1b2d2b" : "#0f151d", color: "#edf2f7" }}>
                <Video size={18} color="#a9d3c8"/>
                <button type="button" onClick={() => setAssetId(asset.id)} style={{ flex: 1, minWidth: 0, textAlign: "left", fontSize: 11, overflowWrap: "anywhere", color: "inherit", background: "transparent", border: 0, cursor: "pointer" }}>{asset.name}</button>
                <span style={{ fontSize: 10, color: "#b8d9cf" }}>{assetId === asset.id ? "Dipilih untuk jadwal" : "Video Live"}</span>
                <button type="button" onClick={() => void changeLiveSelection(asset.id, false)} disabled={busy !== ""} className="refresh-button" style={{ padding: "7px 9px" }}>{busy === asset.id ? <Loader2 className="spin" size={13}/> : "Hapus"}</button>
              </div>
            ))}
          </div>
        }
      </section>

      <section className="youtube-publications-panel" style={{ maxWidth: "none", marginBottom: 16 }}>
        <div className="card-heading">
          <div><h2>Pilih dari Google Drive</h2><p>{availableAssets.length} video tersedia di folder YouTube. Video di sini belum otomatis menjadi video LIVE.</p></div>
          <span className="count-pill">{availableAssets.length}</span>
        </div>
        {loading ? <p style={{ color: "var(--muted)", fontSize: 11 }}>Memuat video Google Drive...</p> :
          availableAssets.length === 0 ? <p style={{ color: "var(--muted)", fontSize: 11 }}>Belum ada video di folder YouTube Google Drive.</p> :
          <div style={{ display: "grid", gap: 8 }}>
            {availableAssets.map((asset) => {
              const selected = assets.some((item) => item.id === asset.id);
              return (
                <div key={asset.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: 13, borderRadius: 8, border: "1px solid #293744", background: "#0f151d", color: "#edf2f7" }}>
                  <Video size={18} color="#a9d3c8"/>
                  <span style={{ flex: 1, minWidth: 0, fontSize: 11, overflowWrap: "anywhere" }}>{asset.name}</span>
                  <button type="button" onClick={() => void changeLiveSelection(asset.id, !selected)} disabled={busy !== ""} className="refresh-button" style={{ padding: "7px 9px" }}>
                    {busy === asset.id ? <Loader2 className="spin" size={13}/> : selected ? "Sudah dipilih" : "Tambahkan ke Video Live"}
                  </button>
                </div>
              );
            })}
          </div>
        }
      </section>

      </>}

      {isLivePage && <>
      <section className="youtube-connect-card" style={{ maxWidth: "none", textAlign: "left", padding: 24 }}>
        <div className="youtube-connect-icon" style={{ marginLeft: 0 }}><RadioTower size={28}/></div>
        <span className="eyebrow">SIARAN BARU</span>
        <h2 style={{ marginTop: 8 }}>Buat jadwal YouTube LIVE</h2>
        <p className="youtube-connect-description">Pilih video yang sudah tersimpan di Google Drive. KBMusik akan membuat broadcast dan stream YouTube, lalu Railway khusus LIVE mengirim video pada waktu yang ditentukan.</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 14, marginTop: 18 }}>
          <label className="form-field"><span>Video sumber</span>
            <select value={assetId} onChange={(e) => setAssetId(e.target.value)} disabled={loading || !assets.length}>
              {!assets.length && <option value="">Belum ada video pilihan LIVE</option>}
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
