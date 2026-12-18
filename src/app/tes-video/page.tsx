"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Film, LoaderCircle, Play, RotateCcw, Pause, CheckCircle2, AlertCircle } from "lucide-react";

const MIN_VIDEO_SECONDS = 2;
const TOTAL_LOOPS = 10;

export default function TesVideoPage() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState("");
  const [duration, setDuration] = useState(0);
  const [loops, setLoops] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [finished, setFinished] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!file) { setVideoUrl(""); return; }
    const url = URL.createObjectURL(file);
    setVideoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function chooseFile(next?: File) {
    if (!next) return;
    if (!next.type.startsWith("video/")) { setError("Pilih file video yang valid."); return; }
    setError("");
    setFile(next);
    setLoops(0);
    setPlaying(false);
    setFinished(false);
    setDuration(0);
  }

  function onLoadedMetadata() {
    const video = videoRef.current;
    if (!video) return;
    setDuration(video.duration);
    if (!Number.isFinite(video.duration) || video.duration < MIN_VIDEO_SECONDS) {
      setError("Video harus berdurasi minimal 2 detik.");
      return;
    }
    setError("");
    video.currentTime = 0;
  }

  async function startPreview() {
    const video = videoRef.current;
    if (!video || duration < MIN_VIDEO_SECONDS) return;
    setError("");
    setLoops(0);
    setFinished(false);
    video.currentTime = 0;
    try {
      await video.play();
      setPlaying(true);
    } catch {
      setError("Browser tidak dapat memutar video. Coba tekan Putar lagi.");
      setPlaying(false);
    }
  }

  function pausePreview() {
    videoRef.current?.pause();
    setPlaying(false);
  }

  async function handleEnded() {
    const video = videoRef.current;
    if (!video) return;
    const nextLoop = loops + 1;
    setLoops(nextLoop);
    if (nextLoop >= TOTAL_LOOPS) {
      setPlaying(false);
      setFinished(true);
      return;
    }
    video.currentTime = 0;
    try {
      await video.play();
    } catch {
      setPlaying(false);
      setError("Pemutaran terhenti. Tekan Putar 10× untuk melanjutkan dari awal.");
    }
  }

  function resetPreview() {
    videoRef.current?.pause();
    if (videoRef.current) videoRef.current.currentTime = 0;
    setLoops(0);
    setPlaying(false);
    setFinished(false);
  }

  const validVideo = Boolean(file && duration >= MIN_VIDEO_SECONDS && !error);

  return (
    <main className="video-page">
      <header className="video-header">
        <a className="back-link" href="/"><ArrowLeft size={16}/> Studio</a>
        <div className="video-header-title">
          <div className="eyebrow">PRODUCTION TOOLS</div>
          <h1>Tes Video</h1>
          <p>Pratinjau seluruh video latar dari awal sampai akhir, diputar berulang sebanyak 10 kali.</p>
        </div>
      </header>

      <section className="thumbnail-card" style={{maxWidth:1000,margin:"0 auto"}}>
        <div className="card-heading">
          <div><h2>Pratinjau video latar</h2><p>Pilih video dari perangkat. Tidak diunggah ke Google Drive dan tidak membuat antrean render.</p></div>
          <span className="ratio-pill">Seluruh video × 10</span>
        </div>

        <label style={{display:"inline-flex",alignItems:"center",gap:9,padding:"11px 14px",border:"1px solid #35504b",borderRadius:8,background:"#1b2d2b",color:"#d9eee7",cursor:"pointer",fontSize:12}}>
          <Film size={16}/> {file ? "Ganti video latar" : "Pilih video latar"}
          <input type="file" accept="video/*" hidden onChange={(e)=>chooseFile(e.target.files?.[0])}/>
        </label>

        {file && <p style={{fontSize:12,color:"#aab7c3",margin:"12px 0"}}>{file.name} · {duration ? duration.toFixed(1)+" detik" : "Membaca durasi video..."}</p>}

        {error && <div style={{display:"flex",gap:8,alignItems:"center",padding:12,marginTop:14,borderRadius:8,background:"#482727",color:"#ffd0d0",fontSize:12}}><AlertCircle size={16}/>{error}</div>}

        {videoUrl && <div style={{marginTop:18,background:"#05080b",borderRadius:10,overflow:"hidden",aspectRatio:"16 / 9",display:"grid",placeItems:"center"}}>
          <video ref={videoRef} src={videoUrl} muted playsInline preload="metadata" onLoadedMetadata={onLoadedMetadata} onEnded={()=>void handleEnded()} style={{width:"100%",height:"100%",objectFit:"contain"}}/>
        </div>}

        <div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap",marginTop:18}}>
          <button className="save-button" onClick={()=>void startPreview()} disabled={!validVideo || playing} style={{background:"#6f9e93",border:0,color:"#10201c",opacity:(!validVideo || playing) ? 0.5 : 1}}><Play size={15}/> Putar 10×</button>
          <button className="refresh-button" onClick={pausePreview} disabled={!playing}><Pause size={15}/> Jeda</button>
          <button className="refresh-button" onClick={resetPreview} disabled={!file}><RotateCcw size={15}/> Ulang dari awal</button>
          {finished && <span style={{display:"inline-flex",alignItems:"center",gap:6,color:"#a9d9bd",fontSize:12}}><CheckCircle2 size={15}/> Selesai 10 pengulangan</span>}
        </div>

        <div style={{marginTop:22,padding:16,border:"1px solid #263541",borderRadius:9,background:"#0d141c"}}>
          <div style={{display:"flex",justifyContent:"space-between",fontSize:12,color:"#aebbc7",marginBottom:9}}><span>Pengulangan</span><strong style={{color:"#e7f0ed"}}>{loops} / {TOTAL_LOOPS}</strong></div>
          <div style={{height:9,background:"#26313b",borderRadius:20,overflow:"hidden"}}><div style={{height:"100%",width:(loops/TOTAL_LOOPS*100)+"%",background:"#83b6a2",transition:"width .15s"}}/></div>
          <p style={{fontSize:11,color:"#8291a0",margin:"10px 0 0"}}>Setiap pengulangan memutar seluruh video dari awal sampai akhir. Total durasi pratinjau mengikuti durasi video × 10.</p>
        </div>
      </section>
    </main>
  );
}
