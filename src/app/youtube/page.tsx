"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, CheckCircle2, ExternalLink, Loader2, RefreshCw, Youtube } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type Connection = {
  id: string;
  channel_id: string;
  channel_title: string | null;
  channel_handle: string | null;
  scopes: string[];
  connected_at: string;
};

export default function YouTubePage() {
  const supabase = useMemo(() => createClient(), []);
  const [connection, setConnection] = useState<Connection | null>(null);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [publications, setPublications] = useState<Array<{id:string;title:string;status:string;scheduled_at:string|null;published_at:string|null;youtube_video_id:string|null;last_error:string|null}>>([]);
  const [loadingPublications, setLoadingPublications] = useState(false);
  const [updatingPublication, setUpdatingPublication] = useState("");

  const loadPublications = useCallback(async (silent = false) => {
    if (!silent) setLoadingPublications(true);
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) { setPublications([]); if (!silent) setLoadingPublications(false); return; }
    const { data, error: publicationError } = await supabase.from("youtube_publications")
      .select("id,title,status,scheduled_at,published_at,youtube_video_id,last_error")
      .eq("user_id", auth.user.id).order("created_at", { ascending: false }).limit(100);
    if (publicationError) setError(publicationError.message);
    else setPublications(data ?? []);
    if (!silent) setLoadingPublications(false);
  }, [supabase]);

  const loadConnection = useCallback(async () => {
    setLoading(true);
    setError("");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) {
      setConnection(null);
      setLoading(false);
      return;
    }
    const { data, error: queryError } = await supabase
      .from("youtube_connections")
      .select("id,channel_id,channel_title,channel_handle,scopes,connected_at")
      .eq("user_id", auth.user.id)
      .maybeSingle();
    if (queryError) setError(queryError.message);
    setConnection(data as Connection | null);
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadPublications(true);
    }, 15000);
    return () => window.clearInterval(timer);
  }, [loadPublications]);

  useEffect(() => {
    void loadConnection();
    void loadPublications();
    const params = new URLSearchParams(window.location.search);
    const status = params.get("youtube");
    if (status === "connected") setNotice("Akses YouTube berhasil dihubungkan.");
    if (status === "error") setError("Koneksi Google belum berhasil: " + (params.get("reason") || "unknown_error"));
    if (status) window.history.replaceState({}, "", "/youtube");
  }, [loadConnection, loadPublications]);

  async function cancelPublication(id: string) {
    setUpdatingPublication(id);
    setError("");
    const { error: updateError } = await supabase.from("youtube_publications")
      .update({ status: "cancelled", updated_at: new Date().toISOString() })
      .eq("id", id).eq("status", "scheduled");
    if (updateError) setError("Jadwal gagal dibatalkan: " + updateError.message);
    else { setNotice("Jadwal publikasi dibatalkan."); await loadPublications(); }
    setUpdatingPublication("");
  }

  async function retryPublication(item: typeof publications[number]) {
    if (item.youtube_video_id) {
      setError("Video sudah memiliki ID YouTube. Pengiriman ulang diblokir agar tidak membuat video duplikat.");
      return;
    }
    setUpdatingPublication(item.id);
    setError("");
    const { error: updateError } = await supabase.from("youtube_publications")
      .update({ status: "scheduled", scheduled_at: new Date().toISOString(), last_error: null, updated_at: new Date().toISOString() })
      .eq("id", item.id).eq("status", "failed").is("youtube_video_id", null);
    if (updateError) setError("Publikasi gagal dimasukkan ulang: " + updateError.message);
    else { setNotice("Publikasi dimasukkan kembali ke antrean."); await loadPublications(); }
    setUpdatingPublication("");
  }

  async function connect() {
    setConnecting(true);
    setError("");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) {
      window.location.assign("/login");
      return;
    }
    const { data, error: invokeError } = await supabase.functions.invoke("youtube-oauth", {
      body: { action: "start" },
    });
    if (invokeError || !data?.authorization_url) {
      setError(invokeError?.message || data?.error || "Tidak dapat memulai koneksi YouTube.");
      setConnecting(false);
      return;
    }
    window.location.assign(data.authorization_url);
  }

  return (
    <main className="video-page">
      <header className="video-header">
        <a href="/" className="back-link"><ArrowLeft size={16}/> Studio</a>
        <div className="video-header-title"><span className="eyebrow">CHANNEL / INTEGRATION</span><h1>Publikasi YouTube</h1><p>Hubungkan channel agar video dan thumbnail dapat dikirim melalui OAuth resmi Google.</p></div>
        <button className="refresh-button" onClick={() => void loadConnection()} disabled={loading}><RefreshCw size={15}/> Muat ulang</button>
      </header>
      {error && <div className="feedback error">{error}</div>}
      {notice && <div className="feedback success"><CheckCircle2 size={16}/>{notice}</div>}
      {loading ? <div className="empty-state"><Loader2 className="spin" size={22}/> Memeriksa koneksi...</div> :
        <section className="youtube-connect-card">
          <div className="youtube-connect-icon"><Youtube size={30}/></div>
          <span className="eyebrow">YOUTUBE CHANNEL</span>
          {connection ? <>
            <h2>{connection.channel_title || "Channel terhubung"}</h2>
            <p className="youtube-channel-id">{connection.channel_handle || connection.channel_id}</p>
            <div className="connected-status"><CheckCircle2 size={16}/> Terhubung dengan aman</div>
            <p className="youtube-connect-description">Token YouTube disimpan terenkripsi di backend dan hanya digunakan untuk membaca channel serta publikasi video.</p>
            <button className="youtube-connect-button" onClick={() => void connect()} disabled={connecting}>{connecting ? <Loader2 className="spin" size={16}/> : <ExternalLink size={16}/>} Hubungkan ulang akun Google</button>
          </> : <>
            <h2>Hubungkan channel YouTube</h2>
            <p className="youtube-connect-description">Masuk dengan akun Google yang memiliki channel tujuan. Koneksi ini hanya meminta izin YouTube; akses Google Drive diatur terpisah pada menu Pengaturan.</p>
            <button className="youtube-connect-button" onClick={() => void connect()} disabled={connecting}>{connecting ? <Loader2 className="spin" size={16}/> : <Youtube size={17}/>} Hubungkan dengan Google</button>
            <small className="youtube-connect-footnote">Anda akan diarahkan ke halaman persetujuan resmi Google.</small>
          </>}
        </section>
      }
      <section className="youtube-publications-panel">
        <div className="card-heading"><div><h2>Riwayat & antrean publikasi</h2><p>Daftar video yang dijadwalkan, dikirim, atau sudah tayang. Status diperbarui otomatis setiap 15 detik.</p></div><button className="refresh-button" onClick={() => void loadPublications()} disabled={loadingPublications}><RefreshCw size={14}/> Perbarui</button></div>
        <a className="publication-manage-link" href="/video-jadi">Pilih video jadi untuk membuat jadwal publikasi →</a>
        {loadingPublications ? <p className="publication-empty">Memuat riwayat...</p> : publications.length === 0 ? <p className="publication-empty">Belum ada publikasi. Buat jadwal dari menu Video Jadi.</p> : <div className="publication-history">
          {publications.map((item) => <div className="publication-history-row" key={item.id}>
            <b>{item.title}</b>
            <span className={"publication-status " + item.status}>{item.status === "scheduled" ? "Terjadwal" : item.status === "upload_requested" || item.status === "uploading" ? "Sedang upload" : item.status === "uploaded_private" ? "Sudah diunggah · Private" : item.status === "uploaded_scheduled" ? "Sudah diunggah · Terjadwal" : item.status === "published" ? "Berhasil tayang" : item.status === "failed" ? "Gagal" : item.status === "needs_review" ? "Perlu pemeriksaan manual" : item.status === "cancelled" ? "Dibatalkan" : item.status}</span>
            <small>{item.scheduled_at ? "Jadwal: " + new Date(item.scheduled_at).toLocaleString("id-ID") : "Jadwal tidak tersedia"}</small>
            {item.published_at && <small>Tayang: {new Date(item.published_at).toLocaleString("id-ID")}</small>}
            {item.youtube_video_id && <a href={"https://www.youtube.com/watch?v=" + item.youtube_video_id} target="_blank" rel="noreferrer">Buka video YouTube ↗</a>}
            {item.status === "needs_review" && <small className="publication-error">Jangan tekan coba lagi atau buat jadwal baru dulu. Periksa YouTube Studio untuk memastikan apakah video sudah masuk. Jika sudah tayang, cocokkan judul dan waktu publikasinya sebelum mengambil tindakan.</small>}
            {item.last_error && <small className="publication-error">{item.last_error}</small>}
            {item.status === "scheduled" && <button className="refresh-button" onClick={() => void cancelPublication(item.id)} disabled={updatingPublication === item.id}>{updatingPublication === item.id ? <Loader2 className="spin" size={14}/> : null} Batalkan jadwal</button>}
            {item.status === "failed" && !item.youtube_video_id && <button className="refresh-button" onClick={() => void retryPublication(item)} disabled={updatingPublication === item.id}>{updatingPublication === item.id ? <Loader2 className="spin" size={14}/> : <RefreshCw size={14}/>} Coba lagi sekarang</button>}
          </div>)}
        </div>}
      </section>
    </main>
  );
}
