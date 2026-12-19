"use client";

import { useEffect, useRef, useState } from "react";
import { Clapperboard, Sparkles, MessageCircle, Eye, WandSparkles, Volume2, CalendarDays, CheckCircle2, UploadCloud, LoaderCircle, AlertCircle } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

const series = [
  { id: "choose", number: "01", title: "Choose Your Escape", hook: "Which Room Would You Choose Tonight?", description: "Tiga pilihan tempat atau suasana dalam satu Shorts. Ajak penonton memilih A, B, atau C di komentar.", format: "Pilihan visual · komentar A/B/C", icon: MessageCircle },
  { id: "transform", number: "02", title: "Satisfying Transformations", hook: "Wait Until You See the Final Result…", description: "Perubahan visual yang memuaskan dari kondisi biasa menjadi tempat yang luar biasa.", format: "Transformasi · kejutan visual", icon: WandSparkles },
  { id: "discover", number: "03", title: "Discover This Place", hook: "Would You Stay Here for 24 Hours?", description: "Tempat unik, tersembunyi, atau imajinatif yang membuat penonton penasaran.", format: "Rasa penasaran · eksplorasi", icon: Eye },
  { id: "guess", number: "04", title: "Guess the Sound", hook: "Can You Guess This Sound?", description: "Tantangan menebak suara hujan, api, ombak, atau suasana alam sebelum jawabannya muncul.", format: "Tebak suara · interaksi", icon: Volume2 },
  { id: "daily", number: "05", title: "Daily Escape Challenge", hook: "Your Daily 15-Second Escape.", description: "Serial rutin dengan suasana baru agar penonton punya alasan untuk kembali.", format: "Serial harian · penonton kembali", icon: CalendarDays },
];

const scenes = [
  { key: "A", title: "Cozy Rainy Cabin", hint: "Video Flow untuk pilihan A" },
  { key: "B", title: "Tropical Paradise", hint: "Video Flow untuk pilihan B" },
  { key: "C", title: "Northern Lights Retreat", hint: "Video Flow untuk pilihan C" },
];
const transformScenes = [
  { key: "A", title: "Before", hint: "Kondisi ruangan sebelum perubahan" },
  { key: "B", title: "Transformation", hint: "Proses perubahan visual" },
  { key: "C", title: "After", hint: "Hasil akhir setelah transformasi" },
];

type Uploaded = { name: string; driveId: string; size: number };
type MusicAsset = { id: string; name: string; storage_path: string; mime_type: string | null; metadata?: Record<string, unknown> | null };
type AudioAnalysis = { duration: number; startSeconds: number; windowSeconds: number; score: number; reason: string };

export default function YouTubeShortsPage() {
  const [selected, setSelected] = useState(series[0].id);
  const [files, setFiles] = useState<Record<string, File | null>>({ A: null, B: null, C: null });
  const [uploaded, setUploaded] = useState<Record<string, Uploaded>>({});
  const [musicAssets, setMusicAssets] = useState<MusicAsset[]>([]);
  const [selectedMusicId, setSelectedMusicId] = useState("");
  const [musicFile, setMusicFile] = useState<File | null>(null);
  const [musicUploading, setMusicUploading] = useState(false);
  const [musicAnalysis, setMusicAnalysis] = useState<AudioAnalysis | null>(null);
  const musicInputRef = useRef<HTMLInputElement | null>(null);
  const [musicLoading, setMusicLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState<{type:"success"|"error"|"info";text:string}|null>(null);
  const [currentJob, setCurrentJob] = useState<{id:string;status:string;progress:number;output_drive_id?:string|null;error_message?:string|null}|null>(null);
  const refs = useRef<Record<string, HTMLInputElement|null>>({ A:null, B:null, C:null });
  const active = series.find((item) => item.id === selected) ?? series[0];
  // Select the scene definitions that match the active Shorts series.
  const activeScenes = selected === "transform" ? transformScenes : scenes;
  const supabase = createClient();
  useEffect(() => {
    let active = true;
    const loadMusic = async () => {
      setMusicLoading(true);
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) {
        if (active) { setMusicAssets([]); setMusicLoading(false); }
        return;
      }
      const { data, error } = await supabase.from("media_assets")
        .select("id,name,storage_path,mime_type,metadata")
        .eq("user_id", auth.user.id)
        .eq("asset_type", "audio")
        .order("created_at", { ascending: false });
      if (!active) return;
      if (error) {
        setStatus({ type: "error", text: "Daftar musik gagal dimuat: " + error.message });
        setMusicAssets([]);
      } else {
        const assets = (data ?? []) as MusicAsset[];
        setMusicAssets(assets);
        if (assets.length) {
          setSelectedMusicId(current => current || assets[0].storage_path);
          setMusicAnalysis((assets[0].metadata?.audio_analysis as AudioAnalysis | undefined) ?? null);
        }
      }
      setMusicLoading(false);
    };
    void loadMusic();
    return () => { active = false; };
  }, []);

  async function uploadScene(key: string, file: File): Promise<string> {
    if (!file.type.startsWith("video/")) throw new Error("File " + key + " harus berupa video.");
    if (file.size > 50 * 1024 * 1024 * 1024) throw new Error("Ukuran video melebihi batas 50 GB.");
    const safeName = ("shorts-" + key + "-" + file.name).normalize("NFKD").replace(/[^a-zA-Z0-9._-]+/g, "-").slice(0, 220);
    const { data: sessionData } = await supabase.auth.getSession();
    const session = sessionData.session;
    if (!session?.access_token) throw new Error("Silakan masuk kembali ke KBMusik.");
    const { data: created, error: createError } = await supabase.functions.invoke("drive-storage", {
      body: { action: "create_upload", name: safeName, mime_type: file.type || "video/mp4", size: file.size },
    });
    if (createError) throw createError;
    if (!created?.upload_url) throw new Error(created?.error || "Google Drive gagal menyiapkan upload.");
    const chunkSize = 4 * 1024 * 1024;
    let driveId = "";
    for (let start = 0; start < file.size; start += chunkSize) {
      const end = Math.min(start + chunkSize, file.size);
      const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/drive-storage`, {
        method: "POST",
        headers: {
          Authorization: "Bearer " + session.access_token,
          apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "",
          "x-drive-action": "upload_chunk",
          "x-upload-url": created.upload_url,
          "Content-Range": `bytes ${start}-${end - 1}/${file.size}`,
          "Content-Type": "application/octet-stream",
        },
        body: file.slice(start, end),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Upload Google Drive gagal.");
      if (result.upload_status === 200) driveId = result.file?.id || "";
      else if (result.upload_status !== 308) throw new Error("Google Drive belum mengonfirmasi potongan file.");
      setProgress(Math.min(99, Math.round(((end / file.size) * 100) / 3 + (key === "A" ? 0 : key === "B" ? 33 : 66))));
    }
    if (!driveId) throw new Error("Google Drive belum mengonfirmasi file selesai.");
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) throw new Error("Sesi login tidak ditemukan.");
    const { error: dbError } = await supabase.from("media_assets").insert({
      user_id: userData.user.id,
      asset_type: "video",
      name: safeName,
      storage_path: driveId,
      mime_type: file.type || "video/mp4",
      size_bytes: file.size,
      metadata: { provider: "google_drive", drive_file_id: driveId, workflow: "youtube_shorts", series: selected, scene: key, scene_title: activeScenes.find(s => s.key === key)?.title },
    });
    if (dbError) throw dbError;
    setUploaded(prev => ({ ...prev, [key]: { name: file.name, driveId, size: file.size } }));
    return driveId;
  }

  async function analyzeMusic(file: File): Promise<AudioAnalysis> {
    const AudioContextClass = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) throw new Error("Browser ini belum mendukung analisis audio.");
    if (file.size > 80 * 1024 * 1024) throw new Error("Untuk menjaga RAM browser, ukuran file analisis dibatasi 80 MB.");
    const context = new AudioContextClass();
    try {
      const decoded = await context.decodeAudioData(await file.arrayBuffer());
      const duration = decoded.duration;
      if (!Number.isFinite(duration) || duration <= 0) throw new Error("Durasi musik tidak dapat dibaca.");
      const windowSeconds = Math.min(22, duration);
      const channel = decoded.getChannelData(0);
      const sampleRate = decoded.sampleRate;
      const frameSeconds = 0.1;
      const frameSize = Math.max(1, Math.floor(sampleRate * frameSeconds));
      const energy: number[] = [];
      for (let start = 0; start < channel.length; start += frameSize) {
        const end = Math.min(channel.length, start + frameSize);
        let sum = 0;
        for (let i = start; i < end; i += 4) sum += channel[i] * channel[i];
        energy.push(Math.sqrt(sum / Math.max(1, Math.ceil((end - start) / 4))));
      }
      const win = Math.max(1, Math.floor(windowSeconds / frameSeconds));
      const hop = 5;
      let bestStart = 0, bestScore = -1;
      for (let i = 0; i + win <= energy.length; i += hop) {
        const slice = energy.slice(i, i + win);
        const mean = slice.reduce((a, b) => a + b, 0) / slice.length;
        let rises = 0;
        for (let j = 1; j < slice.length; j++) rises += Math.max(0, slice[j] - slice[j - 1]);
        const score = mean * 0.72 + (rises / Math.max(1, slice.length - 1)) * 0.28;
        if (score > bestScore) { bestScore = score; bestStart = i * frameSeconds; }
      }
      return {
        duration: Math.round(duration * 10) / 10,
        startSeconds: Math.round(bestStart * 10) / 10,
        windowSeconds: Math.round(windowSeconds * 10) / 10,
        score: Math.round(bestScore * 10000) / 10000,
        reason: "Dipilih dari kombinasi energi audio rata-rata dan kenaikan beat agar bagian paling hidup masuk ke Shorts."
      };
    } finally { await context.close(); }
  }

  async function uploadMusicFile() {
    if (!musicFile) { setStatus({type:"error",text:"Pilih file musik MP3 atau audio terlebih dahulu."}); return; }
    if (!musicFile.type.startsWith("audio/") && !/\.(mp3|wav|m4a|aac|ogg)$/i.test(musicFile.name)) { setStatus({type:"error",text:"File musik harus berupa MP3, WAV, M4A, AAC, atau OGG."}); return; }
    if (musicFile.size > 200 * 1024 * 1024) { setStatus({type:"error",text:"Ukuran musik melebihi batas 200 MB."}); return; }
    setMusicUploading(true); setStatus({type:"info",text:"Mengunggah musik Suno ke Google Drive…"});
    try {
      const file = musicFile;
      setStatus({type:"info",text:"Menganalisis energi dan perubahan beat musik…"});
      const analysis = await analyzeMusic(file);
      setMusicAnalysis(analysis);
      setStatus({type:"info",text:"Analisis selesai. Mengunggah musik Suno ke Google Drive…"});
      const safeName = ("shorts-music-" + file.name).normalize("NFKD").replace(/[^a-zA-Z0-9._-]+/g, "-").slice(0, 220);
      const { data: sessionData } = await supabase.auth.getSession();
      const session = sessionData.session;
      if (!session?.access_token) throw new Error("Silakan masuk kembali ke KBMusik.");
      const { data: created, error: createError } = await supabase.functions.invoke("drive-storage", {
        body: { action: "create_upload", name: safeName, mime_type: file.type || "audio/mpeg", size: file.size },
      });
      if (createError) throw createError;
      if (!created?.upload_url) throw new Error(created?.error || "Google Drive gagal menyiapkan upload musik.");
      const chunkSize = 4 * 1024 * 1024;
      let driveId = "";
      for (let start = 0; start < file.size; start += chunkSize) {
        const end = Math.min(start + chunkSize, file.size);
        const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/drive-storage`, {
          method: "POST",
          headers: {
            Authorization: "Bearer " + session.access_token,
            apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "",
            "x-drive-action": "upload_chunk",
            "x-upload-url": created.upload_url,
            "Content-Range": `bytes ${start}-${end - 1}/${file.size}`,
            "Content-Type": "application/octet-stream",
          },
          body: file.slice(start, end),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Upload musik ke Google Drive gagal.");
        if (result.upload_status === 200) driveId = result.file?.id || "";
        else if (result.upload_status !== 308) throw new Error("Google Drive belum mengonfirmasi potongan musik.");
      }
      if (!driveId) throw new Error("Google Drive belum mengonfirmasi musik selesai.");
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) throw new Error("Sesi login tidak ditemukan.");
      const { error: dbError } = await supabase.from("media_assets").insert({
        user_id: userData.user.id, asset_type: "audio", name: file.name, storage_path: driveId,
        mime_type: file.type || "audio/mpeg", size_bytes: file.size,
        metadata: { provider: "google_drive", drive_file_id: driveId, workflow: "youtube_shorts", source: "suno", audio_analysis: analysis },
      });
      if (dbError) throw dbError;
      const asset: MusicAsset = { id: driveId, name: file.name, storage_path: driveId, mime_type: file.type || "audio/mpeg", metadata: { audio_analysis: analysis } };
      setMusicAssets(prev => [asset, ...prev]);
      setSelectedMusicId(driveId);
      setMusicFile(null);
      if (musicInputRef.current) musicInputRef.current.value = "";
      setStatus({type:"success",text:"Musik berhasil diunggah dan dipilih untuk Shorts."});
    } catch (error) {
      setStatus({type:"error",text:error instanceof Error ? error.message : "Upload musik gagal."});
    } finally { setMusicUploading(false); }
  }

  async function importFlowVideos() {
    if (!activeScenes.every(scene => files[scene.key] || uploaded[scene.key])) {
      setStatus({type:"error",text:"Lengkapi ketiga video Flow pilihan A, B, dan C sebelum membuat Shorts."});
      return;
    }
    if (!selectedMusicId) { setStatus({type:"error",text:"Pilih musik latar sebelum membuat Shorts agar hasil video memiliki suara."}); return; }
    setBusy(true); setProgress(0); setCurrentJob(null);
    setStatus({type:"info",text:"Menyimpan video Flow ke Google Drive…"});
    try {
      const sceneIds: Record<string,string> = {};
      for (const scene of activeScenes) {
        const existingId = uploaded[scene.key]?.driveId;
        const selectedFile = files[scene.key];
        const driveId = existingId || (selectedFile ? await uploadScene(scene.key, selectedFile) : "");
        if (!driveId) throw new Error("ID file Google Drive untuk pilihan " + scene.key + " tidak ditemukan.");
        sceneIds[scene.key] = driveId;
      }
      setProgress(100);
      setStatus({type:"info",text:"Membuat antrean render Shorts terpisah…"});
      const { data, error } = await supabase.functions.invoke("shorts-enqueue", {
        body: { series_id: selected, scene_drive_ids: sceneIds, music_drive_id: selectedMusicId, music_start_seconds: musicAnalysis?.startSeconds ?? 0 },
      });
      if (error) throw error;
      if (!data?.success || !data?.job?.id) throw new Error(data?.error || "Antrean Shorts gagal dibuat.");
      setCurrentJob({ id:data.job.id, status:data.job.status, progress:data.job.progress });
      setStatus({type:"success",text:"Berhasil! Shorts masuk antrean render. Proses ini terpisah dari render video panjang."});
    } catch (error) {
      setStatus({type:"error",text:error instanceof Error ? error.message : "Impor atau pembuatan antrean Shorts gagal."});
    } finally { setBusy(false); }
  }

  useEffect(() => {
    if (!currentJob?.id) return;
    let active = true;
    const refresh = async () => {
      const { data, error } = await supabase.from("shorts_jobs")
        .select("id,status,progress,output_drive_id,error_message")
        .eq("id", currentJob.id).maybeSingle();
      if (!active || error || !data) return;
      setCurrentJob(data);
      if (data.status === "completed") {
        setStatus({type:"success",text:"Render Shorts selesai. File sudah tersimpan di Google Drive."});
      } else if (data.status === "failed") {
        setStatus({type:"error",text:data.error_message || "Render Shorts gagal."});
      }
    };
    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, 8000);
    return () => { active = false; window.clearInterval(timer); };
  }, [currentJob?.id]);

  const formatSize = (bytes:number) => bytes >= 1024*1024*1024 ? (bytes/1024/1024/1024).toFixed(2)+" GB" : (bytes/1024/1024).toFixed(1)+" MB";

  return (
    <main className="video-page">
      <header className="video-header">
        <div className="video-header-title">
          <span className="eyebrow">STILLORA AMBIENT / SHORT-FORM</span>
          <h1>YouTube Shorts</h1>
          <p>Ruang produksi Shorts terpisah dari antrean render video panjang.</p>
        </div>
      </header>
      <section className="youtube-publications-panel" style={{marginBottom:18}}>
        <div style={{display:"flex",alignItems:"center",gap:13}}>
          <div className="youtube-connect-icon" style={{width:48,height:48,margin:0,flexShrink:0}}><Clapperboard size={23}/></div>
          <div><span className="eyebrow">STRATEGI CHANNEL</span><h2 style={{margin:"5px 0"}}>Satu channel · Lima seri konten</h2><p style={{color:"var(--muted)",fontSize:11,margin:0}}>Semua seri tetap dalam dunia visual Stillora Ambient.</p></div>
        </div>
        <div style={{display:"flex",flexWrap:"wrap",gap:8,marginTop:17}}>
          {["Hook kuat di 1–2 detik pertama","Format vertikal 9:16","Target penonton Amerika","Fokus pertumbuhan subscriber"].map(tag=><span key={tag} className="file-rules" style={{margin:0}}><span>{tag}</span></span>)}
        </div>
      </section>
      <div className="section-heading"><div><h3>Lima seri Shorts</h3><p>Pilih seri untuk melihat konsep dan contoh hook.</p></div><span className="step-tag">KONSEP KONTEN</span></div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(215px,1fr))",gap:12}}>
        {series.map(item=>{const Icon=item.icon;const isActive=selected===item.id;return <button key={item.id} type="button" onClick={()=>{setSelected(item.id);setFiles({A:null,B:null,C:null});setUploaded({});setCurrentJob(null);setStatus(null);}} disabled={busy} aria-pressed={isActive} style={{textAlign:"left",minHeight:150,padding:16,borderRadius:10,border:isActive?"1px solid #83b7a8":"1px solid var(--line)",background:isActive?"#172724":"var(--surface)",color:"var(--text)",cursor:"pointer"}}>
          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:15}}><span className="eyebrow">{item.number} / SERIES</span><Icon size={19} color={isActive?"#a9d3c8":"#8492a3"}/></div>
          <b style={{display:"block",fontSize:13,marginBottom:7}}>{item.title}</b><span style={{color:"var(--muted)",fontSize:10,lineHeight:1.5}}>{item.format}</span>
          {isActive&&<div style={{marginTop:12,color:"#a9d3c8",fontSize:10,display:"flex",alignItems:"center",gap:5}}><CheckCircle2 size={13}/> Dipilih</div>}
        </button>})}
      </div>
      <section className="youtube-publications-panel" style={{marginTop:18}}>
        <div className="card-heading"><div><span className="eyebrow">SERIES {active.number}</span><h2 style={{marginTop:6}}>{active.title}</h2><p>{active.description}</p></div><Sparkles size={22} color="#a9d3c8"/></div>
        <div style={{padding:16,border:"1px solid #344b46",borderRadius:9,background:"#14201f",marginTop:14}}>
          <span className="eyebrow">CONTOH HOOK BAHASA INGGRIS</span><p style={{fontSize:17,fontWeight:700,lineHeight:1.4,margin:"9px 0 0",color:"#e0eee9"}}>{active.hook}</p>
        </div>
      </section>
      <section className="youtube-publications-panel" style={{marginTop:18}}>
        <div className="card-heading"><div><span className="eyebrow">LANGKAH 01 / IMPOR VISUAL FLOW</span><h2 style={{marginTop:6}}>Masukkan video ke KBMusik</h2><p>Unduh hasil Flow, lalu pilih file di sini. KBMusik akan menyimpannya ke folder YouTube di Google Drive.</p></div><UploadCloud size={23} color="#a9d3c8"/></div>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(220px,1fr))",gap:12,marginTop:16}}>
          {activeScenes.map(scene=><div key={scene.key} style={{border:"1px solid var(--line)",borderRadius:10,padding:14}}>
            <span className="eyebrow">PILIHAN {scene.key}</span><h3 style={{margin:"7px 0 4px",fontSize:15}}>{scene.title}</h3><p style={{fontSize:11,color:"var(--muted)",margin:"0 0 12px"}}>{scene.hint}</p>
            <input ref={el=>{refs.current[scene.key]=el;}} type="file" accept="video/*" hidden onChange={e=>setFiles(prev=>({...prev,[scene.key]:e.target.files?.[0]||null}))}/>
            <button type="button" className="secondary" disabled={busy} onClick={()=>refs.current[scene.key]?.click()} style={{display:"inline-flex",alignItems:"center",gap:7}}><UploadCloud size={14}/>{files[scene.key]?"Ganti file":"Pilih video Flow"}</button>
            <p style={{fontSize:11,margin:"9px 0 0",color:uploaded[scene.key]?"#a9d3c8":"var(--muted)"}}>{uploaded[scene.key]?"✓ Tersimpan: "+uploaded[scene.key].name:files[scene.key]?files[scene.key]!.name:"Belum ada file dipilih"}</p>
            {files[scene.key]&&<small style={{color:"var(--muted)"}}>{formatSize(files[scene.key]!.size)}</small>}
          </div>)}
        </div>
        <div style={{marginTop:16,border:"1px solid var(--line)",borderRadius:10,padding:14}}>
          <span className="eyebrow">LANGKAH 02 / MUSIK LATAR</span>
          <h3 style={{fontSize:15,margin:"7px 0 5px"}}>Pilih musik untuk Shorts</h3>
          <p style={{fontSize:11,color:"var(--muted)",margin:"0 0 12px"}}>KBMusik menganalisis energi dan perubahan beat, lalu memilih bagian paling kuat sepanjang 22 detik.</p>
          <select value={selectedMusicId} onChange={e=>{const id=e.target.value;setSelectedMusicId(id);const asset=musicAssets.find(item=>item.storage_path===id);const saved=asset?.metadata?.audio_analysis as AudioAnalysis|undefined;setMusicAnalysis(saved??null);}} disabled={busy||musicLoading||musicAssets.length===0} style={{width:"100%",maxWidth:520,padding:"10px 12px",borderRadius:8,border:"1px solid var(--line)",background:"var(--surface)",color:"var(--text)"}}>
            {musicLoading ? <option value="">Memuat koleksi musik…</option> : musicAssets.length===0 ? <option value="">Belum ada musik di koleksi audio</option> : musicAssets.map(asset=><option key={asset.id} value={asset.storage_path}>{asset.name}</option>)}
          </select>
          <div style={{display:"flex",flexWrap:"wrap",alignItems:"center",gap:9,marginTop:12}}>
            <input ref={musicInputRef} type="file" accept="audio/mpeg,audio/mp3,audio/wav,audio/mp4,audio/aac,audio/ogg,.mp3,.wav,.m4a,.aac,.ogg" hidden onChange={e=>setMusicFile(e.target.files?.[0]||null)}/>
            <button type="button" className="secondary" disabled={busy||musicUploading} onClick={()=>musicInputRef.current?.click()} style={{display:"inline-flex",alignItems:"center",gap:7}}><UploadCloud size={14}/>Pilih musik Suno</button>
            <span style={{fontSize:11,color:"var(--muted)"}}>{musicFile ? musicFile.name : "MP3 / WAV / M4A · Analisis file maks. 80 MB"}</span>
            <button type="button" className="primary" disabled={!musicFile||musicUploading||busy} onClick={uploadMusicFile} style={{display:"inline-flex",alignItems:"center",gap:7}}>{musicUploading?<><LoaderCircle size={14} className="spin"/> Mengunggah musik…</>: "Upload musik"}</button>
          </div>
          {musicAnalysis&&<div style={{marginTop:12,padding:12,border:"1px solid #344b46",borderRadius:8,background:"#14201f",fontSize:11,color:"#dcebe5"}}><b>Analisis musik selesai</b><p style={{margin:"6px 0 0"}}>Durasi: {musicAnalysis.duration}s · Potongan terpilih: {musicAnalysis.startSeconds}s–{(musicAnalysis.startSeconds+musicAnalysis.windowSeconds).toFixed(1)}s ({musicAnalysis.windowSeconds}s)</p><p style={{margin:"5px 0 0",color:"#a9d3c8"}}>{musicAnalysis.reason}</p></div>}
          {!musicLoading&&musicAssets.length===0&&<p style={{fontSize:11,color:"var(--muted)",margin:"8px 0 0"}}>Belum ada musik di koleksi. Pilih musik Suno di atas lalu upload langsung dari perangkatmu.</p>}
        </div>
        {busy&&<div style={{marginTop:16}}><div style={{display:"flex",justifyContent:"space-between",fontSize:12,marginBottom:7}}><span>Mengunggah ke Google Drive</span><span>{progress}%</span></div><div style={{height:7,background:"#333",borderRadius:20,overflow:"hidden"}}><div style={{height:"100%",width:progress+"%",background:"#83b6a2",transition:"width .2s"}}/></div></div>}
        {status&&<div className={"studio-feedback "+(status.type==="error"?"error":"success")} style={{marginTop:15}}>{status.type==="error"?<AlertCircle size={16}/>:status.type==="success"?<CheckCircle2 size={16}/>:<LoaderCircle size={16} className="spin"/>}<span>{status.text}</span></div>}
        {currentJob&&<div style={{marginTop:14,padding:14,border:"1px solid var(--line)",borderRadius:9}}>
          <div style={{display:"flex",justifyContent:"space-between",gap:10,alignItems:"center"}}><b style={{fontSize:12}}>Status render Shorts</b><span style={{fontSize:11,color:"var(--muted)"}}>{currentJob.status==="queued"?"Menunggu worker":currentJob.status==="processing"?"Sedang dirender":currentJob.status==="completed"?"Selesai":currentJob.status==="failed"?"Gagal":currentJob.status}</span></div>
          <div style={{height:7,background:"#333",borderRadius:20,overflow:"hidden",marginTop:10}}><div style={{height:"100%",width:currentJob.progress+"%",background:"#83b6a2"}}/></div>
          <p style={{fontSize:11,color:"var(--muted)",margin:"7px 0 0"}}>{currentJob.progress}% · ID {currentJob.id}</p>
          {currentJob.output_drive_id&&<a href={"https://drive.google.com/file/d/"+currentJob.output_drive_id+"/view"} target="_blank" rel="noreferrer" style={{display:"inline-block",marginTop:10,color:"#a9d3c8"}}>Buka hasil Shorts di Google Drive ↗</a>}
        </div>}
        <div className="panel-footer" style={{marginTop:16}}><span>{selected === "transform" ? "Wajib video BEFORE, TRANSFORMATION, AFTER dan satu musik latar." : "Wajib tiga video A, B, C dan satu musik latar."} Audio otomatis digabungkan ke hasil Shorts.</span><button type="button" className="primary" disabled={busy||musicLoading||musicUploading||!selectedMusicId||!activeScenes.every(scene => files[scene.key] || uploaded[scene.key])} onClick={importFlowVideos}>{busy?<><LoaderCircle size={15} className="spin"/> Mengimpor…</>:<><UploadCloud size={15}/> Impor ke KBMusik</>}</button></div>
      </section>
    </main>
  );
}
