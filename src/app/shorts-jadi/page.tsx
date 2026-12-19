"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Clapperboard, ExternalLink, LoaderCircle, Play, RefreshCw, Video, X, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type ShortJob = {
  id: string; title: string; status: string; progress: number;
  output_drive_id: string | null; error_message: string | null;
  created_at: string; finished_at: string | null;
};

export default function ShortsJadiPage() {
  const supabase = useMemo(() => createClient(), []);
  const [jobs, setJobs] = useState<ShortJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [playingJobId, setPlayingJobId] = useState<string | null>(null);
  const [deletingJobId, setDeletingJobId] = useState<string | null>(null);

  const loadJobs = useCallback(async () => {
    setError("");
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) {
      setJobs([]); setLoading(false);
      setError("Silakan masuk terlebih dahulu untuk melihat Short Jadi.");
      return;
    }
    const { data, error: queryError } = await supabase.from("shorts_jobs")
      .select("id,title,status,progress,output_drive_id,error_message,created_at,finished_at")
      .eq("user_id", auth.user.id).order("created_at", { ascending: false });
    if (queryError) { setError("Daftar Shorts gagal dimuat: " + queryError.message); setJobs([]); }
    else setJobs((data ?? []) as ShortJob[]);
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    void loadJobs();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadJobs();
    }, 10000);
    return () => window.clearInterval(timer);
  }, [loadJobs]);

  const deleteShort = async (job: ShortJob) => {
    if (!window.confirm("Hapus Short \"" + (job.title || "YouTube Shorts") + "\" dari daftar dan pindahkan file-nya ke Sampah Google Drive?")) return;
    setDeletingJobId(job.id);
    setError("");
    const { data, error: deleteError } = await supabase.functions.invoke("drive-storage", {
      body: { action: "delete_short_output", job_id: job.id },
    });
    if (deleteError || data?.error) {
      setError("Short gagal dihapus: " + (data?.error || deleteError?.message || "Terjadi kesalahan."));
    } else {
      setJobs(current => current.filter(item => item.id !== job.id));
      if (playingJobId === job.id) setPlayingJobId(null);
    }
    setDeletingJobId(null);
  };

  const dateLabel = (value: string) => new Date(value).toLocaleString("id-ID", {
    dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta",
  });
  const statusLabel = (status: string) => status === "queued" ? "Menunggu worker" :
    status === "processing" ? "Sedang dirender" : status === "completed" ? "Selesai" :
    status === "failed" ? "Gagal" : status;

  return (
    <main className="video-page">
      <header className="video-header">
        <div className="video-header-title">
          <span className="eyebrow">STILLORA AMBIENT / SHORT-FORM</span>
          <h1>Short Jadi</h1>
          <p>Daftar hasil render YouTube Shorts yang tersimpan di Google Drive.</p>
        </div>
      </header>
      <section className="youtube-publications-panel">
        <div className="card-heading">
          <div><span className="eyebrow">ARSIP SHORTS</span><h2 style={{marginTop:6}}>Hasil produksi Shorts</h2>
            <p>Daftar diperbarui otomatis setiap 10 detik. Hanya pekerjaan akun yang sedang masuk yang ditampilkan.</p></div>
          <button type="button" className="secondary" onClick={() => { setLoading(true); void loadJobs(); }} disabled={loading}>
            {loading ? <LoaderCircle size={14} className="spin"/> : <RefreshCw size={14}/>} Muat ulang
          </button>
        </div>
        {error && <div className="studio-feedback error" style={{marginTop:16}}>{error}</div>}
        {loading && jobs.length === 0 ? (
          <div style={{padding:28,textAlign:"center",color:"var(--muted)"}}><LoaderCircle className="spin" size={20}/> Memuat daftar Shorts…</div>
        ) : jobs.length === 0 && !error ? (
          <div style={{padding:32,textAlign:"center",color:"var(--muted)"}}>
            <Clapperboard size={30} style={{margin:"0 auto 10px"}}/>
            <b style={{display:"block",color:"var(--text)"}}>Belum ada Short Jadi</b>
            <p style={{fontSize:12}}>Shorts yang selesai dirender akan muncul di halaman ini.</p>
            <a href="/youtube-shorts" className="secondary" style={{display:"inline-flex",marginTop:8}}>Buat YouTube Shorts</a>
          </div>
        ) : (
          <div style={{display:"grid",gap:12,marginTop:18}}>
            {jobs.map(job => (
              <article key={job.id} style={{border:"1px solid var(--line)",borderRadius:10,padding:15,display:"grid",gap:10}}>
                <div style={{display:"flex",justifyContent:"space-between",gap:12,alignItems:"flex-start",flexWrap:"wrap"}}>
                  <div style={{display:"flex",gap:10,alignItems:"center"}}>
                    <div className="youtube-connect-icon" style={{width:40,height:40,margin:0,flexShrink:0}}><Video size={19}/></div>
                    <div><b style={{fontSize:14}}>{job.title || "YouTube Shorts"}</b><p style={{fontSize:11,color:"var(--muted)",margin:"4px 0 0"}}>{dateLabel(job.created_at)}</p></div>
                  </div>
                  <span className="step-tag">{statusLabel(job.status)}</span>
                </div>
                <div style={{height:7,background:"var(--line)",borderRadius:20,overflow:"hidden"}}>
                  <div style={{height:"100%",width:Math.max(0,Math.min(100,job.progress || 0))+"%",background:job.status==="failed"?"#c66":"#83b6a2"}}/>
                </div>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,flexWrap:"wrap"}}>
                  <span style={{fontSize:11,color:"var(--muted)"}}>{job.progress || 0}% · {job.finished_at ? "Selesai " + dateLabel(job.finished_at) : statusLabel(job.status)}</span>
                  {job.status === "completed" && job.output_drive_id && (
                    <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
                      <button type="button" className="secondary" onClick={() => setPlayingJobId(playingJobId === job.id ? null : job.id)} style={{display:"inline-flex",alignItems:"center",gap:7}}>
                        {playingJobId === job.id ? <X size={13}/> : <Play size={13}/>}
                        {playingJobId === job.id ? "Tutup pemutar" : "Tonton di sini"}
                      </button>
                      <a href={"https://drive.google.com/file/d/"+job.output_drive_id+"/view"} target="_blank" rel="noreferrer" className="secondary" style={{display:"inline-flex",alignItems:"center",gap:7}}>Buka Google Drive <ExternalLink size={13}/></a>
                    </div>
                  )}
                </div>
                {job.status === "completed" && job.output_drive_id && playingJobId === job.id && (
                  <div style={{width:"100%",aspectRatio:"9 / 16",maxWidth:360,margin:"4px auto 0",background:"#000",borderRadius:10,overflow:"hidden"}}>
                    <iframe
                      src={"https://drive.google.com/file/d/"+job.output_drive_id+"/preview"}
                      title={"Pemutar video "+(job.title || "YouTube Shorts")}
                      allow="autoplay; fullscreen"
                      allowFullScreen
                      style={{width:"100%",height:"100%",border:0}}
                    />
                  </div>
                )}
                <div style={{display:"flex",justifyContent:"flex-end"}}>
                  <button type="button" className="secondary" onClick={() => void deleteShort(job)}
                    disabled={deletingJobId === job.id || job.status === "processing" || job.status === "queued"}
                    style={{display:"inline-flex",alignItems:"center",gap:7,color:"#d97777"}}>
                    {deletingJobId === job.id ? <LoaderCircle size={13} className="spin"/> : <Trash2 size={13}/>}
                    {deletingJobId === job.id ? "Menghapus…" : "Hapus Short"}
                  </button>
                </div>
                {job.status === "failed" && job.error_message && <p style={{fontSize:12,color:"#e59a9a",margin:0}}>{job.error_message}</p>}
              </article>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
