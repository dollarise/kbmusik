import { createClient } from "@supabase/supabase-js";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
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

async function downloadAsset(bucket, objectPath, destination) {
  const { data, error } = await supabase.storage.from(bucket).download(objectPath);
  if (error) throw error;
  await writeFile(destination, Buffer.from(await data.arrayBuffer()));
}

async function updateJob(id, values) {
  const { error } = await supabase.from("production_jobs").update({ ...values, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw error;
}

async function processJob(job) {
  const dir = await mkdtemp(path.join(tmpdir(), "kbmusik-"));
  const video = path.join(dir, "background-input");
  const audio = path.join(dir, "music-input");
  const output = path.join(dir, "final.mp4");
  const seconds = Number(job.duration_hours) * 3600;
  try {
    await downloadAsset("kbmusik-assets", job.video_storage_path, video);
    await downloadAsset("kbmusik-assets", job.music_storage_path, audio);
    await updateJob(job.id, { progress: 3 });
    await runFfmpeg([
      "-hide_banner","-y","-stream_loop","-1","-i",video,"-stream_loop","-1","-i",audio,
      "-map","0:v:0","-map","1:a:0","-t",String(seconds),
      "-vf","scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,fps=30,format=yuv420p",
      "-c:v","libx264","-preset",process.env.FFMPEG_PRESET || "veryfast","-crf",process.env.FFMPEG_CRF || "25",
      "-c:a","aac","-b:a","192k","-ar","48000","-movflags","+faststart","-max_muxing_queue_size","2048","-progress","pipe:1","-nostats",output
    ], (progress) => {
      const match = /out_time_ms=(\d+)/.exec(progress);
      if (!match) return;
      const pct = Math.min(95, Math.max(3, Math.floor((Number(match[1]) / 1000000 / seconds) * 92) + 3));
      void updateJob(job.id, { progress: pct }).catch((error) => console.error("Progress update failed:", error.message));
    });
    const bytes = await readFile(output);
    const outputPath = `${job.user_id}/${job.id}.mp4`;
    const { error: uploadError } = await supabase.storage.from("kbmusik-renders").upload(outputPath, bytes, { contentType: "video/mp4", upsert: true });
    if (uploadError) throw uploadError;
    await updateJob(job.id, { status: "completed", progress: 100, output_path: outputPath, finished_at: new Date().toISOString(), error_message: null });
    console.log(`Completed ${job.id}: ${outputPath}`);
  } catch (error) {
    console.error(`Render failed for ${job.id}:`, error);
    await updateJob(job.id, { status: "failed", error_message: String(error?.message || error).slice(0, 2000), finished_at: new Date().toISOString() }).catch((e) => console.error("Could not mark failed:", e.message));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

console.log(`KBMusik render worker online: ${workerId}`);
const idleExitMs = Number(process.env.IDLE_EXIT_MS || 45000);
let idleSince = Date.now();
while (true) {
  try {
    const { data: job, error } = await supabase.rpc("kbmusik_claim_next_job", { p_worker_id: workerId });
    if (error) throw error;
    if (job) { idleSince = Date.now(); await processJob(job); }
    else {
      if (Date.now() - idleSince >= idleExitMs) { console.log("No queued render jobs; worker exiting."); break; }
      await sleep(Number(process.env.POLL_INTERVAL_MS || 5000));
    }
  } catch (error) {
    console.error("Worker loop error:", error);
    await sleep(10000);
  }
}
