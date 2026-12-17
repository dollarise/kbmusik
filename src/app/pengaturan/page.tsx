"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, CheckCircle2, Cloud, Loader2, RefreshCw, Youtube, ExternalLink } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type LinkState = { connected_at: string } | null;

export default function SettingsPage() {
  const supabase = useMemo(() => createClient(), []);
  const [drive, setDrive] = useState<LinkState>(null);
  const [youtube, setYoutube] = useState<{ connected_at: string; channel_title: string | null; channel_handle: string | null } | null>(null);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState<"drive" | "youtube" | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [folderBusy, setFolderBusy] = useState(false);
  const [folderMessage, setFolderMessage] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) {
      setDrive(null); setYoutube(null); setLoading(false);
      setError("Masuk ke workspace untuk mengatur koneksi.");
      return;
    }
    const [d, y] = await Promise.all([
      supabase.functions.invoke("drive-oauth", { body: { action: "status" } }),
      supabase.from("youtube_connections").select("connected_at,channel_title,channel_handle").eq("user_id", auth.user.id).maybeSingle(),
    ]);
    if (d.error) setError("Gagal membaca status Google Drive: " + d.error.message);
    if (y.error) setError("Gagal membaca status YouTube: " + y.error.message);
    setDrive(d.data?.connected ? { connected_at: d.data.connected_at } : null);
    setYoutube(y.data);
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    void load();
    const params = new URLSearchParams(window.location.search);
    const driveStatus = params.get("drive");
    const youtubeStatus = params.get("youtube");
    if (driveStatus === "connected") setNotice("Google Drive berhasil dihubungkan secara terpisah.");
    if (driveStatus === "error") setError("Koneksi Google Drive gagal: " + (params.get("reason") || "unknown_error"));
    if (youtubeStatus === "connected") setNotice("YouTube berhasil dihubungkan secara terpisah.");
    if (youtubeStatus === "error") setError("Koneksi YouTube gagal: " + (params.get("reason") || "unknown_error"));
    if (driveStatus || youtubeStatus) window.history.replaceState({}, "", "/pengaturan");
  }, [load]);

  async function ensureYoutubeFolder() {
    setFolderBusy(true); setFolderMessage(""); setError("");
    const { data, error: invokeError } = await supabase.functions.invoke("drive-storage", { body: { action: "ensure_youtube_folder" } });
    if (invokeError || data?.error || !data?.folder?.id) {
      setError(invokeError?.message || data?.error || "Folder YouTube gagal disiapkan.");
    } else {
      setFolderMessage(data.created ? "Folder YouTube berhasil dibuat di Google Drive." : "Folder YouTube sudah tersedia di Google Drive.");
    }
    setFolderBusy(false);
  }

  async function connect(kind: "drive" | "youtube") {
    setConnecting(kind); setError(""); setNotice("");
    const functionName = kind === "drive" ? "drive-oauth" : "youtube-oauth";
    const { data, error: invokeError } = await supabase.functions.invoke(functionName, { body: { action: "start" } });
    if (invokeError || !data?.authorization_url) {
      setError(invokeError?.message || data?.error || "Tidak dapat memulai koneksi.");
      setConnecting(null);
      return;
    }
    window.location.assign(data.authorization_url);
  }

  return (
    <main className="video-page">
      <header className="video-header">
        <a href="/" className="back-link"><ArrowLeft size={16}/> Studio</a>
        <div className="video-header-title"><span className="eyebrow">WORKSPACE / INTEGRATIONS</span><h1>Pengaturan Akses</h1><p>Dua koneksi terpisah. Izin Google Drive tidak digabung dengan izin YouTube.</p></div>
        <button className="refresh-button" onClick={() => void load()} disabled={loading}><RefreshCw size={15}/> Muat ulang</button>
      </header>
      {notice && <div className="feedback success"><CheckCircle2 size={16}/>{notice}</div>}
      {error && <div className="feedback error">{error}</div>}
      {loading ? <div className="empty-state"><Loader2 className="spin" size={22}/> Memeriksa akses...</div> : (
        <div className="settings-access-grid">
          <section className="youtube-connect-card settings-access-card">
            <div className="youtube-connect-icon"><Cloud size={30}/></div>
            <span className="eyebrow">AKSES 01</span>
            <h2>Google Drive</h2>
            <p className="youtube-connect-description">Khusus penyimpanan dan pengambilan file musik, video latar, serta hasil render KBMusik. Tidak meminta izin channel YouTube.</p>
            <div className="connected-status">{drive ? <><CheckCircle2 size={16}/> Terhubung</> : "Belum terhubung"}</div>
            {drive?.connected_at && <small className="youtube-connect-footnote">Terhubung: {new Date(drive.connected_at).toLocaleString("id-ID")}</small>}
            <button className="youtube-connect-button" onClick={() => void connect("drive")} disabled={connecting !== null}>
              {connecting === "drive" ? <Loader2 className="spin" size={16}/> : <ExternalLink size={16}/>}
              {drive ? "Hubungkan ulang Google Drive" : "Hubungkan Google Drive"}
            </button>
            <button className="youtube-connect-button" onClick={() => void ensureYoutubeFolder()} disabled={!drive || folderBusy || connecting !== null}>
              {folderBusy ? <Loader2 className="spin" size={16}/> : <Cloud size={16}/>}
              Siapkan folder YouTube di Drive
            </button>
            {folderMessage && <small className="youtube-connect-footnote">{folderMessage}</small>}
          </section>
          <section className="youtube-connect-card settings-access-card">
            <div className="youtube-connect-icon"><Youtube size={30}/></div>
            <span className="eyebrow">AKSES 02</span>
            <h2>YouTube</h2>
            <p className="youtube-connect-description">Khusus membaca channel tujuan dan memublikasikan video. Tidak digunakan untuk menyimpan file media ke Drive.</p>
            <div className="connected-status">{youtube ? <><CheckCircle2 size={16}/> Terhubung</> : "Belum terhubung"}</div>
            {youtube && <small className="youtube-connect-footnote">{youtube.channel_title || youtube.channel_handle || "Channel terhubung"} · {new Date(youtube.connected_at).toLocaleString("id-ID")}</small>}
            <button className="youtube-connect-button" onClick={() => void connect("youtube")} disabled={connecting !== null}>
              {connecting === "youtube" ? <Loader2 className="spin" size={16}/> : <ExternalLink size={16}/>}
              {youtube ? "Hubungkan ulang YouTube" : "Hubungkan YouTube"}
            </button>
          </section>
        </div>
      )}
    </main>
  );
}
