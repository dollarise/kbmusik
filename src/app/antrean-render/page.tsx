"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ArrowLeft, RefreshCw, LoaderCircle, CheckCircle2, Clock3, AlertCircle, Download, RotateCcw } from "lucide-react";

type Job = { id:string; title:string; duration_hours:number; status:string; progress:number; error_message:string|null; created_at:string; output_path:string|null };
const labels:Record<string,string>={queued:"Dalam antrean",processing:"Sedang dirender",completed:"Selesai",failed:"Gagal",cancelled:"Dibatalkan"};

export default function AntreanRenderPage(){
 const supabase=useMemo(()=>createClient(),[]);
 const [jobs,setJobs]=useState<Job[]>([]);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState("");
 const [urls,setUrls]=useState<Record<string,string>>({});
 const [retryingId,setRetryingId]=useState<string|null>(null);
 const [dispatchingId,setDispatchingId]=useState<string|null>(null);
 const load=useCallback(async()=>{
  setLoading(true);setError("");
  const {data:{user},error:authError}=await supabase.auth.getUser();
  if(authError||!user){setError("Sesi Studio tidak ditemukan.");setJobs([]);setLoading(false);return;}
  const {data,error:queryError}=await supabase.from("production_jobs").select("id,title,duration_hours,status,progress,error_message,created_at,output_path").eq("user_id",user.id).order("created_at",{ascending:false}).limit(50);
  if(queryError){setError(queryError.message);setJobs([]);}else{
   const rows=(data??[]) as Job[];setJobs(rows);
   const done=rows.filter(j=>j.status==="completed"&&j.output_path);
   const next:Record<string,string>={};
   await Promise.all(done.map(async j=>{
    const {data:driveFile,error:driveError}=await supabase.functions.invoke("drive-storage",{body:{action:"file_info",file_id:j.output_path}});
    if(!driveError&&driveFile?.webViewLink)next[j.id]=driveFile.webViewLink;
   }));
   setUrls(next);
  }
  setLoading(false);
 },[supabase]);
 const startJob=useCallback(async(job:Job)=>{
  if(job.status!=="queued"||dispatchingId)return;
  setDispatchingId(job.id);setError("");
  const {data,error:dispatchError}=await supabase.functions.invoke("dispatch-render",{body:{job_id:job.id}});
  if(dispatchError||!data?.success)setError(data?.error||dispatchError?.message||"Worker gagal dijalankan.");
  else setError("");
  setDispatchingId(null);
  await load();
 },[supabase,dispatchingId,load]);
 const retryJob=useCallback(async(job:Job)=>{
  if(job.status!=="failed"||job.output_path||retryingId)return;
  const {data:{user},error:authError}=await supabase.auth.getUser();
  if(authError||!user){setError("Sesi Studio tidak ditemukan.");return;}
  setRetryingId(job.id);setError("");
  const {error:updateError}=await supabase.from("production_jobs").update({
   status:"queued",progress:0,worker_id:null,started_at:null,finished_at:null,error_message:null,updated_at:new Date().toISOString()
  }).eq("id",job.id).eq("user_id",user.id).eq("status","failed").is("output_path",null);
  if(updateError)setError(updateError.message);
  else {
   const {data:dispatchResult,error:dispatchError}=await supabase.functions.invoke("dispatch-render",{body:{job_id:job.id}});
   if(dispatchError||!dispatchResult?.success)setError(dispatchResult?.error||dispatchError?.message||"Worker gagal dijalankan.");
  }
  setRetryingId(null);
  await load();
 },[supabase,retryingId,load]);
 useEffect(()=>{void load();const timer=window.setInterval(()=>void load(),15000);return()=>window.clearInterval(timer);},[load]);
 return <main style={{maxWidth:1000,margin:"0 auto",padding:"40px 24px",color:"var(--foreground,#f5f5f5)"}}>
  <a href="/" style={{display:"inline-flex",gap:8,alignItems:"center",marginBottom:24,color:"inherit",textDecoration:"none"}}><ArrowLeft size={16}/> Studio</a>
  <header style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:16,marginBottom:28,flexWrap:"wrap"}}>
   <div><div style={{fontSize:11,letterSpacing:2,opacity:.65}}>PRODUCTION / QUEUE</div><h1 style={{fontSize:32,margin:"8px 0"}}>Antrean Render</h1><p style={{opacity:.7,margin:0}}>Status produksi diperbarui otomatis setiap 15 detik.</p></div>
   <button onClick={()=>void load()} disabled={loading} style={{padding:"10px 14px",borderRadius:10,border:"1px solid #555",background:"transparent",color:"inherit",display:"flex",gap:8,alignItems:"center"}}><RefreshCw size={15}/> Muat ulang</button>
  </header>
  {error&&<p style={{padding:14,borderRadius:10,background:"#512b2b"}}>{error}</p>}
  {loading&&!jobs.length?<p><LoaderCircle className="spin" size={18}/> Memuat antrean...</p>:!jobs.length?<section style={{padding:32,border:"1px solid #444",borderRadius:16,textAlign:"center"}}><Clock3 size={28}/><h2>Belum ada produksi</h2><p style={{opacity:.7}}>Produksi yang dibuat dari Studio akan muncul di sini.</p><a href="/" style={{color:"inherit"}}>Buat produksi</a></section>:
   <div style={{display:"grid",gap:14}}>{jobs.map(job=><article key={job.id} style={{padding:20,border:"1px solid #444",borderRadius:14,background:"rgba(255,255,255,.025)"}}>
    <div style={{display:"flex",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}><div><h3 style={{margin:"0 0 6px",fontSize:18}}>{job.title}</h3><div style={{fontSize:13,opacity:.65}}>{job.duration_hours} jam · {new Date(job.created_at).toLocaleString("id-ID")}</div></div>
    <strong style={{fontSize:13,display:"flex",alignItems:"center",gap:7}}>{job.status==="completed"?<CheckCircle2 size={16}/>:job.status==="failed"?<AlertCircle size={16}/>:<Clock3 size={16}/>} {labels[job.status]??job.status}</strong></div>
    <div style={{height:8,background:"#333",borderRadius:20,overflow:"hidden",marginTop:18}}><div style={{height:"100%",width:`${job.progress}%`,background:job.status==="failed"?"#d66":"#83b6a2",transition:"width .3s"}}/></div>
    <div style={{display:"flex",justifyContent:"space-between",gap:12,fontSize:12,opacity:.7,marginTop:7}}><span>{job.status==="queued"?"Menunggu render sebelumnya selesai, lalu jeda 30 detik sebelum dimulai":job.status==="processing"?"Render sedang berjalan":"Status render"}</span><span>{job.progress}%</span></div>
    {job.error_message&&<p style={{color:"#ff9a9a",fontSize:13,marginBottom:0}}>{job.error_message}</p>}
    {job.status==="queued"&&<button onClick={()=>void startJob(job)} disabled={dispatchingId!==null} style={{display:"inline-flex",gap:8,alignItems:"center",marginTop:14,padding:"9px 12px",borderRadius:9,border:"1px solid #777",background:"transparent",color:"inherit",cursor:"pointer"}}><RefreshCw size={14}/>{dispatchingId===job.id?"Menjalankan worker...":"Jalankan render sekarang"}</button>}
    {job.status==="failed"&&!job.output_path&&<button onClick={()=>void retryJob(job)} disabled={retryingId!==null} style={{display:"inline-flex",gap:8,alignItems:"center",marginTop:14,padding:"9px 12px",borderRadius:9,border:"1px solid #777",background:"transparent",color:"inherit",cursor:"pointer"}}><RotateCcw size={14}/>{retryingId===job.id?"Memasukkan ulang...":"Coba render ulang"}</button>}
    {urls[job.id]&&<a href={urls[job.id]} target="_blank" rel="noreferrer" style={{display:"inline-flex",gap:8,alignItems:"center",marginTop:14,color:"inherit"}}><Download size={15}/> Buka hasil MP4</a>}
   </article>)}</div>}
 </main>;
}
