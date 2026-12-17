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
    void loadConnection();
    const params = new URLSearchParams(window.location.search);
    const status = params.get("youtube");
    if (status === "connected") setNotice("Google berhasil dihubungkan. Izin YouTube dan Google Drive sudah diperbarui.");
    if (status === "error") setError("Koneksi Google belum berhasil: " + (params.get("reason") || "unknown_error"));
    if (status) window.history.replaceState({}, "", "/youtube");
  }, [loadConnection]);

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
            <p className="youtube-connect-description">Token Google disimpan terenkripsi di backend. Izin ini digunakan untuk publikasi YouTube dan penyimpanan file musik, video latar, serta hasil render di Google Drive.</p>
            <button className="youtube-connect-button" onClick={() => void connect()} disabled={connecting}>{connecting ? <Loader2 className="spin" size={16}/> : <ExternalLink size={16}/>} Hubungkan ulang akun Google</button>
          </> : <>
            <h2>Hubungkan channel YouTube</h2>
            <p className="youtube-connect-description">Masuk dengan akun Google yang memiliki channel tujuan. KBMusik meminta izin untuk membaca channel YouTube, mengunggah video, dan menyimpan file produksi ke Google Drive.</p>
            <button className="youtube-connect-button" onClick={() => void connect()} disabled={connecting}>{connecting ? <Loader2 className="spin" size={16}/> : <Youtube size={17}/>} Hubungkan dengan Google</button>
            <small className="youtube-connect-footnote">Anda akan diarahkan ke halaman persetujuan resmi Google.</small>
          </>}
        </section>
      }
    </main>
  );
}
