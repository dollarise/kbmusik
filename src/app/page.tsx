"use client";

import { useEffect, useRef, useState } from "react";
import { AudioWaveform, Clapperboard, CloudUpload, Clock3, FolderOpen, Gauge, ListMusic, Settings2, Youtube, LogIn, LogOut, LoaderCircle, CheckCircle2, AlertCircle, FileAudio, Film, RadioTower, ImagePlus, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

const nav = [
  { label: "Studio", icon: AudioWaveform, active: true },
  { label: "Antrean Render", icon: Gauge },
  { label: "Tes Video", icon: Film },
  { label: "Video Jadi", icon: FolderOpen },
  { label: "Publikasi YouTube", icon: Youtube },
  { label: "YouTube Shorts", icon: Clapperboard },
  { label: "Live", icon: RadioTower },
  { label: "Pengaturan", icon: Settings2 },
  { label: "Login", icon: LogIn },
];
const durations = [1, 2, 3, 4, 5, 6, 8];

type Asset = { id: string; name: string; size_bytes: number };

export default function Home() {
  const [email, setEmail] = useState("");
  const [signedIn, setSignedIn] = useState(false);
  const [duration, setDuration] = useState(4);
  const [title, setTitle] = useState("");
  const [music, setMusic] = useState<Asset | null>(null);
  const [background, setBackground] = useState<Asset | null>(null);
  const [thumbnail, setThumbnail] = useState<File | null>(null);
  const [thumbnailPreview, setThumbnailPreview] = useState("");
  const [uploading, setUploading] = useState<"audio" | "video" | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [creating, setCreating] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [stats, setStats] = useState({ queued: 0, processing: 0, completed: 0, ready: 0 });
  const audioRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLInputElement>(null);
  const thumbnailRef = useRef<HTMLInputElement>(null);

  const supabase = createClient();

  async function loadWorkspace(userId: string) {
    const { data } = await supabase.from("production_jobs").select("status").eq("user_id", userId);
    const jobs = data ?? [];
    setStats({
      queued: jobs.filter((job) => job.status === "queued").length,
      processing: jobs.filter((job) => job.status === "processing").length,
      completed: jobs.filter((job) => job.status === "completed").length,
      ready: jobs.filter((job) => job.status === "completed").length,
    });
  }

  useEffect(() => {
    let alive = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!alive) return;
      const user = data.session?.user;
      setEmail(user?.email ?? "");
      setSignedIn(Boolean(user));
      if (user) loadWorkspace(user.id);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!alive) return;
      setEmail(session?.user.email ?? "");
      setSignedIn(Boolean(session));
      if (session?.user) loadWorkspace(session.user.id);
      else setStats({ queued: 0, processing: 0, completed: 0, ready: 0 });
    });
    return () => { alive = false; listener.subscription.unsubscribe(); };
  }, []);

  useEffect(() => {
    if (!thumbnail) { setThumbnailPreview(""); return; }
    const url = URL.createObjectURL(thumbnail);
    setThumbnailPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [thumbnail]);

  function chooseThumbnail(file?: File) {
    if (!file) return;
    setMessage(null);
    if (!["image/jpeg", "image/png"].includes(file.type)) {
      setMessage({ type: "error", text: "Thumbnail harus berformat JPG atau PNG." });
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setMessage({ type: "error", text: "Ukuran thumbnail maksimal 2 MB." });
      return;
    }
    setThumbnail(file);
  }

  async function logout() {
    await supabase.auth.signOut();
    window.location.assign("/login");
  }

  async function uploadAsset(kind: "audio" | "video", file?: File) {
    if (!file) return;
    setMessage(null);
    if (kind === "audio" && !file.type.startsWith("audio/")) {
      setMessage({ type: "error", text: "Pilih file audio yang valid." }); return;
    }
    if (kind === "video" && !file.type.startsWith("video/")) {
      setMessage({ type: "error", text: "Pilih file video yang valid." }); return;
    }
    if (file.size > 50 * 1024 * 1024 * 1024) {
      setMessage({ type: "error", text: "Ukuran file melebihi batas penyimpanan 50 GB." }); return;
    }
    setUploading(kind);
    setUploadProgress(0);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Sesi pengguna tidak ditemukan. Muat ulang Studio.");
      const safeName = file.name.normalize("NFKD").replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || (kind === "audio" ? "audio" : "video");
      const { data: uploadSession, error: sessionError } = await supabase.functions.invoke("drive-storage", {
        body: { action: "create_upload", name: safeName, mime_type: file.type || "application/octet-stream", size: file.size },
      });
      if (sessionError) throw sessionError;
      if (!uploadSession?.upload_url) throw new Error(uploadSession?.error || "Google Drive gagal menyiapkan upload.");
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error("Sesi login berakhir. Muat ulang Studio.");
      const chunkSize = 4 * 1024 * 1024;
      let driveFileId = "";
      for (let start = 0; start < file.size; start += chunkSize) {
        const end = Math.min(start + chunkSize, file.size);
        const chunk = file.slice(start, end);
        const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/drive-storage`, {
          method: "POST",
          headers: {
            Authorization: "Bearer " + session.access_token,
            apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "",
            "x-drive-action": "upload_chunk",
            "x-upload-url": uploadSession.upload_url,
            "Content-Range": `bytes ${start}-${end - 1}/${file.size}`,
            "Content-Type": "application/octet-stream",
          },
          body: chunk,
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Upload Google Drive gagal.");
        if (result.upload_status === 200) driveFileId = result.file?.id || "";
        else if (result.upload_status !== 308) throw new Error("Google Drive belum menerima potongan file.");
        setUploadProgress(Math.min(99.9, Number(((end / file.size) * 100).toFixed(1))));
      }
      if (!driveFileId) throw new Error("Google Drive belum mengonfirmasi file selesai diunggah.");
      const { data, error: dbError } = await supabase.from("media_assets").insert({
        user_id: user.id, asset_type: kind, name: file.name, storage_path: driveFileId,
        mime_type: file.type || null, size_bytes: file.size,
        metadata: { provider: "google_drive", drive_file_id: driveFileId },
      }).select("id,name,size_bytes").single();
      if (dbError) throw dbError;
      if (kind === "audio") setMusic(data);
      else setBackground(data);
      setMessage({ type: "success", text: (kind === "audio" ? "Musik" : "Video latar") + " berhasil diunggah." });
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Upload gagal. Periksa koneksi dan izin penyimpanan." });
    } finally {
      setUploading(null);
      setUploadProgress(0);
    }
  }

  async function createProduction() {
    setMessage(null);
    if (!signedIn) { setMessage({ type: "error", text: "Sesi Studio tidak ditemukan." }); return; }
    if (!title.trim()) { setMessage({ type: "error", text: "Isi judul produksi terlebih dahulu." }); return; }
    if (!music || !background) { setMessage({ type: "error", text: "Pilih satu file musik dan satu video latar terlebih dahulu." }); return; }
    setCreating(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Sesi pengguna tidak ditemukan.");
      const jobId = crypto.randomUUID();
      let thumbnailPath: string | null = null;
      if (thumbnail) {
        const extension = thumbnail.type === "image/jpeg" ? "jpg" : "png";
        thumbnailPath = `${user.id}/${jobId}/thumbnail.${extension}`;
        const { error: thumbnailUploadError } = await supabase.storage.from("kbmusik-thumbnails").upload(thumbnailPath, thumbnail, {
          upsert: true, contentType: thumbnail.type, cacheControl: "3600",
        });
        if (thumbnailUploadError) throw new Error("Upload thumbnail gagal: " + thumbnailUploadError.message);
      }
      const { data: createdJob, error } = await supabase.from("production_jobs").insert({
        id: jobId, user_id: user.id, title: title.trim(), duration_hours: duration,
        music_asset_id: music.id, background_asset_id: background.id,
        thumbnail_path: thumbnailPath, status: "queued", progress: 0,
      }).select("id").single();
      if (error) {
        if (thumbnailPath) await supabase.storage.from("kbmusik-thumbnails").remove([thumbnailPath]);
        throw error;
      }
      if (thumbnail && thumbnailPath) {
        const { error: thumbnailAssetError } = await supabase.from("media_assets").insert({
          user_id: user.id, asset_type: "thumbnail", name: title.trim() + " thumbnail",
          storage_path: thumbnailPath, mime_type: thumbnail.type, size_bytes: thumbnail.size,
          metadata: { production_job_id: createdJob.id, source: "studio-upload" },
        });
        if (thumbnailAssetError) {
          await supabase.storage.from("kbmusik-thumbnails").remove([thumbnailPath]);
          await supabase.from("production_jobs").update({ thumbnail_path: null }).eq("id", createdJob.id).eq("user_id", user.id);
          throw new Error("Thumbnail gagal dicatat: " + thumbnailAssetError.message);
        }
      }
      await loadWorkspace(user.id);
      const { data: dispatchResult, error: dispatchError } = await supabase.functions.invoke("dispatch-render", {
        body: { job_id: createdJob.id },
      });
      if (dispatchError || !dispatchResult?.success) {
        const reason = dispatchResult?.error || dispatchError?.message || "Pemicu worker gagal.";
        setMessage({ type: "error", text: "Produksi sudah tersimpan dalam antrean, tetapi Worker belum berhasil dijalankan: " + reason });
      } else {
        setMessage({ type: "success", text: "Produksi masuk antrean. Render Worker langsung berhasil dipicu." });
      }
      setTitle("");
      setMusic(null);
      setBackground(null);
      setThumbnail(null);
      if (thumbnailRef.current) thumbnailRef.current.value = "";
      if (audioRef.current) audioRef.current.value = "";
      if (videoRef.current) videoRef.current.value = "";
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Produksi gagal dibuat." });
    } finally {
      setCreating(false);
    }
  }

  const formatSize = (bytes: number) => bytes >= 1024 * 1024 * 1024 ? (bytes / (1024 * 1024 * 1024)).toFixed(2) + " GB" : bytes >= 1024 * 1024 ? (bytes / (1024 * 1024)).toFixed(1) + " MB" : (bytes / 1024).toFixed(0) + " KB";

  return (
    <main className="shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark"><AudioWaveform size={21}/></span><span>KBMusik<small>INSTRUMEN</small></span></div>
        <div className="workspace-label">WORKSPACE</div>
        <nav>{nav.filter(({label}) => label !== "Login" || !signedIn).map(({label, icon: Icon, active}) => <a className={active ? "nav-item active" : "nav-item"} href={label === "Antrean Render" ? "/antrean-render" : label === "Tes Video" ? "/tes-video" : label === "Video Jadi" ? "/video-jadi" : label === "Publikasi YouTube" ? "/youtube" : label === "YouTube Shorts" ? "/youtube-shorts" : label === "Live" ? "https://live.kbmusik.web.id/" : label === "Pengaturan" ? "/pengaturan" : label === "Login" ? "/login" : "#"} key={label}><Icon size={18}/>{label}</a>)}</nav>
        <div className="sidebar-bottom"><div className="status-dot"/> Sistem siap digunakan <span className="version">v0.2</span></div>
      </aside>
      <section className="main-area">
        <header className="topbar"><div><span className="eyebrow">AMBIENT PRODUCTION</span><h1>Studio</h1></div><div className="top-actions">{signedIn ? <><span className="cloud-state">{email}</span><button className="home-login-link" onClick={logout}><LogOut size={15}/> Keluar</button></> : <a href="/login" className="home-login-link"><LogIn size={15}/> Masuk</a>}<div className="avatar">{signedIn ? (email.charAt(0).toUpperCase() || "K") : "K"}</div></div></header>
        <div className="content">
          <section className="welcome"><div><span className="eyebrow">YOUR CREATIVE WORKSPACE</span><h2>Mulai produksi baru</h2><p>Atur durasi, unggah satu musik dan satu video latar, lalu masukkan ke antrean produksi.</p></div><div className="welcome-icon"><AudioWaveform size={34}/></div></section>
          <div className="section-heading"><div><h3>Produksi video</h3><p>Lengkapi materi produksi sebelum membuat antrean.</p></div><span className="step-tag">LANGKAH 01 / 03</span></div>
          <section className="panel">
            <div className="panel-title"><div className="panel-icon"><Clapperboard size={19}/></div><div><h4>Pengaturan produksi</h4><p>Durasi video akhir</p></div></div>
            <div className="duration-grid">{durations.map((d) => <button type="button" className={duration === d ? "duration selected" : "duration"} key={d} onClick={() => setDuration(d)}>{d} Jam{d === 4 && <span>POPULER</span>}</button>)}</div>
            <div className="field-grid"><label>Judul produksi<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Contoh: Rainy Evening by the Fireplace" maxLength={180}/></label><label>Durasi terpilih<input value={duration + " jam"} readOnly aria-label="Durasi terpilih"/></label></div>
            <div className="asset-grid">
              <div className="asset-card"><div className="asset-icon"><FileAudio size={20}/></div><div className="asset-copy"><b>Musik ambient</b><p>{uploading === "audio" ? "Mengunggah " + uploadProgress + "%" : music ? music.name + " · " + formatSize(music.size_bytes) : "Pilih satu file audio utama"}</p>{uploading === "audio" && <div className="upload-progress"><div style={{width: uploadProgress + "%"}} /></div>}</div><input ref={audioRef} type="file" accept="audio/*" hidden onChange={(e) => uploadAsset("audio", e.target.files?.[0])}/><button type="button" className="secondary" disabled={uploading !== null} onClick={() => audioRef.current?.click()}>{uploading === "audio" ? <><LoaderCircle size={13} className="spin"/> Mengunggah</> : music ? "Ganti audio" : "Pilih audio"}</button></div>
              <div className="asset-card"><div className="asset-icon"><Film size={20}/></div><div className="asset-copy"><b>Video latar</b><p>{uploading === "video" ? "Mengunggah " + uploadProgress + "%" : background ? background.name + " · " + formatSize(background.size_bytes) : "Pilih satu video background"}</p>{uploading === "video" && <div className="upload-progress"><div style={{width: uploadProgress + "%"}} /></div>}</div><input ref={videoRef} type="file" accept="video/*" hidden onChange={(e) => uploadAsset("video", e.target.files?.[0])}/><button type="button" className="secondary" disabled={uploading !== null} onClick={() => videoRef.current?.click()}>{uploading === "video" ? <><LoaderCircle size={13} className="spin"/> Mengunggah</> : background ? "Ganti video" : "Pilih video"}</button></div>
              <div className="asset-card thumbnail-asset-card"><div className="asset-icon"><ImagePlus size={20}/></div><div className="asset-copy"><b>Thumbnail YouTube</b><p>{thumbnail ? thumbnail.name + " · " + formatSize(thumbnail.size) : "Upload JPG / PNG, maksimal 2 MB"}</p>{thumbnailPreview && <img className="studio-thumbnail-preview" src={thumbnailPreview} alt="Pratinjau thumbnail yang dipilih"/>}</div><input ref={thumbnailRef} type="file" accept="image/jpeg,image/png" hidden onChange={(e) => chooseThumbnail(e.target.files?.[0])}/><button type="button" className="secondary" disabled={creating || uploading !== null} onClick={() => thumbnailRef.current?.click()}>{thumbnail ? "Ganti" : "Pilih thumbnail"}</button>{thumbnail && <button type="button" className="thumbnail-clear" aria-label="Hapus thumbnail pilihan" onClick={() => { setThumbnail(null); if (thumbnailRef.current) thumbnailRef.current.value = ""; }}><X size={14}/></button>}</div>
            </div>
            {message && <div className={"studio-feedback " + message.type}>{message.type === "success" ? <CheckCircle2 size={16}/> : <AlertCircle size={16}/>}<span>{message.text}</span></div>}
            <div className="panel-footer"><span>Audio/video mengikuti format yang didukung browser. Thumbnail JPG/PNG maksimal 2 MB.</span><button type="button" className="primary" disabled={creating || uploading !== null || !signedIn || !title.trim() || !music || !background} onClick={createProduction}>{creating ? <><LoaderCircle size={15} className="spin"/> Menyimpan</> : <><Clapperboard size={16}/> Buat produksi</>}</button></div>
          </section>
          <div className="section-heading lower"><div><h3>Ringkasan workspace</h3><p>Jumlah antrean berdasarkan data produksi akun ini.</p></div></div>
          <div className="stats-grid"><div className="stat-card"><span className="stat-icon"><Clock3 size={18}/></span><span>Dalam antrean</span><strong>{stats.queued}</strong></div><div className="stat-card"><span className="stat-icon"><Gauge size={18}/></span><span>Sedang dirender</span><strong>{stats.processing}</strong></div><div className="stat-card"><span className="stat-icon"><FolderOpen size={18}/></span><span>Video selesai</span><strong>{stats.completed}</strong></div><div className="stat-card"><span className="stat-icon"><CloudUpload size={18}/></span><span>Siap dipublikasikan</span><strong>{stats.ready}</strong></div></div>
          <footer>KBMusik <span>•</span> Independent Ambient Production Workspace</footer>
        </div>
      </section>
    </main>
  );
}
