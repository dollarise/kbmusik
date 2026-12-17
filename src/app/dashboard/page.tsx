"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AudioWaveform, FolderOpen, Youtube, LogOut, Loader2, ArrowUpRight, ShieldCheck, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export default function DashboardPage() {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [email, setEmail] = useState("");
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      if (!data.session) {
        router.replace("/login");
        return;
      }
      setEmail(data.session.user.email ?? "");
      setIsSuperAdmin(data.session.user.email?.toLowerCase() === "edi@kbmusik.com" && data.session.user.app_metadata?.role === "super_admin");
      setChecking(false);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      if (!session) router.replace("/login");
      else {
        setEmail(session.user.email ?? "");
        setIsSuperAdmin(session.user.email?.toLowerCase() === "edi@kbmusik.com" && session.user.app_metadata?.role === "super_admin");
      }
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [router, supabase]);

  async function logout() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  if (checking) {
    return <main className="dashboard-page"><div className="dashboard-content"><Loader2 className="spin" size={22}/></div></main>;
  }

  return (
    <main className="dashboard-page">
      <header className="dashboard-top">
        <div className="brand"><span className="brand-mark"><AudioWaveform size={21}/></span><span>KBMusik<small>INSTRUMEN</small></span></div>
        <button className="dashboard-logout" onClick={logout}><LogOut size={15}/> Keluar</button>
      </header>
      <section className="dashboard-content">
        <div className="dashboard-welcome">
          <span className="eyebrow">PRIVATE WORKSPACE</span>
          <h1>Dashboard</h1>
          <p>Selamat datang, {email}. Pilih bagian workspace yang ingin Mas buka.</p>
          <span className="dashboard-role"><ShieldCheck size={13}/> {isSuperAdmin ? "Super Admin · Email terverifikasi" : "Akun Workspace"}</span>
        </div>
        <h2>Workspace KBMusik</h2>
        <div className="dashboard-menu">
          <a href="/">
            <span><AudioWaveform size={21}/></span>
            <b>Studio</b>
            <small>Buat produksi ambient baru, atur durasi, dan masukkan materi ke antrean render.</small>
            <ArrowUpRight size={16}/>
          </a>
          <a href="/video-jadi">
            <span><FolderOpen size={21}/></span>
            <b>Video Jadi</b>
            <small>Lihat hasil render dan siapkan thumbnail untuk video YouTube.</small>
            <ArrowUpRight size={16}/>
          </a>
          <a href="/youtube">
            <span><Youtube size={21}/></span>
            <b>Publikasi YouTube</b>
            <small>Kelola koneksi channel YouTube dan proses publikasi video.</small>
            <ArrowUpRight size={16}/>
          </a>
          {isSuperAdmin && <a href="/admin/users">
            <span><Users size={21}/></span>
            <b>Manajemen Akun</b>
            <small>Buat akun anggota workspace dan atur akses masuk.</small>
            <ArrowUpRight size={16}/>
          </a>}
        </div>
      </section>
    </main>
  );
}
