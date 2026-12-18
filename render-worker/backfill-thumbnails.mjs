import { createClient } from "@supabase/supabase-js";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { tmpdir } from "node:os";
import path from "node:path";

const url = "https://ebaicpkefdmkuzdmafib.supabase.co";
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is required.");
const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

async function downloadFromDrive(userId, fileId, destination) {
  const response = await fetch(`${url}/functions/v1/drive-storage`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify({ action: "download", user_id: userId, file_id: fileId }),
  });
  if (!response.ok) throw new Error("Google Drive download failed: " + (await response.text()).slice(0, 1000));
  if (!response.body) throw new Error("Google Drive returned an empty stream.");
  await pipeline(Readable.fromWeb(response.body), createWriteStream(destination));
}

async function extractFrame(videoPath, imagePath) {
  await new Promise((resolve, reject) => {
    const child = spawn("ffmpeg", [
      "-hide_banner", "-y", "-ss", "2", "-i", videoPath,
      "-frames:v", "1",
      "-vf", "scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720",
      "-q:v", "4", "-f", "image2", imagePath,
    ], { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", chunk => { stderr = (stderr + chunk.toString()).slice(-5000); });
    child.on("error", reject);
    child.on("close", code => code === 0 ? resolve() : reject(new Error(stderr || `FFmpeg exited ${code}`)));
  });
}

const { data: jobs, error: listError } = await supabase.from("production_jobs")
  .select("id,user_id,title,output_path,thumbnail_path")
  .eq("status", "completed")
  .not("output_path", "is", null)
  .is("thumbnail_path", null)
  .order("created_at", { ascending: true });
if (listError) throw listError;

console.log(`Found ${jobs?.length || 0} completed video(s) without thumbnails.`);
let succeeded = 0;
let failed = 0;
for (const job of jobs || []) {
  let dir = "";
  try {
    dir = await mkdtemp(path.join(tmpdir(), "kbmusik-thumbnail-backfill-"));
    const videoPath = path.join(dir, "video.mp4");
    const imagePath = path.join(dir, "thumbnail.jpg");
    await downloadFromDrive(job.user_id, job.output_path, videoPath);
    await extractFrame(videoPath, imagePath);
    let image = await readFile(imagePath);
    if (!image.length) throw new Error("Extracted thumbnail is empty.");
    if (image.length > 2 * 1024 * 1024) {
      await new Promise((resolve, reject) => {
        const child = spawn("ffmpeg", [
          "-hide_banner", "-y", "-ss", "2", "-i", videoPath,
          "-frames:v", "1",
          "-vf", "scale=960:540:force_original_aspect_ratio=increase,crop=960:540",
          "-q:v", "6", "-f", "image2", imagePath,
        ], { stdio: ["ignore", "ignore", "pipe"] });
        let stderr = "";
        child.stderr.on("data", chunk => { stderr = (stderr + chunk.toString()).slice(-5000); });
        child.on("error", reject);
        child.on("close", code => code === 0 ? resolve() : reject(new Error(stderr || `FFmpeg retry exited ${code}`)));
      });
      image = await readFile(imagePath);
    }
    if (image.length > 2 * 1024 * 1024) throw new Error("Thumbnail exceeds the 2 MB bucket limit.");

    const storagePath = `${job.user_id}/${job.id}/thumbnail.jpg`;
    const { error: uploadError } = await supabase.storage.from("kbmusik-thumbnails").upload(storagePath, image, {
      upsert: true, contentType: "image/jpeg", cacheControl: "3600",
    });
    if (uploadError) throw uploadError;

    const { data: updated, error: updateError } = await supabase.from("production_jobs")
      .update({ thumbnail_path: storagePath, updated_at: new Date().toISOString() })
      .eq("id", job.id).eq("user_id", job.user_id).is("thumbnail_path", null)
      .select("id");
    if (updateError) throw updateError;
    if (!updated?.length) {
      await supabase.storage.from("kbmusik-thumbnails").remove([storagePath]);
      console.log(`Skipped ${job.id}: a thumbnail was saved concurrently.`);
      continue;
    }

    await supabase.from("media_assets").delete().eq("user_id", job.user_id).eq("storage_path", storagePath);
    const { error: assetError } = await supabase.from("media_assets").insert({
      user_id: job.user_id, asset_type: "thumbnail",
      name: String(job.title || "KBMusik") + " thumbnail",
      storage_path: storagePath, mime_type: "image/jpeg", size_bytes: image.length,
      metadata: { production_job_id: job.id, source: "render-worker-frame-extraction", seek_seconds: 2 },
    });
    if (assetError) console.warn(`Media index warning for ${job.id}: ${assetError.message}`);
    succeeded++;
    console.log(`Thumbnail saved for ${job.id} at 2s (${image.length} bytes).`);
  } catch (error) {
    failed++;
    console.error(`Backfill failed for ${job.id} (${job.title}):`, error?.message || error);
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true });
  }
}
console.log(`Thumbnail backfill finished: ${succeeded} saved, ${failed} failed.`);
if (failed) process.exitCode = 1;
