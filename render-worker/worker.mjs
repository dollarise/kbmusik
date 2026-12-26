import { createClient } from "@supabase/supabase-js";
import { spawn } from "node:child_process";
import { mkdtemp, rm, stat, readFile, writeFile } from "node:fs/promises";
import { createReadStream, createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import crypto from "node:crypto";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const workerId = process.env.WORKER_ID || `kbmusik-${crypto.randomUUID().slice(0,8)}`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function normalizeYouTubeTags(input) {
  const source = Array.isArray(input) ? input : String(input || "").split(",");
  const tags = [];
  const seen = new Set();
  for (const value of source) {
    const tag = String(value || "").trim().replace(/\s+/g, " ");
    const key = tag.toLocaleLowerCase();
    if (!tag || seen.has(key)) continue;
    const nextLength = tags.join(", ").length + tag.length + (tags.length ? 2 : 0);
    if (nextLength > 500) continue;
    tags.push(tag);
    seen.add(key);
  }
  return tags;
}

async function runFfmpeg(args, onProgress) {
  await new Promise((resolve, reject) => {
    const child = spawn("ffmpeg", args, { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    let stdout = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
      const matches = stdout.match(/out_time_ms=(\d+)/g);
      if (matches?.length) onProgress?.(matches[matches.length - 1]);
      stdout = stdout.slice(-4000);
    });
    child.stderr.on("data", (chunk) => { stderr = (stderr + chunk.toString()).slice(-12000); });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve() : reject(new Error(stderr || `FFmpeg exited with code ${code}`)));
  });
}

async function driveRequest(body) {
  const action = String(body?.action || "unknown");
  console.log(`Drive request started: ${action}.`);
  const response = await fetch(`${url}/functions/v1/drive-storage`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30 * 60 * 1000),
  });
  console.log(`Drive request response: ${action}, HTTP ${response.status}.`);
  if (!response.ok) throw new Error((await response.text()).slice(0, 1500));
  return response;
}

async function downloadAsset(userId, fileId, destination) {
  const response = await driveRequest({ action: "download", user_id: userId, file_id: fileId });
  if (!response.body) throw new Error("Google Drive returned an empty file stream.");
  await pipeline(Readable.fromWeb(response.body), createWriteStream(destination));
}

async function updateJob(id, values) {
  const { error } = await supabase.from("production_jobs").update({ ...values, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw error;
}

function buildThumbnailCaption(title) {
  const value = String(title || "").toLowerCase();
  const rules = [
    [/fireplace|fire place|fire|firewood|hearth|cozy cabin/, "COZY FIREPLACE GLOW"],
    [/rain|storm|thunder|window|rainfall|drizzle/, "PEACEFUL RAIN SOUNDS"],
    [/forest|pine|woods|woodland|nature|lake/, "QUIET FOREST ESCAPE"],
    [/ocean|sea|shore|beach|coast|wave/, "CALM OCEAN WAVES"],
    [/night|moon|moonlight|midnight|stars|starlight/, "PEACEFUL NIGHT AMBIENCE"],
    [/sleep|deep rest|dream/, "DEEP SLEEP & RELAXATION"],
    [/piano|keys|keyboard/, "SOFT PIANO AMBIENCE"],
    [/morning|sunrise|dawn|sunlight/, "GENTLE MORNING PEACE"],
    [/snow|winter|frost|icy/, "WINTER PEACE & QUIET"],
    [/cafe|coffee|café/, "COZY CAFE AMBIENCE"],
    [/meditation|mindful|zen/, "MEDITATION & INNER PEACE"],
  ];
  for (const [pattern, caption] of rules) if (pattern.test(value)) return caption;
  return "PEACEFUL AMBIENCE";
}

async function createVideoThumbnail(job, videoPath, dir, durationSeconds) {
  const { data: currentJob, error: lookupError } = await supabase.from("production_jobs")
    .select("thumbnail_path").eq("id", job.id).eq("user_id", job.user_id).maybeSingle();
  if (lookupError) throw lookupError;
  if (currentJob?.thumbnail_path) {
    console.log(`Keeping existing thumbnail for ${job.id}: ${currentJob.thumbnail_path}`);
    return;
  }

  const thumbnailBasePath = path.join(dir, "thumbnail-base.jpg");
  const thumbnailPath = path.join(dir, "thumbnail.jpg");
  const captionPath = path.join(dir, "thumbnail-caption.txt");
  const seekSeconds = Math.min(2, Math.max(0, durationSeconds - 0.1));
  await runFfmpeg([
    "-hide_banner", "-y", "-ss", String(seekSeconds), "-i", videoPath,
    "-frames:v", "1", "-vf", "scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720",
    "-q:v", "4", "-f", "image2", thumbnailBasePath,
  ]);

  const caption = buildThumbnailCaption(job.title);
  await writeFile(captionPath, caption, "utf8");
  // Measure the extracted frame so the caption treatment responds to the actual image.
  const statsPath = path.join(dir, "thumbnail-stats.txt");
  await runFfmpeg([
    "-hide_banner", "-y", "-i", thumbnailBasePath,
    "-vf", "signalstats,metadata=print:file=" + statsPath,
    "-frames:v", "1", "-f", "null", "-",
  ]);
  const statsText = await readFile(statsPath, "utf8").catch(() => "");
  const averageMatch = /lavfi\.signalstats\.YAVG=([0-9.]+)/.exec(statsText);
  const averageLuma = averageMatch ? Number(averageMatch[1]) : 80;
  const isBrightFrame = averageLuma >= 105;

  const fontPath = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf";
  // Keep bold white type. Dark frames get a clean shadow/outline; bright frames get
  // a restrained translucent backing so the text remains readable without a fixed box.
  const readability = isBrightFrame
    ? "borderw=3:bordercolor=black@0.9:box=1:boxcolor=black@0.30:boxborderw=14"
    : "borderw=3:bordercolor=black@0.85:shadowx=2:shadowy=2:shadowcolor=black@0.75";
  const overlayFilter = `drawtext=fontfile=${fontPath}:textfile=${captionPath}:fontcolor=white:fontsize=42:${readability}:x=64:y=h-th-64`;
  await runFfmpeg([
    "-hide_banner", "-y", "-i", thumbnailBasePath,
    "-vf", overlayFilter, "-frames:v", "1", "-q:v", "4", thumbnailPath,
  ]);

  let imageSize = (await stat(thumbnailPath)).size;
  if (!imageSize) throw new Error("FFmpeg menghasilkan thumbnail kosong.");
  if (imageSize > 2 * 1024 * 1024) {
    await runFfmpeg([
      "-hide_banner", "-y", "-i", thumbnailBasePath,
      "-vf", overlayFilter.replace("fontsize=42", "fontsize=34"),
      "-frames:v", "1", "-q:v", "6", thumbnailPath,
    ]);
    imageSize = (await stat(thumbnailPath)).size;
  }
  if (imageSize > 2 * 1024 * 1024) throw new Error("Thumbnail hasil ekstraksi melebihi batas 2 MB.");

  const storagePath = `${job.user_id}/${job.id}/thumbnail.jpg`;
  const thumbnailBuffer = await readFile(thumbnailPath);
  const { error: uploadError } = await supabase.storage.from("kbmusik-thumbnails").upload(
    storagePath,
    thumbnailBuffer,
    { upsert: true, contentType: "image/jpeg", cacheControl: "3600" },
  );
  if (uploadError) throw uploadError;

  const { data: updatedRows, error: updateError } = await supabase.from("production_jobs")
    .update({ thumbnail_path: storagePath, updated_at: new Date().toISOString() })
    .eq("id", job.id).eq("user_id", job.user_id).is("thumbnail_path", null)
    .select("id");
  if (updateError) throw updateError;
  if (!updatedRows?.length) {
    await supabase.storage.from("kbmusik-thumbnails").remove([storagePath]);
    console.log(`Thumbnail was not attached because a custom thumbnail already exists for ${job.id}.`);
    return;
  }

  await supabase.from("media_assets").delete().eq("user_id", job.user_id).eq("storage_path", storagePath);
  const { error: assetError } = await supabase.from("media_assets").insert({
    user_id: job.user_id,
    asset_type: "thumbnail",
    name: String(job.title || "KBMusik") + " thumbnail",
    storage_path: storagePath,
    mime_type: "image/jpeg",
    size_bytes: imageSize,
    metadata: { production_job_id: job.id, source: "render-worker-frame-2s-themed-text", seek_seconds: seekSeconds, caption },
  });
  if (assetError) console.error("Thumbnail saved but media asset index failed:", assetError.message);
  console.log(`Created themed thumbnail for ${job.id} at ${seekSeconds}s with caption "${caption}" (${imageSize} bytes).`);
}

async function processJob(job) {
  // Refresh the processing lease while a render is active, including long Drive transfers.
  const renderHeartbeat = setInterval(() => {
    void supabase.from("production_jobs")
      .update({ updated_at: new Date().toISOString() })
      .eq("id", job.id)
      .eq("status", "processing")
      .eq("worker_id", workerId)
      .then(({ error }) => {
        if (error) console.error("Render heartbeat failed:", error.message);
      });
  }, 2 * 60 * 1000);
  let dir = "";
  try {
    dir = await mkdtemp(path.join(tmpdir(), "kbmusik-"));
    const video = path.join(dir, "background-input");
    const output = path.join(dir, "final.mp4");
    const seconds = Number(job.duration_hours) * 3600;
    const musicAssetIds = Array.isArray(job.music_asset_ids) ? job.music_asset_ids.filter(Boolean).slice(0, 6) : [];
    let musicStoragePaths = [];
    if (musicAssetIds.length) {
      const { data: audioAssets, error: audioAssetsError } = await supabase.from("media_assets")
        .select("id,storage_path").eq("user_id", job.user_id).eq("asset_type", "audio").in("id", musicAssetIds);
      if (audioAssetsError) throw audioAssetsError;
      const assetsById = new Map((audioAssets || []).map((asset) => [asset.id, asset.storage_path]));
      if (musicAssetIds.some((id) => !assetsById.has(id))) throw new Error("Satu atau lebih file musik tidak ditemukan atau bukan milik akun ini.");
      musicStoragePaths = musicAssetIds.map((id) => assetsById.get(id));
    } else if (job.music_storage_path) {
      // Backward compatibility for jobs created before multi-track music support.
      musicStoragePaths = [job.music_storage_path];
    }
    if (!musicStoragePaths.length || musicStoragePaths.length > 6) throw new Error("Produksi harus memiliki 1 sampai 6 file musik.");
    await downloadAsset(job.user_id, job.video_storage_path, video);
    const audioPaths = musicStoragePaths.map((_, index) => path.join(dir, `music-${index + 1}-input`));
    for (let index = 0; index < musicStoragePaths.length; index++) {
      await downloadAsset(job.user_id, musicStoragePaths[index], audioPaths[index]);
    }
    await updateJob(job.id, { progress: 3 });
    const ffmpegArgs = ["-hide_banner", "-y", "-stream_loop", "-1", "-i", video];
    for (const audioPath of audioPaths) ffmpegArgs.push("-stream_loop", "-1", "-i", audioPath);
    if (audioPaths.length === 1) {
      ffmpegArgs.push("-map", "0:v:0", "-map", "1:a:0");
    } else {
      const mixInputs = audioPaths.map((_, index) => `[${index + 1}:a:0]`).join("");
      ffmpegArgs.push(
        "-filter_complex",
        `${mixInputs}amix=inputs=${audioPaths.length}:duration=longest:dropout_transition=2:normalize=1[mixed_audio]`,
        "-map", "0:v:0", "-map", "[mixed_audio]"
      );
    }
    ffmpegArgs.push(
      "-t", String(seconds),
      "-vf","scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,fps=30,format=yuv420p",
      "-c:v","libx264","-preset",process.env.FFMPEG_PRESET || "veryfast","-crf",process.env.FFMPEG_CRF || "25",
      "-c:a","aac","-b:a","192k","-ar","48000","-movflags","+faststart","-max_muxing_queue_size","2048","-progress","pipe:1","-nostats",output
    );
    await runFfmpeg(ffmpegArgs, (progress) => {
      const match = /out_time_ms=(\d+)/.exec(progress);
      if (!match) return;
      const pct = Math.min(95, Math.max(3, Math.floor((Number(match[1]) / 1000000 / seconds) * 92) + 3));
      void updateJob(job.id, { progress: pct }).catch((error) => console.error("Progress update failed:", error.message));
    });
    try {
      await createVideoThumbnail(job, output, dir, seconds);
    } catch (thumbnailError) {
      console.error(`Thumbnail extraction failed for ${job.id}; render will continue:`, thumbnailError);
    }
    const outputSize = (await stat(output)).size;
    const { data: savedDriveSession, error: savedDriveSessionError } = await supabase
      .from("drive_upload_sessions")
      .select("session_url,file_size")
      .eq("job_id", job.id)
      .maybeSingle();
    if (savedDriveSessionError) throw savedDriveSessionError;

    let uploadUrl = savedDriveSession?.session_url || null;
    let uploaded = null;
    let uploadOffset = 0;
    if (savedDriveSession && Number(savedDriveSession.file_size) !== outputSize) {
      await supabase.from("drive_upload_sessions").delete().eq("job_id", job.id);
      uploadUrl = null;
    }
    if (uploadUrl) {
      const probe = await fetch(uploadUrl, {
        method: "PUT",
        headers: { "Content-Length": "0", "Content-Range": `bytes */${outputSize}` },
        body: "",
        duplex: "half",
      });
      if (probe.status === 200 || probe.status === 201) {
        uploaded = await probe.json();
        uploadOffset = outputSize;
      } else if (probe.status === 308) {
        const range = probe.headers.get("Range");
        const match = range && /bytes=0-(\d+)/.exec(range);
        uploadOffset = match ? Number(match[1]) + 1 : 0;
      } else if (probe.status === 404 || probe.status === 410) {
        await supabase.from("drive_upload_sessions").delete().eq("job_id", job.id);
        uploadUrl = null;
      } else {
        throw new Error("Gagal memeriksa sesi upload Google Drive: " + (await probe.text()).slice(0, 1200));
      }
    }
    if (!uploadUrl) {
      const sessionResponse = await driveRequest({
        action: "create_output_upload", user_id: job.user_id,
        name: `${job.title || "KBMusik"}-${job.id}.mp4`, size: outputSize,
      });
      const uploadInit = await sessionResponse.json();
      if (uploadInit.existing_file?.id) {
        await updateJob(job.id, {
          status: "completed", progress: 100, output_path: uploadInit.existing_file.id,
          finished_at: new Date().toISOString(), error_message: null,
        });
        await supabase.from("drive_upload_sessions").delete().eq("job_id", job.id);
        console.log(`Recovered completed Google Drive output for ${job.id}: ${uploadInit.existing_file.id}`);
        return;
      }
      uploadUrl = uploadInit.upload_url;
      if (!uploadUrl) throw new Error("Google Drive tidak mengembalikan URL upload.");
      const { error: saveSessionError } = await supabase.from("drive_upload_sessions").upsert({
        job_id: job.id, user_id: job.user_id, session_url: uploadUrl,
        file_size: outputSize, updated_at: new Date().toISOString(),
      });
      if (saveSessionError) throw saveSessionError;
    }

    const uploadChunkSize = 64 * 1024 * 1024;
    for (let start = uploadOffset; start < outputSize; start += uploadChunkSize) {
      const end = Math.min(start + uploadChunkSize, outputSize);
      const chunkSize = end - start;
      const uploadResponse = await fetch(uploadUrl, {
        method: "PUT",
        headers: {
          "Content-Type": "video/mp4",
          "Content-Length": String(chunkSize),
          "Content-Range": `bytes ${start}-${end - 1}/${outputSize}`,
        },
        body: createReadStream(output, { start, end: end - 1 }),
        duplex: "half",
      });
      if (uploadResponse.status === 308 && end < outputSize) {
        await updateJob(job.id, { progress: Math.min(99, 96 + Math.floor((end / outputSize) * 3)) });
        await supabase.from("drive_upload_sessions")
          .update({ updated_at: new Date().toISOString() }).eq("job_id", job.id);
        continue;
      }
      if (!uploadResponse.ok) throw new Error("Google Drive output upload failed: " + (await uploadResponse.text()).slice(0, 1500));
      uploaded = await uploadResponse.json();
      await updateJob(job.id, { progress: 99 });
    }
    const outputPath = uploaded?.id;
    if (!outputPath) throw new Error("Google Drive did not return the rendered file ID.");
    await updateJob(job.id, { status: "completed", progress: 100, output_path: outputPath, finished_at: new Date().toISOString(), error_message: null });
    await supabase.from("drive_upload_sessions").delete().eq("job_id", job.id);
    console.log(`Completed ${job.id}; Google Drive file ${outputPath}`);
  } catch (error) {
    console.error(`Render failed for ${job.id}:`, error);
    await updateJob(job.id, { status: "failed", error_message: String(error?.message || error).slice(0, 2000), finished_at: new Date().toISOString() }).catch((e) => console.error("Could not mark failed:", e.message));
  } finally {
    clearInterval(renderHeartbeat);
    if (dir) await rm(dir, { recursive: true, force: true });
  }
}

async function processYouTubeUpload() {
  const now = new Date().toISOString();
  const selectFields = "id,user_id,production_job_id,title,description,tags,playlist_id,privacy_status,scheduled_at,attempt_count,updated_at";
  const { data: dueRows, error: listError } = await supabase.from("youtube_publications")
    .select(selectFields).eq("status", "upload_requested")
    .order("created_at", { ascending: true }).limit(1);
  if (listError) throw listError;
  let candidate = dueRows?.[0];
  let claimed = null;
  if (candidate) {
    const { data, error } = await supabase.from("youtube_publications")
      .update({ status: "uploading", upload_progress: 0, attempt_count: Number(candidate.attempt_count || 0) + 1, updated_at: now, last_error: null })
      .eq("id", candidate.id).eq("status", "upload_requested").select(selectFields).maybeSingle();
    if (error) throw error;
    claimed = data;
  } else {
    const staleBefore = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    const { data: staleRows, error: staleError } = await supabase.from("youtube_publications")
      .select(selectFields).eq("status", "uploading").lt("updated_at", staleBefore)
      .order("updated_at", { ascending: true }).limit(1);
    if (staleError) throw staleError;
    candidate = staleRows?.[0];
    if (!candidate) return false;
    const { data, error } = await supabase.from("youtube_publications")
      .update({ updated_at: now, attempt_count: Number(candidate.attempt_count || 0) + 1 })
      .eq("id", candidate.id).eq("status", "uploading").eq("updated_at", candidate.updated_at)
      .select(selectFields).maybeSingle();
    if (error) throw error;
    claimed = data;
  }
  if (!claimed) return true;
  candidate = claimed;
  console.log(`Processing YouTube publication ${candidate.id} (${candidate.title}); attempt ${candidate.attempt_count || 0}.`);

  let tempDir = "";
  let hasUploadSession = false;
  // Keep the lease alive during Drive download and long YouTube uploads.
  const publicationHeartbeat = setInterval(() => {
    void supabase.from("youtube_publications")
      .update({ updated_at: new Date().toISOString() })
      .eq("id", candidate.id)
      .eq("status", "uploading")
      .then(({ error }) => {
        if (error) console.error("Publication heartbeat failed:", error.message);
      });
  }, 2 * 60 * 1000);
  try {
    console.log(`Publication ${candidate.id}: checking saved upload session.`);
    const { data: savedSession, error: savedSessionError } = await supabase.from("youtube_upload_sessions")
      .select("session_url,file_size").eq("publication_id", candidate.id).maybeSingle();
    if (savedSessionError) throw savedSessionError;
    hasUploadSession = Boolean(savedSession);
    console.log(`Publication ${candidate.id}: saved session check complete (${hasUploadSession ? "found" : "none"}).`);
    if (!candidate.production_job_id) throw new Error("Jadwal publikasi tidak terhubung dengan hasil render.");
    console.log(`Publication ${candidate.id}: checking rendered job record.`);
    const { data: job, error: jobError } = await supabase.from("production_jobs")
      .select("output_path,title,thumbnail_path").eq("id", candidate.production_job_id).eq("user_id", candidate.user_id).maybeSingle();
    if (jobError || !job?.output_path) throw new Error("File hasil render tidak ditemukan di Google Drive.");
    console.log(`Publication ${candidate.id}: rendered job found; Drive file reference is present.`);

    console.log(`Publication ${candidate.id}: requesting YouTube access token.`);
    const tokenResponse = await fetch(`${url}/functions/v1/youtube-oauth`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, apikey: key, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "worker_access_token", user_id: candidate.user_id, include_playlist: Boolean(candidate.playlist_id) }),
    });
    const tokenPayload = await tokenResponse.json();
    if (!tokenResponse.ok || !tokenPayload.access_token) throw new Error(tokenPayload.error || "Gagal memperoleh akses YouTube.");
    console.log(`Publication ${candidate.id}: YouTube token ready.`);

    tempDir = await mkdtemp(path.join(tmpdir(), "kbmusik-publish-"));
    const videoPath = path.join(tempDir, "video.mp4");
    console.log(`Publication ${candidate.id}: downloading rendered file from Google Drive.`);
    const driveResponse = await driveRequest({ action: "download", user_id: candidate.user_id, file_id: job.output_path });
    if (!driveResponse.body) throw new Error("Google Drive mengembalikan file kosong.");
    await pipeline(Readable.fromWeb(driveResponse.body), createWriteStream(videoPath));
    const fileSize = (await stat(videoPath)).size;
    console.log(`Publication ${candidate.id}: Drive download finished (${fileSize} bytes).`);
    if (!fileSize) throw new Error("File video kosong.");

    const requestedPrivacy = ["public", "private", "unlisted"].includes(candidate.privacy_status) ? candidate.privacy_status : "public";
    const youtubeStatus = {
      privacyStatus: requestedPrivacy === "public" ? "private" : requestedPrivacy,
      ...(requestedPrivacy === "public" && candidate.scheduled_at ? { publishAt: new Date(candidate.scheduled_at).toISOString() } : {}),
      selfDeclaredMadeForKids: false,
      containsSyntheticMedia: true,
    };
    const metadata = {
      snippet: {
        title: String(candidate.title || job.title || "KBMusik").slice(0, 100),
        description: String(candidate.description || "").slice(0, 5000),
        tags: normalizeYouTubeTags(candidate.tags),
        categoryId: "10",
      },
      status: youtubeStatus,
    };
    let uploadUrl = savedSession?.session_url || null;
    let uploadedVideo = null;
    let start = 0;
    if (savedSession && Number(savedSession.file_size) !== fileSize) {
      await supabase.from("youtube_publications").update({
        status: "needs_review", last_error: "Ukuran file berbeda dari sesi upload tersimpan. Perlu pemeriksaan manual untuk mencegah duplikat.",
        updated_at: new Date().toISOString(),
      }).eq("id", candidate.id);
      return true;
    }
    if (uploadUrl) {
      console.log(`Publication ${candidate.id}: checking resumable YouTube session progress.`);
      const probe = await fetch(uploadUrl, {
        method: "PUT",
        headers: { Authorization: `Bearer ${tokenPayload.access_token}`, "Content-Length": "0", "Content-Range": `bytes */${fileSize}` },
        body: "",
        duplex: "half",
        signal: AbortSignal.timeout(5 * 60 * 1000),
      });
      console.log(`Publication ${candidate.id}: YouTube session probe returned HTTP ${probe.status}.`);
      if (probe.status === 200 || probe.status === 201) {
        uploadedVideo = await probe.json();
        start = fileSize;
        await supabase.from("youtube_publications").update({ upload_progress: 100, updated_at: new Date().toISOString() }).eq("id", candidate.id).eq("status", "uploading");
      } else if (probe.status === 308) {
        const range = probe.headers.get("Range");
        const match = range && /bytes=0-(\d+)/.exec(range);
        start = match ? Number(match[1]) + 1 : 0;
        if (!Number.isSafeInteger(start) || start < 0 || start > fileSize) {
          throw new Error("Posisi byte sesi resumable YouTube tidak valid.");
        }
      } else if (probe.status === 404 || probe.status === 410) {
        await supabase.from("youtube_publications").update({
          status: "needs_review", last_error: "Sesi upload YouTube kedaluwarsa/tidak ditemukan. Perlu pemeriksaan manual untuk mencegah video duplikat.",
          updated_at: new Date().toISOString(),
        }).eq("id", candidate.id);
        return true;
      } else {
        throw new Error("Gagal memeriksa sesi upload YouTube: " + (await probe.text()).slice(0, 1000));
      }
    } else {
      console.log(`Publication ${candidate.id}: creating YouTube resumable upload session.`);
      const session = await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenPayload.access_token}`,
          "Content-Type": "application/json; charset=UTF-8",
          "X-Upload-Content-Type": "video/mp4",
          "X-Upload-Content-Length": String(fileSize),
        },
        body: JSON.stringify(metadata),
      });
      if (!session.ok) throw new Error("YouTube gagal membuat sesi upload: " + (await session.text()).slice(0, 1200));
      uploadUrl = session.headers.get("Location");
      if (!uploadUrl) throw new Error("YouTube tidak mengembalikan URL upload.");
      const { error: saveSessionError } = await supabase.from("youtube_upload_sessions").upsert({
        publication_id: candidate.id, session_url: uploadUrl, file_size: fileSize, updated_at: new Date().toISOString(),
      });
      if (saveSessionError) throw saveSessionError;
      hasUploadSession = true;
      console.log(`Publication ${candidate.id}: YouTube upload session saved; starting transfer.`);
    }
    const chunkSize = 8 * 1024 * 1024;
    for (; start < fileSize;) {
      const end = Math.min(start + chunkSize, fileSize);
      console.log(`Publication ${candidate.id}: sending YouTube chunk ${start}-${end - 1} of ${fileSize}.`);
      const response = await fetch(uploadUrl, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${tokenPayload.access_token}`,
          "Content-Type": "video/mp4",
          "Content-Length": String(end - start),
          "Content-Range": `bytes ${start}-${end - 1}/${fileSize}`,
        },
        body: createReadStream(videoPath, { start, end: end - 1 }),
        duplex: "half",
        signal: AbortSignal.timeout(5 * 60 * 1000),
      });
      console.log(`Publication ${candidate.id}: YouTube chunk response HTTP ${response.status}.`);
      if (response.status === 308) {
        const range = response.headers.get("Range");
        const match = range && /bytes=0-(\d+)/.exec(range);
        // Google is authoritative: never assume the whole chunk arrived when Range is absent.
        if (!match) {
          throw new Error("YouTube belum mengonfirmasi byte yang diterima (HTTP 308 tanpa Range); sesi akan diperiksa ulang sebelum melanjutkan.");
        }
        const acknowledgedOffset = Number(match[1]) + 1;
        if (!Number.isSafeInteger(acknowledgedOffset) || acknowledgedOffset <= start || acknowledgedOffset > end || acknowledgedOffset > fileSize) {
          throw new Error("Posisi byte konfirmasi YouTube tidak valid; sesi upload perlu diperiksa ulang.");
        }
        start = acknowledgedOffset;
        const uploadProgress = Math.min(99, Math.floor((start / fileSize) * 100));
        await supabase.from("youtube_publications").update({ upload_progress: uploadProgress, updated_at: new Date().toISOString() }).eq("id", candidate.id).eq("status", "uploading");
        continue;
      }
      if (!response.ok) throw new Error("Upload ke YouTube gagal: " + (await response.text()).slice(0, 1200));
      uploadedVideo = await response.json();
      start = fileSize;
      await supabase.from("youtube_publications").update({ upload_progress: 100, updated_at: new Date().toISOString() }).eq("id", candidate.id).eq("status", "uploading");
    }
    const videoId = uploadedVideo?.id;
    console.log(`Publication ${candidate.id}: YouTube transfer finished.`);
    if (!videoId) throw new Error("YouTube tidak mengembalikan ID video.");
    let uploadWarning = null;
    if (job.thumbnail_path && job.thumbnail_path.startsWith(candidate.user_id + "/")) {
      try {
        console.log(`Publication ${candidate.id}: downloading saved thumbnail.`);
        const { data: thumbnailFile, error: thumbnailError } = await supabase.storage
          .from("kbmusik-thumbnails").download(job.thumbnail_path);
        if (thumbnailError || !thumbnailFile) throw new Error(thumbnailError?.message || "File thumbnail tidak ditemukan.");
        if (thumbnailFile.size > 2 * 1024 * 1024) throw new Error("Ukuran thumbnail melebihi batas YouTube 2 MB.");
        if (!["image/jpeg", "image/png"].includes(thumbnailFile.type)) throw new Error("Format thumbnail harus JPEG atau PNG.");
        const thumbnailResponse = await fetch(
          "https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=" + encodeURIComponent(videoId),
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${tokenPayload.access_token}`,
              "Content-Type": thumbnailFile.type,
            },
            body: new Uint8Array(await thumbnailFile.arrayBuffer()),
          },
        );
        if (!thumbnailResponse.ok) {
          throw new Error("YouTube menolak thumbnail: " + (await thumbnailResponse.text()).slice(0, 800));
        }
        console.log(`Publication ${candidate.id}: thumbnail successfully set for video ${videoId}.`);
      } catch (thumbnailError) {
        uploadWarning = "Video sudah diunggah, tetapi thumbnail gagal dipasang otomatis: " +
          String(thumbnailError?.message || thumbnailError).slice(0, 700);
        console.error(`Publication ${candidate.id}: automatic thumbnail upload failed:`, thumbnailError);
      }
    } else {
      uploadWarning = "Video sudah diunggah, tetapi thumbnail belum tersedia saat upload.";
      console.warn(`Publication ${candidate.id}: no saved thumbnail was available.`);
    }
    if (candidate.playlist_id) {
      const existingEntry = await fetch("https://www.googleapis.com/youtube/v3/playlistItems?part=id&playlistId=" + encodeURIComponent(candidate.playlist_id) + "&videoId=" + encodeURIComponent(videoId) + "&maxResults=1", {
        headers: { Authorization: `Bearer ${tokenPayload.access_token}` },
      });
      if (!existingEntry.ok) {
        uploadWarning = [uploadWarning, "Video sudah tayang, tetapi status playlist tidak dapat diperiksa: " + (await existingEntry.text()).slice(0, 500)].filter(Boolean).join(" | ");
      } else {
        const existingData = await existingEntry.json();
        if (!existingData.items?.length) {
          const playlistResponse = await fetch("https://www.googleapis.com/youtube/v3/playlistItems?part=snippet", {
            method: "POST",
            headers: { Authorization: `Bearer ${tokenPayload.access_token}`, "Content-Type": "application/json" },
            body: JSON.stringify({ snippet: { playlistId: candidate.playlist_id, resourceId: { kind: "youtube#video", videoId } } }),
          });
          if (!playlistResponse.ok) uploadWarning = [uploadWarning, "Video sudah tayang, tetapi gagal dimasukkan ke playlist: " + (await playlistResponse.text()).slice(0, 800)].filter(Boolean).join(" | ");
        }
      }
    }
    const completedStatus = requestedPrivacy === "public" ? "uploaded_scheduled" : requestedPrivacy === "private" ? "uploaded_private" : "published";
    const { error: finishError } = await supabase.from("youtube_publications").update({
      status: completedStatus,
      youtube_video_id: videoId, uploaded_at: new Date().toISOString(),
      updated_at: new Date().toISOString(), last_error: uploadWarning,
    }).eq("id", candidate.id);
    if (finishError) throw finishError;
    await supabase.from("youtube_upload_sessions").delete().eq("publication_id", candidate.id);
    console.log(`Uploaded YouTube video ${videoId} for publication ${candidate.id} with requested privacy ${requestedPrivacy}.`);
  } catch (error) {
    const message = String(error?.message || error).slice(0, 2000);
    await supabase.from("youtube_publications").update({
      status: hasUploadSession ? "uploading" : "failed",
      last_error: message, updated_at: new Date().toISOString(),
    }).eq("id", candidate.id);
    console.error(`YouTube publication failed for ${candidate.id}:`, message);
  } finally {
    clearInterval(publicationHeartbeat);
    if (tempDir) await rm(tempDir, { recursive: true, force: true });
  }
  return true;
}

async function recoverStaleRenderJobs() {
  const staleBefore = new Date(Date.now() - 90 * 60 * 1000).toISOString();
  const { data, error } = await supabase.from("production_jobs")
    .update({ status: "queued", progress: 0, worker_id: null,
      error_message: "Worker terhenti sebelum render selesai. Pekerjaan dikembalikan ke antrean.",
      updated_at: new Date().toISOString() })
    .eq("status", "processing").lt("updated_at", staleBefore).select("id");
  if (error) throw error;
  if (data?.length) console.log("Recovered " + data.length + " stale render job(s).");
}

const workerMode = process.env.WORKER_MODE || "all";
if (workerMode !== "publish-only") await recoverStaleRenderJobs();
console.log(`KBMusik ${workerMode} worker online: ${workerId}`);
const idleExitMs = Number(process.env.IDLE_EXIT_MS || 45000);
let idleSince = Date.now();
while (true) {
  try {
    const publicationWorked = await processYouTubeUpload();
    if (publicationWorked) { idleSince = Date.now(); continue; }

    if (workerMode !== "publish-only") {
      const { data: job, error } = await supabase.rpc("kbmusik_claim_next_job", { p_worker_id: workerId });
      if (error) throw error;
      if (job) { idleSince = Date.now(); await processJob(job); continue; }
    }

    if (idleExitMs > 0 && Date.now() - idleSince >= idleExitMs) {
      console.log("No due publication or render jobs; worker exiting.");
      break;
    }
    await sleep(Number(process.env.POLL_INTERVAL_MS || 5000));
  } catch (error) {
    console.error("Worker loop error:", error);
    await sleep(10000);
  }
}
