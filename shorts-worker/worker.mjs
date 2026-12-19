import { createClient } from "@supabase/supabase-js";
import { spawn } from "node:child_process";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { createReadStream, createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { tmpdir } from "node:os";
import path from "node:path";
import crypto from "node:crypto";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SERVICE_KEY) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
const supabase = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const workerId = process.env.SHORTS_WORKER_ID || `kbmusik-shorts-${crypto.randomUUID().slice(0, 8)}`;
const pollMs = Number(process.env.POLL_INTERVAL_MS || 10000);
const idleExitMs = Number(process.env.IDLE_EXIT_MS || 350000);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function fitTextToTwoLines(value) {
  const words = value.replace(/\s+/g, " ").trim().split(" ");
  if (words.length < 2) return { text: words.join(" "), fontSize: 48 };
  let best = words.join(" "), bestDiff = Infinity, maxLength = best.length;
  for (let i = 1; i < words.length; i++) {
    const first = words.slice(0, i).join(" ");
    const second = words.slice(i).join(" ");
    const longest = Math.max(first.length, second.length);
    const diff = Math.abs(first.length - second.length);
    if (longest < maxLength || (longest === maxLength && diff < bestDiff)) {
      maxLength = longest;
      bestDiff = diff;
      best = first + "\\n" + second;
    }
  }
  const fontSize = Math.max(28, Math.min(48, Math.floor(48 * 30 / maxLength)));
  return { text: best, fontSize };
}

async function driveRequest(body) {
  const response = await fetch(`${SUPABASE_URL}/functions/v1/drive-storage`, {
    method: "POST",
    headers: { Authorization: `Bearer ${SERVICE_KEY}`, apikey: SERVICE_KEY, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30 * 60 * 1000),
  });
  if (!response.ok) throw new Error((await response.text()).slice(0, 1500));
  return response;
}

async function download(userId, fileId, destination) {
  const response = await driveRequest({ action: "download", user_id: userId, file_id: fileId });
  if (!response.body) throw new Error("Google Drive mengembalikan file kosong.");
  await pipeline(Readable.fromWeb(response.body), createWriteStream(destination));
}

async function ffmpeg(args) {
  await new Promise((resolve, reject) => {
    const child = spawn("ffmpeg", args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", chunk => { stderr = (stderr + chunk.toString()).slice(-12000); });
    child.on("error", reject);
    child.on("close", code => code === 0 ? resolve() : reject(new Error(stderr || `FFmpeg exit ${code}`)));
  });
}

async function updateJob(id, patch) {
  const { error } = await supabase.from("shorts_jobs").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id).eq("worker_id", workerId);
  if (error) throw error;
}

async function uploadOutput(job, outputPath) {
  const size = (await stat(outputPath)).size;
  const init = await (await driveRequest({
    action: "create_output_upload", user_id: job.user_id,
    name: `Shorts-${String(job.title || "KBMusik").replace(/[^a-z0-9_-]+/gi, "-").slice(0, 80)}-${job.id}.mp4`,
    size,
  })).json();
  if (!init.upload_url) throw new Error("Google Drive tidak menyediakan URL upload.");
  const chunkSize = 32 * 1024 * 1024;
  let uploaded = null;
  for (let start = 0; start < size; start += chunkSize) {
    const end = Math.min(start + chunkSize, size);
    const response = await fetch(init.upload_url, {
      method: "PUT",
      headers: { "Content-Type": "video/mp4", "Content-Length": String(end - start), "Content-Range": `bytes ${start}-${end - 1}/${size}` },
      body: createReadStream(outputPath, { start, end: end - 1 }),
      duplex: "half",
    });
    if (response.status === 308 && end < size) continue;
    if (!response.ok) throw new Error("Upload Shorts ke Drive gagal: " + (await response.text()).slice(0, 1000));
    uploaded = await response.json();
  }
  if (!uploaded?.id) throw new Error("Google Drive tidak mengembalikan ID video Shorts.");
  return uploaded.id;
}

async function render(job) {
  const dir = await mkdtemp(path.join(tmpdir(), "kbmusik-shorts-"));
  const heartbeat = setInterval(() => {
    void supabase.from("shorts_jobs").update({ updated_at: new Date().toISOString() })
      .eq("id", job.id).eq("status", "processing").eq("worker_id", workerId)
      .then(({ error }) => error && console.error("Shorts heartbeat:", error.message));
  }, 60000);
  try {
    const ids = job.scene_drive_ids || {};
    for (const key of ["A", "B", "C"]) if (!ids[key]) throw new Error(`File video Flow pilihan ${key} belum tersedia.`);
    const a = path.join(dir, "scene-a.mp4"), b = path.join(dir, "scene-b.mp4"), c = path.join(dir, "scene-c.mp4");
    const out = path.join(dir, "shorts.mp4");
    await download(job.user_id, ids.A, a); await download(job.user_id, ids.B, b); await download(job.user_id, ids.C, c);
    const inputs = ["-i", a, "-i", b, "-i", c];
    if (!job.music_drive_id) throw new Error("Musik latar belum dipilih; render dibatalkan agar Shorts tidak tanpa suara.");
    const audioPath = path.join(dir, "music.audio");
    await download(job.user_id, job.music_drive_id, audioPath);
    const musicStart = Math.max(0, Math.min(Number(job.music_start_seconds) || 0, 3600));
    inputs.push("-ss", String(musicStart), "-stream_loop", "-1", "-i", audioPath);
    await updateJob(job.id, { progress: 10 });
    const introText = path.join(dir, "intro.txt");
    const outroText = path.join(dir, "outro.txt");
    const isTransform = job.series_id === "transform";
    const intro = fitTextToTwoLines(isTransform ? "FROM ORDINARY TO EXTRAORDINARY..." : "You can escape to ONE place tonight...");
    const outro = fitTextToTwoLines(isTransform ? "BEFORE or AFTER? Tell us below!" : "A, B, or C? Tell us in the comments!");
    await writeFile(introText, intro.text.replace("\\n", "\n"), "utf8");
    await writeFile(outroText, outro.text.replace("\\n", "\n"), "utf8");
    const font = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf";
    const labels = isTransform
      ? ["BEFORE", "THE TRANSFORMATION", "AFTER"]
      : ["A  |  COZY RAINY CABIN", "B  |  TROPICAL PARADISE", "C  |  NORTHERN LIGHTS"];
    const filters = [
      "[2:v]split=2[cscene][coutro]",
      ...[0, 1].map((n) => "[" + n + ":v]trim=duration=5,setpts=PTS-STARTPTS,scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1,fps=30,drawtext=fontfile=" + font + ":text='" + labels[n] + "':fontcolor=white:fontsize=48:borderw=3:bordercolor=black@0.7:x=(w-text_w)/2:y=h-230[v" + n + "]"),
      "[cscene]trim=duration=5,setpts=PTS-STARTPTS,scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1,fps=30,drawtext=fontfile=" + font + ":text='" + labels[2] + "':fontcolor=white:fontsize=48:borderw=3:bordercolor=black@0.7:x=(w-text_w)/2:y=h-230[v2]",
      "[0:v]trim=duration=2,setpts=PTS-STARTPTS,scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1,fps=30,drawtext=fontfile=" + font + ":textfile=" + introText + ":expansion=none:fontcolor=white:fontsize=" + intro.fontSize + ":borderw=3:bordercolor=black@0.8:line_spacing=18:x=(w-text_w)/2:y=(h-text_h)/2[v3]",
      "[coutro]trim=duration=5,setpts=PTS-STARTPTS,scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1,fps=30,drawtext=fontfile=" + font + ":textfile=" + outroText + ":expansion=none:fontcolor=white:fontsize=" + outro.fontSize + ":borderw=3:bordercolor=black@0.8:line_spacing=18:x=(w-text_w)/2:y=(h-text_h)/2[v4]",
      "[v3][v0][v1][v2][v4]concat=n=5:v=1:a=0,format=yuv420p[vout]",
    ];
    const args = ["-hide_banner", "-y", ...inputs, "-filter_complex", filters.join(";"), "-map", "[vout]"];
    args.push("-map", "3:a:0", "-af", "volume=0.28,atrim=duration=22,asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.5,afade=t=out:st=21:d=1", "-c:a", "aac", "-b:a", "160k");
    args.push("-t", "22", "-c:v", "libx264", "-preset", process.env.FFMPEG_PRESET || "veryfast", "-crf", "24", "-movflags", "+faststart", out);
    await ffmpeg(args);
    await updateJob(job.id, { progress: 75 });
    const driveId = await uploadOutput(job, out);
    const { error } = await supabase.from("shorts_jobs").update({
      status: "completed", progress: 100, output_drive_id: driveId,
      finished_at: new Date().toISOString(), error_message: null, updated_at: new Date().toISOString(),
    }).eq("id", job.id).eq("worker_id", workerId);
    if (error) throw error;
    console.log(`Shorts job ${job.id} completed: Drive file ${driveId}`);
  } catch (error) {
    console.error(`Shorts job ${job.id} failed:`, error);
    await updateJob(job.id, { status: "failed", error_message: String(error?.message || error).slice(0, 2000), finished_at: new Date().toISOString() }).catch(e => console.error(e));
  } finally {
    clearInterval(heartbeat);
    await rm(dir, { recursive: true, force: true });
  }
}

async function claimOne() {
  const { data: rows, error } = await supabase.from("shorts_jobs").select("*").eq("status", "queued").order("created_at", { ascending: true }).limit(5);
  if (error) throw error;
  for (const row of rows || []) {
    const { data, error: claimError } = await supabase.from("shorts_jobs").update({
      status: "processing", worker_id: workerId, started_at: new Date().toISOString(),
      progress: 1, error_message: null, updated_at: new Date().toISOString(),
    }).eq("id", row.id).eq("status", "queued").select("*").maybeSingle();
    if (claimError) throw claimError;
    if (data) return data;
  }
  return null;
}

console.log(`KBMusik Shorts Worker online: ${workerId}`);
let idleSince = Date.now();
while (true) {
  const job = await claimOne();
  if (job) { idleSince = Date.now(); await render(job); continue; }
  if (Date.now() - idleSince >= idleExitMs) break;
  await sleep(pollMs);
}
console.log("KBMusik Shorts Worker idle exit.");
