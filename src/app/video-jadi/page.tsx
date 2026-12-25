"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { CheckCircle2, CloudUpload, ImagePlus, Loader2, RadioTower, RefreshCw, Trash2, Youtube, Send } from "lucide-react";
import { buildYouTubeDescription, buildYouTubeTags, normalizeDurationInTitle, sanitizeYouTubeTags, recommendPlaylistId } from "@/lib/youtube-sop";

type VideoJob = {
  id: string;
  title: string;
  output_path: string | null;
  thumbnail_path: string | null;
  created_at: string;
  finished_at?: string | null;
  status: string;
  duration_hours?: number | null;
};

const BUCKET = "kbmusik-thumbnails";
const MAX_BYTES = 2 * 1024 * 1024;
const ACCEPTED_TYPES = ["image/jpeg", "image/png"];

export default function VideoJadiPage() {
  const supabase = useMemo(() => createClient(), []);
  const [jobs, setJobs] = useState<VideoJob[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [userId, setUserId] = useState("");
  const [previewUrl, setPreviewUrl] = useState("");
  const [savedPath, setSavedPath] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [youtubeVideoId, setYoutubeVideoId] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [publishingJobId, setPublishingJobId] = useState("");
  const [jobPublicationStates, setJobPublicationStates] = useState<Array<{production_job_id:string;status:string;youtube_video_id:string|null}>>([]);
  const [outputLink, setOutputLink] = useState("");
  const [publishTitle, setPublishTitle] = useState("");
  const [publishDescription, setPublishDescription] = useState("");
  const [publishTags, setPublishTags] = useState("");
  const [publishPrivacy, setPublishPrivacy] = useState("public");
  const [privacyEdits, setPrivacyEdits] = useState<Record<string, string>>({});
  const [savingPrivacyId, setSavingPrivacyId] = useState("");
  const [youtubePlaylists, setYoutubePlaylists] = useState<Array<{id:string;title:string;privacyStatus:string}>>([]);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState("");
  const [publishDate, setPublishDate] = useState(() => { const d = new Date(); d.setDate(d.getDate() + 1); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; });
  const [loadingPlaylists, setLoadingPlaylists] = useState(false);
  const [publicationRows, setPublicationRows] = useState<Array<{id:string;title:string;status:string;uploaded_at:string|null;upload_progress:number;youtube_video_id:string|null;last_error:string|null;scheduled_at:string|null;privacy_status:string}>>([]);
  const [loadingPublications, setLoadingPublications] = useState(false);
  const [deletingOutput, setDeletingOutput] = useState(false);
  const [addingToLive, setAddingToLive] = useState(false);

  const selectedJob = jobs.find((job) => job.id === selectedId);

  const loadJobs = useCallback(async () => {
    setLoading(true);
    setError("");
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) {
      setUserId("");
      setJobs([]);
      setLoading(false);
      setError("Silakan masuk terlebih dahulu untuk melihat Video Jadi. Masuk melalui /login.");
      return;
    }
    setUserId(authData.user.id);
    const { data, error: jobsError } = await supabase
      .from("production_jobs")
      .select("id,title,output_path,thumbnail_path,created_at,finished_at,status,duration_hours,live_selected_at")
      .eq("user_id", authData.user.id)
      .eq("status", "completed")
      .is("live_selected_at", null)
      .not("output_path", "is", null)
      .order("created_at", { ascending: false });
    if (jobsError) {
      setError(jobsError.message);
      setJobs([]);
    } else {
      const rows = (data ?? []) as VideoJob[];
      setJobs(rows);
      setSelectedId((current) => rows.some((row) => row.id === current) ? current : rows[0]?.id ?? "");
    }
    setLoading(false);
  }, [supabase]);

  useEffect(() => { void loadJobs(); }, [loadJobs]);

  useEffect(() => {
    if (!selectedJob) return;
    setPublishTitle(normalizeDurationInTitle(selectedJob.title, Number(selectedJob.duration_hours || 0)));
    setPublishDescription(buildYouTubeDescription(selectedJob.title));
    setPublishTags(sanitizeYouTubeTags(buildYouTubeTags(selectedJob.title)).join(", "));
    setSelectedPlaylistId(recommendPlaylistId(selectedJob.title, youtubePlaylists));
  }, [selectedJob?.id, selectedJob?.title, youtubePlaylists]);


  const loadYoutubePlaylists = useCallback(async () => {
    setLoadingPlaylists(true);
    const { data: authData } = await supabase.auth.getUser();
    if (!authData.user) { setYoutubePlaylists([]); setLoadingPlaylists(false); return; }
    const { data: connection } = await supabase.from("youtube_connections").select("id")
      .eq("user_id", authData.user.id).maybeSingle();
    if (!connection) { setYoutubePlaylists([]); setLoadingPlaylists(false); return; }
    const { data, error: playlistError } = await supabase.functions.invoke("youtube-oauth", { body: { action: "list_playlists" } });
    if (playlistError || data?.error) setError(data?.error || "Daftar playlist YouTube gagal dimuat.");
    else setYoutubePlaylists(data?.playlists ?? []);
    setLoadingPlaylists(false);
  }, [supabase]);

  useEffect(() => { if (userId) void loadYoutubePlaylists(); }, [userId, loadYoutubePlaylists]);

  useEffect(() => {
    if (!userId) { setJobPublicationStates([]); return; }
    let active = true;
    void supabase.from("youtube_publications").select("production_job_id,status,youtube_video_id")
      .eq("user_id", userId).order("created_at", { ascending: false })
      .then(({ data, error: stateError }) => {
        if (!active) return;
        if (stateError) setError("Status upload video gagal dimuat: " + stateError.message);
        else setJobPublicationStates(data ?? []);
      });
    return () => { active = false; };
  }, [supabase, userId, publicationRows]);

  const loadPublicationHistory = useCallback(async () => {
    if (!userId || !selectedJob) { setPublicationRows([]); return; }
    setLoadingPublications(true);
    const { data, error: historyError } = await supabase.from("youtube_publications")
      .select("id,title,status,uploaded_at,upload_progress,youtube_video_id,last_error,scheduled_at,privacy_status")
      .eq("user_id", userId).eq("production_job_id", selectedJob.id)
      .order("created_at", { ascending: false });
    if (historyError) setError("Riwayat publikasi gagal dimuat: " + historyError.message);
    else setPublicationRows(data ?? []);
    setLoadingPublications(false);
  }, [supabase, userId, selectedJob?.id]);

  useEffect(() => { void loadPublicationHistory(); }, [loadPublicationHistory]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadPublicationHistory();
    }, 15000);
    return () => window.clearInterval(timer);
  }, [loadPublicationHistory]);

  useEffect(() => {
    let active = true;
    setYoutubeVideoId("");
    async function loadPublication() {
      if (!selectedJob || !userId) return;
      const { data } = await supabase.from("youtube_publications").select("youtube_video_id")
        .eq("production_job_id", selectedJob.id).eq("user_id", userId)
        .not("youtube_video_id", "is", null).order("published_at", { ascending: false }).limit(1).maybeSingle();
      if (active) setYoutubeVideoId(data?.youtube_video_id ?? "");
    }
    void loadPublication();
    setOutputLink("");
    async function loadDriveOutput() {
      if (!selectedJob?.output_path) return;
      const { data } = await supabase.functions.invoke("drive-storage", { body: { action: "file_info", file_id: selectedJob.output_path } });
      if (active) setOutputLink(data?.webViewLink ?? "");
    }
    void loadDriveOutput();
    async function loadSavedPreview() {
      setFile(null);
      setNotice("");
      if (!selectedJob?.thumbnail_path) {
        setSavedPath("");
        setPreviewUrl("");
        return;
      }
      setSavedPath(selectedJob.thumbnail_path);
      const { data, error: signedError } = await supabase.storage.from(BUCKET).createSignedUrl(selectedJob.thumbnail_path, 3600);
      if (active) setPreviewUrl(signedError ? "" : data.signedUrl);
    }
    void loadSavedPreview();
    return () => { active = false; };
  }, [selectedJob?.id, selectedJob?.thumbnail_path, supabase, userId]);

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function chooseFile(nextFile?: File) {
    setError("");
    setNotice("");
    if (!nextFile) return;
    if (!ACCEPTED_TYPES.includes(nextFile.type)) {
      setError("Format thumbnail YouTube harus JPG atau PNG.");
      return;
    }
    if (nextFile.size > MAX_BYTES) {
      setError("Ukuran thumbnail YouTube maksimal 2 MB.");
      return;
    }
    setFile(nextFile);
  }

  async function saveThumbnail() {
    if (!userId || !selectedJob || !file) return;
    setSaving(true);
    setError("");
    setNotice("");
    const extension = file.type === "image/jpeg" ? "jpg" : "png";
    const path = `${userId}/${selectedJob.id}/thumbnail.${extension}`;
    const { error: uploadError } = await supabase.storage.from(BUCKET).upload(path, file, {
      upsert: true,
      contentType: file.type,
      cacheControl: "3600",
    });
    if (uploadError) {
      setError(uploadError.message);
      setSaving(false);
      return;
    }
    const { error: updateError } = await supabase
      .from("production_jobs")
      .update({ thumbnail_path: path })
      .eq("id", selectedJob.id)
      .eq("user_id", userId);
    if (updateError) {
      setError(updateError.message);
      setSaving(false);
      return;
    }
    const { error: cleanupError } = await supabase.from("media_assets")
      .delete().eq("user_id", userId).eq("storage_path", path);
    if (cleanupError) {
      setError(cleanupError.message);
      setSaving(false);
      return;
    }
    const { error: assetError } = await supabase.from("media_assets").insert({
      user_id: userId,
      asset_type: "thumbnail",
      name: selectedJob.title + " thumbnail",
      storage_path: path,
      mime_type: file.type,
      size_bytes: file.size,
      metadata: { production_job_id: selectedJob.id, source: "video-jadi" },
    });
    if (assetError) {
      setError("Thumbnail tersimpan, tetapi metadata belum tercatat: " + assetError.message);
      setSaving(false);
      return;
    }
    if (selectedJob.thumbnail_path && selectedJob.thumbnail_path !== path) {
      await supabase.storage.from(BUCKET).remove([selectedJob.thumbnail_path]);
      await supabase.from("media_assets").delete().eq("user_id", userId).eq("storage_path", selectedJob.thumbnail_path);
    }
    const { data: signed } = await supabase.storage.from(BUCKET).createSignedUrl(path, 3600);
    setPreviewUrl(signed?.signedUrl ?? "");
    setSavedPath(path);
    setFile(null);
    setJobs((current) => current.map((job) => job.id === selectedJob.id ? { ...job, thumbnail_path: path } : job));
    setNotice("Thumbnail berhasil disimpan. File tersimpan secara privat di Supabase.");
    setSaving(false);
  }

  async function addTextToThumbnail() {
    if (!selectedJob || !previewUrl || saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(previewUrl);
      if (!response.ok) throw new Error("Thumbnail gagal dibaca.");
      const sourceBlob = await response.blob();
      const bitmap = await createImageBitmap(sourceBlob);
      const canvas = document.createElement("canvas");
      canvas.width = 1280;
      canvas.height = 720;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Browser tidak mendukung pengolahan thumbnail.");

      const scale = Math.max(canvas.width / bitmap.width, canvas.height / bitmap.height);
      const drawWidth = bitmap.width * scale;
      const drawHeight = bitmap.height * scale;
      ctx.drawImage(bitmap, (canvas.width - drawWidth) / 2, (canvas.height - drawHeight) / 2, drawWidth, drawHeight);
      bitmap.close();

      const words = selectedJob.title.trim().split(/\s+/);
      const lines: string[] = [];
      let line = "";
      ctx.font = "800 58px Arial, sans-serif";
      for (const word of words) {
        const candidate = line ? line + " " + word : word;
        if (ctx.measureText(candidate).width > 1040 && line) {
          lines.push(line);
          line = word;
        } else line = candidate;
      }
      if (line) lines.push(line);
      const displayLines = lines.slice(0, 2);
      if (lines.length > 2) displayLines[1] = displayLines[1].replace(/[.!?]?$/, "…");
      const textWidth = Math.max(...displayLines.map((value) => ctx.measureText(value).width));
      const boxWidth = Math.min(1120, textWidth + 64);
      const boxHeight = displayLines.length * 68 + 40;
      const boxX = 56;
      const boxY = canvas.height - boxHeight - 54;

      const pixels = ctx.getImageData(boxX, boxY, Math.max(1, Math.floor(boxWidth)), Math.max(1, Math.floor(boxHeight))).data;
      let luminance = 0;
      let samples = 0;
      for (let i = 0; i < pixels.length; i += 4 * 24) {
        luminance += 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2];
        samples++;
      }
      const averageLuminance = samples ? luminance / samples : 0;
      const backgroundAlpha = averageLuminance > 145 ? 0.68 : averageLuminance > 85 ? 0.52 : 0.34;

      ctx.fillStyle = `rgba(0, 0, 0, ${backgroundAlpha})`;
      ctx.beginPath();
      ctx.roundRect(boxX, boxY, boxWidth, boxHeight, 18);
      ctx.fill();
      ctx.font = "800 58px Arial, sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#ffffff";
      ctx.shadowColor = "rgba(0,0,0,0.8)";
      ctx.shadowBlur = 8;
      displayLines.forEach((value, index) => ctx.fillText(value, boxX + 32, boxY + 40 + index * 68, 1050));
      ctx.shadowBlur = 0;

      const outputBlob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Thumbnail gagal dibuat.")), "image/jpeg", 0.9);
      });
      if (outputBlob.size > MAX_BYTES) throw new Error("Ukuran thumbnail hasil teks melebihi 2 MB.");
      chooseFile(new File([outputBlob], "thumbnail-text.jpg", { type: "image/jpeg" }));
      setNotice("Teks berhasil ditambahkan ke pratinjau. Tekan Simpan thumbnail untuk menyimpan perubahan.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Gagal menambahkan teks pada thumbnail.");
    } finally {
      setSaving(false);
    }
  }


  async function addToLiveLibrary() {
    if (!selectedJob?.output_path || addingToLive) return;
    setAddingToLive(true);
    setError("");
    setNotice("");
    const { data, error: invokeError } = await supabase.functions.invoke("drive-storage", {
      body: { action: "mark_live", job_id: selectedJob.id },
    });
    if (invokeError || data?.error) {
      setError(data?.error || invokeError?.message || "Video gagal ditambahkan ke Video Live.");
    } else {
      setJobs((current) => current.filter((job) => job.id !== selectedJob.id));
      setSelectedId((current) => current === selectedJob.id ? (jobs.find((job) => job.id !== selectedJob.id)?.id ?? "") : current);
      setNotice("Video berhasil dipindahkan ke pustaka Video Live dan dihapus dari daftar Video Jadi. File tetap tersimpan di Google Drive.");
    }
    setAddingToLive(false);
  }

  async function deleteVideoOutput() {
    if (!selectedJob?.output_path || deletingOutput) return;
    const confirmed = window.confirm("Hapus video hasil render ini dari menu Video Jadi dan pindahkan file MP4 ke Sampah Google Drive? Riwayat YouTube tidak dihapus.");
    if (!confirmed) return;
    setDeletingOutput(true);
    setError("");
    setNotice("");
    const { data, error: deleteError } = await supabase.functions.invoke("drive-storage", {
      body: { action: "delete_video_output", job_id: selectedJob.id },
    });
    if (deleteError || data?.error) {
      let detail = data?.error || "";
      const responseContext = (deleteError as any)?.context;
      if (!detail && responseContext && typeof responseContext.clone === "function") {
        try {
          const responseBody = await responseContext.clone().json();
          detail = responseBody?.error || responseBody?.message || responseBody?.msg || "";
        } catch {
          try {
            detail = await responseContext.clone().text();
          } catch {
            detail = "";
          }
        }
      }
      setError(detail || deleteError?.message || "File hasil render gagal dihapus.");
    } else {
      setNotice("Video dihapus dari Video Jadi. File MP4 dipindahkan ke Sampah Google Drive; riwayat dan video YouTube tidak dihapus.");
      setOutputLink("");
      await loadJobs();
    }
    setDeletingOutput(false);
  }

  async function uploadVideoNow(job: VideoJob) {
    if (!userId || !job.output_path || publishing) return;
    if (!job.thumbnail_path) {
      setError("Simpan thumbnail terlebih dahulu sebelum mengunggah video ke YouTube. Thumbnail akan dipasang otomatis setelah upload selesai.");
      return;
    }
    if (!publishDate) { setError("Pilih tanggal tayang YouTube terlebih dahulu."); return; }
    const scheduledAt = new Date(`${publishDate}T09:00:00+07:00`).toISOString();
    if (new Date(scheduledAt).getTime() <= Date.now() + 10 * 60 * 1000) { setError("Tanggal tayang harus lebih dari 10 menit dari sekarang. Pilih tanggal berikutnya."); return; }
    const privacyLabel = publishPrivacy === "public" ? "Public sesuai jadwal" : publishPrivacy === "private" ? "Private" : "Unlisted langsung setelah upload";
    const confirmed = window.confirm(`Jadwalkan video ini pada ${publishDate} pukul 09.00 WIB dengan privasi ${privacyLabel}?`);
    if (!confirmed) return;
    setPublishing(true); setPublishingJobId(job.id); setError(""); setNotice("");
    const title = normalizeDurationInTitle(publishTitle || job.title, Number(job.duration_hours || 0));
    const { data: uploadedHistory, error: historyError } = await supabase.functions.invoke("youtube-oauth", { body: { action: "list_uploaded_video_titles" } });
    if (historyError || uploadedHistory?.error || uploadedHistory?.truncated || !Array.isArray(uploadedHistory?.titles)) {
      setError(uploadedHistory?.error || "Riwayat unggahan YouTube belum berhasil diperiksa lengkap. Upload dibatalkan untuk mencegah judul ganda.");
      setPublishing(false); setPublishingJobId(""); return;
    }
    const normalizedTitle = title.replace(/\s+/g, " ").toLocaleLowerCase();
    if (uploadedHistory.titles.some((value: string) => String(value || "").trim().replace(/\s+/g, " ").toLocaleLowerCase() === normalizedTitle)) {
      setError("Judul video ini sudah pernah diunggah ke YouTube. Upload diblokir agar tidak terjadi duplikat.");
      setPublishing(false); setPublishingJobId(""); return;
    }
    const { data, error: requestError } = await supabase.functions.invoke("youtube-upload-request", {
      body: { action: "request_scheduled_upload", job_id: job.id, title, scheduled_at: scheduledAt,
        description: publishDescription,
        tags: sanitizeYouTubeTags(publishTags),
        playlist_id: recommendPlaylistId(job.title, youtubePlaylists) || null, privacy_status: publishPrivacy },
    });
    if (requestError || !data?.success) setError(data?.error || requestError?.message || "Permintaan upload tidak berhasil dibuat.");
    else {
      setNotice(`Video dikirim ke antrean untuk dijadwalkan tayang ${publishDate} pukul 09.00 WIB.`);
      await loadPublicationHistory();
      const { data: states } = await supabase.from("youtube_publications").select("production_job_id,status,youtube_video_id").eq("user_id", userId).order("created_at", { ascending: false });
      setJobPublicationStates(states ?? []);
    }
    setPublishing(false); setPublishingJobId("");
  }

  async function savePublicationPrivacy(publicationId: string) {
    const privacy = privacyEdits[publicationId];
    if (!privacy || !["public", "private", "unlisted"].includes(privacy) || savingPrivacyId) return;
    setSavingPrivacyId(publicationId);
    setError("");
    setNotice("");
    const { data, error: updateError } = await supabase.functions.invoke("youtube-oauth", {
      body: { action: "update_video_privacy", publication_id: publicationId, privacy_status: privacy },
    });
    if (updateError || data?.error || !data?.success) {
      setError(data?.error || updateError?.message || "Privasi video gagal diperbarui di YouTube.");
    } else {
      setPublicationRows((rows) => rows.map((row) => row.id === publicationId ? { ...row, privacy_status: privacy, status: privacy === "private" ? "uploaded_private" : privacy === "public" ? "published" : "published" } : row));
      setNotice("Privasi video berhasil diperbarui di YouTube.");
    }
    setSavingPrivacyId("");
  }

  async function sendThumbnailToYouTube() {
    if (!selectedJob || !savedPath || file || !youtubeVideoId) return;
    setPublishing(true);
    setError("");
    setNotice("");
    const { data, error: publishError } = await supabase.functions.invoke("youtube-thumbnail", { body: { production_job_id: selectedJob.id } });
    if (publishError || !data?.success) {
      setError(data?.error || publishError?.message || "Gagal mengirim thumbnail ke YouTube.");
    } else {
      setNotice("Thumbnail berhasil dipasang pada video YouTube.");
    }
    setPublishing(false);
  }

  async function removeThumbnail() {
    if (!userId || !selectedJob || !savedPath) return;
    setSaving(true);
    setError("");
    const { error: removeError } = await supabase.storage.from(BUCKET).remove([savedPath]);
    if (removeError) {
      setError(removeError.message);
      setSaving(false);
      return;
    }
    const { error: updateError } = await supabase.from("production_jobs")
      .update({ thumbnail_path: null }).eq("id", selectedJob.id).eq("user_id", userId);
    if (updateError) {
      setError(updateError.message);
      setSaving(false);
      return;
    }
    await supabase.from("media_assets").delete().eq("user_id", userId).eq("storage_path", savedPath);
    setSavedPath("");
    setPreviewUrl("");
    setFile(null);
    setJobs((current) => current.map((job) => job.id === selectedJob.id ? { ...job, thumbnail_path: null } : job));
    setNotice("Thumbnail dihapus.");
    setSaving(false);
  }

  return (
    <main className="video-page">
      <header className="video-header">
        <div className="video-header-title"><span className="eyebrow">LIBRARY / OUTPUT</span><h1>Video Jadi</h1><p>Kelola hasil render dan siapkan thumbnail YouTube untuk setiap video.</p></div>
        <button className="refresh-button" onClick={() => void loadJobs()} disabled={loading}><RefreshCw size={15}/> Muat ulang</button>
      </header>

      {error && <div className="feedback error">{error}</div>}
      {notice && <div className="feedback success"><CheckCircle2 size={16}/>{notice}</div>}

      {loading ? <div className="empty-state"><Loader2 className="spin" size={22}/> Memuat video...</div> :
        !userId ? <div className="empty-state"><Youtube size={26}/><h2>Perlu masuk</h2><p>{error || "Masuk ke workspace untuk membuka daftar video."}</p><a className="login-back" href="/login">Masuk ke workspace</a></div> :
        jobs.length === 0 ? <div className="empty-state"><ImagePlus size={28}/><h2>Belum ada video selesai</h2><p>Video yang berhasil dirender akan muncul di sini. Thumbnail dapat ditambahkan setelah video tersedia.</p></div> :
        <div className="video-layout">
          <section className="video-list-card">
            <div className="card-heading"><div><h2>Daftar video</h2><p>{jobs.length} video selesai</p></div><span className="count-pill">{jobs.length}</span></div>
            <div className="video-list">{jobs.map((job) => {
              const jobRows = jobPublicationStates.filter((item) => item.production_job_id === job.id);
              const publication = jobRows.find((item) => Boolean(item.youtube_video_id) || ["published"].includes(item.status))
                || jobRows.find((item) => ["upload_requested", "uploading"].includes(item.status))
                || jobRows[0];
              const uploaded = Boolean(publication?.youtube_video_id) || ["published"].includes(publication?.status || "");
              const inProgress = ["upload_requested", "uploading"].includes(publication?.status || "");
              return <div className="video-row-wrap" key={job.id}>
                <button className={job.id === selectedId ? "video-row active" : "video-row"} onClick={() => setSelectedId(job.id)}>
                  <span className="video-row-icon"><Youtube size={17}/></span><span className="video-row-copy"><b>{job.title}</b></span><span className="done-dot"/>
                </button>
                <button className="video-row-upload" type="button" onClick={() => void uploadVideoNow(job)} disabled={uploaded || inProgress || publishing || !job.output_path}>
                  {publishingJobId === job.id ? <Loader2 className="spin" size={13}/> : uploaded ? <CheckCircle2 size={13}/> : inProgress ? <Loader2 className="spin" size={13}/> : <Send size={13}/>}
                  {uploaded ? "Sudah diunggah" : inProgress ? "Diproses" : publishingJobId === job.id ? "Mengirim..." : "Jadwalkan"}
                </button>
              </div>;
            })}</div>
          </section>

          <section className="thumbnail-card">
            <div className="card-heading"><div><h2>Thumbnail YouTube</h2><p>{selectedJob?.title}</p></div><span className="ratio-pill">16:9</span></div>
            {outputLink && <p className="drive-output-link"><a href={outputLink} target="_blank" rel="noreferrer">Buka video hasil render di Google Drive ↗</a></p>}
            {selectedJob?.output_path && <button className="youtube-send-button" type="button" onClick={() => void addToLiveLibrary()} disabled={addingToLive}>{addingToLive ? <Loader2 className="spin" size={16}/> : <RadioTower size={16}/>} {addingToLive ? "Menambahkan..." : "Jadikan Video Live"}</button>}
            {selectedJob?.output_path && <button className="delete-button" onClick={() => void deleteVideoOutput()} disabled={deletingOutput}>{deletingOutput ? <Loader2 className="spin" size={15}/> : <Trash2 size={15}/>} {deletingOutput ? "Menghapus video..." : "Hapus video dari Video Jadi"}</button>}
            <div className="thumbnail-preview">
              {previewUrl ? <img src={previewUrl} alt="Pratinjau thumbnail video"/> : <div className="preview-placeholder"><ImagePlus size={30}/><b>Belum ada thumbnail</b><span>Tambahkan gambar 16:9 dengan teks atau identitas visual.</span></div>}
            </div>
            <div className="file-rules"><span>JPG / PNG</span><span>Maksimal 2 MB</span><span>Disimpan privat</span></div>
            <button className="refresh-button" type="button" onClick={() => void addTextToThumbnail()} disabled={!previewUrl || saving}>{saving ? <Loader2 className="spin" size={15}/> : <ImagePlus size={15}/>} Tambahkan teks judul pada thumbnail</button>
            <label className="upload-zone"><CloudUpload size={19}/><span><b>{file ? file.name : savedPath ? "Ganti thumbnail" : "Pilih thumbnail dari komputer"}</b><small>{file ? `${(file.size / 1024 / 1024).toFixed(2)} MB · siap disimpan` : "Klik untuk memilih gambar"}</small></span><input type="file" accept="image/jpeg,image/png" onChange={(event) => chooseFile(event.target.files?.[0])}/></label>
            <div className="thumbnail-actions"><button className="save-button" onClick={() => void saveThumbnail()} disabled={!file || saving}>{saving ? <Loader2 className="spin" size={16}/> : <CheckCircle2 size={16}/>} Simpan thumbnail</button><button className="delete-button" onClick={() => void removeThumbnail()} disabled={!savedPath || saving}><Trash2 size={15}/> Hapus</button></div>
            <div className="youtube-note"><Youtube size={17}/><span><b>Publikasi thumbnail</b><small>{youtubeVideoId ? "Video YouTube sudah terdeteksi. Kirim thumbnail yang tersimpan langsung ke channel." : "Thumbnail dapat dikirim setelah video ini memiliki ID video YouTube dan channel sudah terhubung."}</small></span></div>
            {youtubeVideoId && <button className="youtube-send-button" onClick={() => void sendThumbnailToYouTube()} disabled={!savedPath || !!file || publishing}>{publishing ? <Loader2 className="spin" size={16}/> : <Send size={16}/>} {publishing ? "Mengirim..." : "Kirim thumbnail ke YouTube"}</button>}
            <div className="youtube-note"><Youtube size={17}/><span><b>Unggah ke YouTube</b><small>Pilih privasi Public, Private, atau Unlisted sebelum menjadwalkan upload.</small></span></div>
            <div className="publication-form">
              <label>Judul YouTube<input value={publishTitle} maxLength={100} readOnly aria-readonly="true"/></label>
              {selectedJob?.duration_hours && <small className="publication-help">Durasi target: {selectedJob.duration_hours} jam. Keterangan durasi pada judul diselaraskan otomatis sebelum upload.</small>}
              <small className="publication-help">Pemeriksaan metadata: tag nomor seri dan nama file internal dibersihkan otomatis; tag duplikat dan tag melebihi 500 karakter dibuang.</small>
              <label>Deskripsi<textarea value={publishDescription} rows={5} maxLength={5000} onChange={(event) => setPublishDescription(event.target.value)} placeholder="Deskripsi video YouTube"/></label>
              <label>Tag, pisahkan dengan koma<input value={publishTags} onChange={(event) => setPublishTags(event.target.value)} placeholder="ambient music, sleep, rain"/></label>
              <label>Playlist YouTube<select value={selectedPlaylistId} onChange={(event) => setSelectedPlaylistId(event.target.value)}><option value="">Jangan masukkan ke playlist</option>{youtubePlaylists.map((playlist) => <option key={playlist.id} value={playlist.id}>{playlist.title} · {playlist.privacyStatus}</option>)}</select></label>
              <label>Tanggal tayang di YouTube<input type="date" value={publishDate} min={new Date(Date.now() + 86400000).toISOString().slice(0,10)} onChange={(event) => setPublishDate(event.target.value)} /></label>
              <small className="publication-help">Video dijadwalkan tayang pukul 09.00 WIB pada tanggal yang dipilih.</small>
              <button type="button" className="refresh-button" onClick={() => void loadYoutubePlaylists()} disabled={loadingPlaylists}>{loadingPlaylists ? <Loader2 className="spin" size={14}/> : <RefreshCw size={14}/>} Muat ulang playlist</button>
              <label>Privasi YouTube<select value={publishPrivacy} onChange={(event) => setPublishPrivacy(event.target.value)}><option value="public">Public · tayang sesuai jadwal</option><option value="private">Private · hanya saya</option><option value="unlisted">Unlisted · siapa pun dengan link</option></select></label>
              <small className="publication-help">{publishPrivacy === "public" ? "Video diunggah sebagai Private dan otomatis menjadi Public pada tanggal tayang." : publishPrivacy === "private" ? "Video tetap Private setelah upload dan tidak dipublikasikan otomatis." : "Video menjadi Unlisted segera setelah upload; tanggal tayang tidak menunda visibilitasnya."}</small>
              
            </div>
            <div className="youtube-note"><Youtube size={17}/><span><b>Riwayat publikasi</b><small>Status antrean dan tautan video YouTube untuk hasil render ini.</small></span></div>
            <div className="publication-history">
              {loadingPublications && publicationRows.length === 0 ? <p>Memuat riwayat publikasi...</p> : publicationRows.length === 0 ? <p>Belum ada riwayat upload untuk video ini.</p> : publicationRows.map((item) => (
                <div className="publication-history-row" key={item.id}>
                  <div><b>{item.title}</b></div>
                  <span className={"publication-status " + item.status}>{item.status === "upload_requested" ? "Menunggu upload" : item.status === "uploading" ? `Proses upload · ${Math.max(0, Math.min(99, Number(item.upload_progress || 0)))}%` : item.status === "published" ? (item.privacy_status === "unlisted" ? "Sudah diunggah · Unlisted" : "Sudah diunggah · Public") : item.status === "uploaded_scheduled" ? "Terjadwal · Public" : item.status === "uploaded_private" ? "Sudah diunggah · Private" : item.status === "failed" ? "Gagal" : item.status === "needs_review" ? "Perlu pemeriksaan manual" : item.status === "cancelled" ? "Dibatalkan" : item.status}</span>
                  
                  {item.youtube_video_id && <a href={"https://www.youtube.com/watch?v=" + item.youtube_video_id} target="_blank" rel="noreferrer">Buka video ↗</a>}
                  {item.scheduled_at && <small>Tanggal tayang: {new Date(item.scheduled_at).toLocaleString("id-ID", { dateStyle: "full", timeStyle: "short", timeZone: "Asia/Jakarta" })} WIB</small>}
                  <small>Privasi: {item.privacy_status === "public" ? "Public" : item.privacy_status === "unlisted" ? "Unlisted" : "Private"}</small>
                  {item.youtube_video_id && <div className="publication-privacy-edit"><select aria-label={"Ubah privasi " + item.title} value={privacyEdits[item.id] ?? item.privacy_status ?? "private"} onChange={(event) => setPrivacyEdits((current) => ({ ...current, [item.id]: event.target.value }))}><option value="public">Public</option><option value="private">Private</option><option value="unlisted">Unlisted</option></select><button type="button" className="refresh-button" onClick={() => void savePublicationPrivacy(item.id)} disabled={savingPrivacyId === item.id || (privacyEdits[item.id] ?? item.privacy_status) === item.privacy_status}>{savingPrivacyId === item.id ? <Loader2 className="spin" size={14}/> : <CheckCircle2 size={14}/>} Simpan privasi</button></div>}
                  {item.uploaded_at && <small>Diunggah: {new Date(item.uploaded_at).toLocaleString("id-ID")}</small>}
                  {item.last_error && <small className="publication-error">{item.last_error}</small>}
                </div>
              ))}
              <button className="refresh-button" onClick={() => void loadPublicationHistory()} disabled={loadingPublications}><RefreshCw size={14}/> Perbarui status</button>
            </div>
          </section>
        </div>
      }
    </main>
  );
}
