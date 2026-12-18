"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ArrowLeft, CheckCircle2, CloudUpload, ImagePlus, Loader2, RadioTower, RefreshCw, Trash2, Youtube, Send } from "lucide-react";
import { buildScheduleOptions, buildYouTubeDescription, buildYouTubeTags, recommendPlaylistId } from "@/lib/youtube-sop";

type VideoJob = {
  id: string;
  title: string;
  output_path: string | null;
  thumbnail_path: string | null;
  created_at: string;
  status: string;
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
  const publishPrivacy = "private" as const;
  const [allPublications, setAllPublications] = useState<Array<{ scheduled_at: string | null; status: string }>>([]);
  const [publishAt, setPublishAt] = useState("");
  const [youtubePlaylists, setYoutubePlaylists] = useState<Array<{id:string;title:string;privacyStatus:string}>>([]);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState("");
  const [loadingPlaylists, setLoadingPlaylists] = useState(false);
  const [savingPublication, setSavingPublication] = useState(false);
  const [publicationRows, setPublicationRows] = useState<Array<{id:string;title:string;status:string;scheduled_at:string|null;published_at:string|null;uploaded_at:string|null;upload_progress:number;youtube_video_id:string|null;last_error:string|null}>>([]);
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
      .select("id,title,output_path,thumbnail_path,created_at,status,live_selected_at")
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
    setPublishTitle(selectedJob.title);
    setPublishDescription(buildYouTubeDescription(selectedJob.title));
    setPublishTags(buildYouTubeTags(selectedJob.title));
    setSelectedPlaylistId(recommendPlaylistId(selectedJob.title, youtubePlaylists));
  }, [selectedJob?.id, selectedJob?.title, youtubePlaylists]);

  useEffect(() => {
    if (!userId) { setAllPublications([]); return; }
    let active = true;
    void supabase.from("youtube_publications").select("scheduled_at,status").eq("user_id", userId)
      .then(({ data, error: scheduleError }) => {
        if (!active) return;
        if (scheduleError) setError("Jadwal YouTube gagal diperiksa: " + scheduleError.message);
        else setAllPublications(data ?? []);
      });
    return () => { active = false; };
  }, [supabase, userId]);

  const scheduleOptions = useMemo(() => selectedJob
    ? buildScheduleOptions(selectedJob.created_at, allPublications)
    : [], [selectedJob?.created_at, allPublications]);

  useEffect(() => {
    if (!scheduleOptions.some((option) => option.value === publishAt)) {
      setPublishAt(scheduleOptions[0]?.value ?? "");
    }
  }, [scheduleOptions, publishAt]);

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
      .select("id,title,status,scheduled_at,published_at,uploaded_at,upload_progress,youtube_video_id,last_error")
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

  async function deletePublishedOutput() {
    if (!selectedJob?.output_path || !youtubeVideoId || deletingOutput) return;
    const confirmed = window.confirm("Hapus file MP4 hasil render dari Google Drive? Video yang sudah tayang di YouTube tidak akan terhapus.");
    if (!confirmed) return;
    setDeletingOutput(true);
    setError("");
    setNotice("");
    const { data, error: deleteError } = await supabase.functions.invoke("drive-storage", {
      body: { action: "delete_published_output", job_id: selectedJob.id },
    });
    if (deleteError || data?.error) {
      setError(data?.error || deleteError?.message || "File hasil render gagal dihapus.");
    } else {
      setNotice("File MP4 hasil render dipindahkan ke Sampah Google Drive. Video YouTube tetap aman.");
      setOutputLink("");
      await loadJobs();
    }
    setDeletingOutput(false);
  }

  async function scheduleYouTubePublication() {
    if (!userId || !selectedJob?.output_path || !publishTitle.trim() || !publishAt) return;
    setSavingPublication(true);
    setError("");
    setNotice("");
    const { data: connection, error: connectionError } = await supabase.from("youtube_connections")
      .select("id").eq("user_id", userId).maybeSingle();
    if (connectionError || !connection) {
      setError("Hubungkan akun YouTube terlebih dahulu di Pengaturan.");
      setSavingPublication(false);
      return;
    }
    const scheduledDate = new Date(publishAt);
    if (Number.isNaN(scheduledDate.getTime()) || scheduledDate.getTime() <= Date.now()) {
      setError("Pilih waktu tayang yang masih akan datang.");
      setSavingPublication(false);
      return;
    }
    if (!selectedPlaylistId || !youtubePlaylists.some((playlist) => playlist.id === selectedPlaylistId)) {
      setError("Pilih salah satu playlist yang benar-benar tersedia di channel YouTube.");
      setSavingPublication(false);
      return;
    }
    const { data: uploadedHistory, error: uploadedHistoryError } = await supabase.functions.invoke("youtube-oauth", {
      body: { action: "list_uploaded_video_titles" },
    });
    if (uploadedHistoryError || uploadedHistory?.error || uploadedHistory?.truncated || !Array.isArray(uploadedHistory?.titles)) {
      setError(uploadedHistory?.error || "Riwayat unggahan YouTube belum berhasil diperiksa lengkap. Jadwal diblokir agar judul lama tidak terpakai ulang.");
      setSavingPublication(false);
      return;
    }
    const normalizedTitle = publishTitle.trim().replace(/\s+/g, " ").toLocaleLowerCase();
    const uploadedDuplicate = uploadedHistory.titles.some((title: string) =>
      String(title || "").trim().replace(/\s+/g, " ").toLocaleLowerCase() === normalizedTitle
    );
    if (uploadedDuplicate) {
      setError("Judul ini sudah pernah diunggah ke channel YouTube. Gunakan judul yang benar-benar baru.");
      setSavingPublication(false);
      return;
    }

    const { data: existingTitles, error: titleCheckError } = await supabase.from("youtube_publications")
      .select("id,title,status").eq("user_id", userId);
    if (titleCheckError) {
      setError("Riwayat judul YouTube gagal diperiksa: " + titleCheckError.message);
      setSavingPublication(false);
      return;
    }
    const duplicateTitle = (existingTitles ?? []).find((item) =>
      String(item.title || "").trim().replace(/\s+/g, " ").toLocaleLowerCase() === normalizedTitle
    );
    if (duplicateTitle) {
      setError("Judul ini sudah pernah dipakai atau masih terjadwal. Gunakan judul yang benar-benar baru.");
      setSavingPublication(false);
      return;
    }
    const tags: string[] = [];
    const seenTags = new Set<string>();
    for (const tag of publishTags.split(",").map((value) => value.trim()).filter(Boolean)) {
      const normalizedTag = tag.toLocaleLowerCase();
      if (!seenTags.has(normalizedTag) && tags.join(", ").length + tag.length + (tags.length ? 2 : 0) <= 500) {
        tags.push(tag);
        seenTags.add(normalizedTag);
      }
    }
    const { data: reservedRows, error: reservedError } = await supabase.from("youtube_publications")
      .select("scheduled_at,status").eq("user_id", userId);
    if (reservedError) {
      setError("Slot jadwal gagal diperiksa: " + reservedError.message);
      setSavingPublication(false);
      return;
    }
    const freshOptions = buildScheduleOptions(selectedJob.created_at, reservedRows ?? []);
    if (!freshOptions.some((option) => option.value === scheduledDate.toISOString())) {
      setError("Slot jadwal sudah terisi atau tidak sesuai aturan H+2. Pilih slot WIB 06.00 atau 09.00 yang masih tersedia.");
      setSavingPublication(false);
      return;
    }
    const { error: insertError } = await supabase.from("youtube_publications").insert({
      user_id: userId, production_job_id: selectedJob.id,
      title: publishTitle.trim().slice(0, 100), description: publishDescription.trim().slice(0, 5000),
      tags, playlist_id: selectedPlaylistId || null, privacy_status: publishPrivacy, scheduled_at: scheduledDate.toISOString(),
      status: "scheduled", idempotency_key: crypto.randomUUID(),
    });
    if (insertError) {
      if (insertError.code === "23505") {
        setError("Judul ini sudah digunakan pada jadwal atau video sebelumnya. Pilih judul yang benar-benar baru.");
      } else {
        setError("Jadwal publikasi gagal disimpan: " + insertError.message);
      }
    }
    else { setNotice("Jadwal publikasi tersimpan."); setAllPublications((current) => [...current, { scheduled_at: scheduledDate.toISOString(), status: "scheduled" }]); setPublishAt(""); await loadPublicationHistory(); }
    setSavingPublication(false);
  }


  async function uploadVideoNow(job: VideoJob) {
    if (!userId || !job.output_path || publishing) return;
    const confirmed = window.confirm("Unggah video ini ke YouTube sekarang sebagai Private? Jika video sudah memiliki jadwal, jadwal tayangnya tetap dipertahankan. Jika belum ada jadwal, video akan tetap Private sampai diterbitkan melalui YouTube Studio.");
    if (!confirmed) return;
    setPublishing(true); setPublishingJobId(job.id); setError(""); setNotice("");
    const title = job.title.trim();
    const { data: uploadedHistory, error: historyError } = await supabase.functions.invoke("youtube-oauth", { body: { action: "list_uploaded_video_titles" } });
    if (historyError || uploadedHistory?.error || uploadedHistory?.truncated || !Array.isArray(uploadedHistory?.titles)) {
      setError(uploadedHistory?.error || "Riwayat unggahan YouTube belum berhasil diperiksa lengkap. Upload dibatalkan untuk mencegah judul ganda.");
      setPublishing(false); setPublishingJobId(""); return;
    }
    const normalizedTitle = title.replace(/\\s+/g, " ").toLocaleLowerCase();
    if (uploadedHistory.titles.some((value: string) => String(value || "").trim().replace(/\\s+/g, " ").toLocaleLowerCase() === normalizedTitle)) {
      setError("Judul video ini sudah pernah diunggah ke YouTube. Upload diblokir agar tidak terjadi duplikat.");
      setPublishing(false); setPublishingJobId(""); return;
    }
    const { data, error: requestError } = await supabase.functions.invoke("youtube-upload-request", {
      body: { action: "request_immediate_upload", job_id: job.id, title,
        description: buildYouTubeDescription(job.title),
        tags: buildYouTubeTags(job.title).split(",").map((tag) => tag.trim()).filter(Boolean),
        playlist_id: recommendPlaylistId(job.title, youtubePlaylists) || null },
    });
    if (requestError || !data?.success) setError(data?.error || requestError?.message || "Permintaan upload tidak berhasil dibuat.");
    else {
      setNotice(data.reused_schedule ? "Upload dikirim ke Railway. Jadwal tayang video ini tetap dipertahankan." : "Upload dikirim ke Railway. Video akan tersimpan Private di YouTube sampai diterbitkan melalui YouTube Studio.");
      await loadPublicationHistory();
      const { data: states } = await supabase.from("youtube_publications").select("production_job_id,status,youtube_video_id").eq("user_id", userId).order("created_at", { ascending: false });
      setJobPublicationStates(states ?? []);
    }
    setPublishing(false); setPublishingJobId("");
  }

  async function uploadScheduledPublication(publicationId: string) {
    if (!userId || !publicationId || publishing) return;
    const confirmed = window.confirm("Unggah video ini ke YouTube sekarang sebagai Private, lalu biarkan YouTube menayangkannya pada jadwal yang sudah tersimpan?");
    if (!confirmed) return;
    setPublishing(true);
    setError("");
    setNotice("");
    const { data, error: updateError } = await supabase.from("youtube_publications")
      .update({ status: "upload_requested", last_error: null, updated_at: new Date().toISOString() })
      .eq("id", publicationId).eq("user_id", userId).eq("status", "scheduled")
      .select("id").maybeSingle();
    if (updateError || !data) {
      setError(updateError?.message || "Permintaan upload tidak dapat diproses. Periksa status jadwal.");
    } else {
      setNotice("Permintaan upload dikirim. Worker akan mengunggah video sekarang; jadwal tayang tetap seperti tersimpan.");
      await loadPublicationHistory();
    }
    setPublishing(false);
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
        <a href="/" className="back-link"><ArrowLeft size={16}/> Studio</a>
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
              const publication = jobPublicationStates.find((item) => item.production_job_id === job.id);
              const uploaded = Boolean(publication?.youtube_video_id) || ["uploaded_scheduled", "uploaded_private", "published"].includes(publication?.status || "");
              const inProgress = ["upload_requested", "uploading"].includes(publication?.status || "");
              return <div className="video-row-wrap" key={job.id}>
                <button className={job.id === selectedId ? "video-row active" : "video-row"} onClick={() => setSelectedId(job.id)}>
                  <span className="video-row-icon"><Youtube size={17}/></span><span className="video-row-copy"><b>{job.title}</b><small>{new Date(job.created_at).toLocaleString("id-ID")}</small></span><span className="done-dot"/>
                </button>
                <button className="video-row-upload" type="button" onClick={() => void uploadVideoNow(job)} disabled={uploaded || inProgress || publishing || !job.output_path}>
                  {publishingJobId === job.id ? <Loader2 className="spin" size={13}/> : uploaded ? <CheckCircle2 size={13}/> : inProgress ? <Loader2 className="spin" size={13}/> : <Send size={13}/>}
                  {uploaded ? "Sudah diunggah" : inProgress ? "Diproses" : publishingJobId === job.id ? "Mengirim..." : "Upload sekarang"}
                </button>
              </div>;
            })}</div>
          </section>

          <section className="thumbnail-card">
            <div className="card-heading"><div><h2>Thumbnail YouTube</h2><p>{selectedJob?.title}</p></div><span className="ratio-pill">16:9</span></div>
            {outputLink && <p className="drive-output-link"><a href={outputLink} target="_blank" rel="noreferrer">Buka video hasil render di Google Drive ↗</a></p>}
            {selectedJob?.output_path && <button className="youtube-send-button" type="button" onClick={() => void addToLiveLibrary()} disabled={addingToLive}>{addingToLive ? <Loader2 className="spin" size={16}/> : <RadioTower size={16}/>} {addingToLive ? "Menambahkan..." : "Jadikan Video Live"}</button>}
            {selectedJob?.output_path && youtubeVideoId && <button className="delete-button" onClick={() => void deletePublishedOutput()} disabled={deletingOutput}>{deletingOutput ? <Loader2 className="spin" size={15}/> : <Trash2 size={15}/>} {deletingOutput ? "Menghapus file..." : "Hapus MP4 dari Google Drive"}</button>}
            <div className="thumbnail-preview">
              {previewUrl ? <img src={previewUrl} alt="Pratinjau thumbnail video"/> : <div className="preview-placeholder"><ImagePlus size={30}/><b>Belum ada thumbnail</b><span>Tambahkan gambar 16:9 dengan teks atau identitas visual.</span></div>}
            </div>
            <div className="file-rules"><span>JPG / PNG</span><span>Maksimal 2 MB</span><span>Disimpan privat</span></div>
            <button className="refresh-button" type="button" onClick={() => void addTextToThumbnail()} disabled={!previewUrl || saving}>{saving ? <Loader2 className="spin" size={15}/> : <ImagePlus size={15}/>} Tambahkan teks judul pada thumbnail</button>
            <label className="upload-zone"><CloudUpload size={19}/><span><b>{file ? file.name : savedPath ? "Ganti thumbnail" : "Pilih thumbnail dari komputer"}</b><small>{file ? `${(file.size / 1024 / 1024).toFixed(2)} MB · siap disimpan` : "Klik untuk memilih gambar"}</small></span><input type="file" accept="image/jpeg,image/png" onChange={(event) => chooseFile(event.target.files?.[0])}/></label>
            <div className="thumbnail-actions"><button className="save-button" onClick={() => void saveThumbnail()} disabled={!file || saving}>{saving ? <Loader2 className="spin" size={16}/> : <CheckCircle2 size={16}/>} Simpan thumbnail</button><button className="delete-button" onClick={() => void removeThumbnail()} disabled={!savedPath || saving}><Trash2 size={15}/> Hapus</button></div>
            <div className="youtube-note"><Youtube size={17}/><span><b>Publikasi thumbnail</b><small>{youtubeVideoId ? "Video YouTube sudah terdeteksi. Kirim thumbnail yang tersimpan langsung ke channel." : "Thumbnail dapat dikirim setelah video ini memiliki ID video YouTube dan channel sudah terhubung."}</small></span></div>
            {youtubeVideoId && <button className="youtube-send-button" onClick={() => void sendThumbnailToYouTube()} disabled={!savedPath || !!file || publishing}>{publishing ? <Loader2 className="spin" size={16}/> : <Send size={16}/>} {publishing ? "Mengirim..." : "Kirim thumbnail ke YouTube"}</button>}
            <div className="youtube-note"><Youtube size={17}/><span><b>Jadwalkan publikasi video</b><small>Isi metadata dan waktu tayang untuk antrean publikasi.</small></span></div>
            <div className="publication-form">
              <label>Judul YouTube<input value={publishTitle} maxLength={100} readOnly aria-readonly="true"/></label>
              <label>Deskripsi<textarea value={publishDescription} rows={5} maxLength={5000} onChange={(event) => setPublishDescription(event.target.value)} placeholder="Deskripsi video YouTube"/></label>
              <label>Tag, pisahkan dengan koma<input value={publishTags} onChange={(event) => setPublishTags(event.target.value)} placeholder="ambient music, sleep, rain"/></label>
              <label>Playlist YouTube<select value={selectedPlaylistId} onChange={(event) => setSelectedPlaylistId(event.target.value)}><option value="">Jangan masukkan ke playlist</option>{youtubePlaylists.map((playlist) => <option key={playlist.id} value={playlist.id}>{playlist.title} · {playlist.privacyStatus}</option>)}</select></label>
              <button type="button" className="refresh-button" onClick={() => void loadYoutubePlaylists()} disabled={loadingPlaylists}>{loadingPlaylists ? <Loader2 className="spin" size={14}/> : <RefreshCw size={14}/>} Muat ulang playlist</button>
              <label>Privasi saat diunggah<input value="Private · otomatis tayang sesuai jadwal" readOnly aria-readonly="true"/></label>
              <label>Waktu tayang (Eastern Time / WIB)<select value={publishAt} onChange={(event) => setPublishAt(event.target.value)}><option value="">Pilih slot yang tersedia</option>{scheduleOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
              <small className="publication-help">Jadwal dimulai minimal 2 hari setelah video dibuat. Maksimal 2 video per tanggal WIB: 06.00 dan 09.00. Jam ET otomatis menyesuaikan daylight saving time.</small>
              <button className="youtube-send-button" onClick={() => void scheduleYouTubePublication()} disabled={!selectedJob?.output_path || !publishTitle.trim() || !publishAt || savingPublication}>{savingPublication ? <Loader2 className="spin" size={16}/> : <Send size={16}/>} Simpan jadwal publikasi</button>
            </div>
            <div className="youtube-note"><Youtube size={17}/><span><b>Riwayat publikasi</b><small>Status antrean dan tautan video YouTube untuk hasil render ini.</small></span></div>
            <div className="publication-history">
              {loadingPublications ? <p>Memuat riwayat publikasi...</p> : publicationRows.length === 0 ? <p>Belum ada jadwal publikasi untuk video ini.</p> : publicationRows.map((item) => (
                <div className="publication-history-row" key={item.id}>
                  <div><b>{item.title}</b><small>{item.scheduled_at ? "Jadwal: " + new Date(item.scheduled_at).toLocaleString("id-ID") : "Waktu jadwal tidak tersedia"}</small></div>
                  <span className={"publication-status " + item.status}>{item.status === "scheduled" ? "Belum ada proses" : item.status === "upload_requested" || item.status === "uploading" ? `Proses upload · ${Math.max(0, Math.min(99, Number(item.upload_progress || 0)))}%` : item.status === "uploaded_scheduled" || item.status === "published" ? "Selesai" : item.status === "failed" ? "Gagal" : item.status === "needs_review" ? "Perlu pemeriksaan manual" : item.status === "cancelled" ? "Dibatalkan" : item.status}</span>
                  
                  {item.youtube_video_id && <a href={"https://www.youtube.com/watch?v=" + item.youtube_video_id} target="_blank" rel="noreferrer">Buka video ↗</a>}
                  {item.uploaded_at && <small>Diunggah: {new Date(item.uploaded_at).toLocaleString("id-ID")}</small>}{item.published_at && <small>Tayang: {new Date(item.published_at).toLocaleString("id-ID")}</small>}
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
