"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { AudioWaveform, Clapperboard, FolderOpen, LogOut, Youtube, ShieldCheck, LayoutDashboard } from "lucide-react";

export default function DashboardPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("user");
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(({ data, error }) => {
      if (error || !data.user) {
        router.replace("/login");
        return;
      }
      setEmail(data.user.email ?? "");
      setRole(String(data.user.app_metadata?.role ?? "user"));
      setChecking(false);
    });
  }, [router]);

  async function logout() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.replace("/login");
  }

  if (checking) return <main className="dashboard-page"><p>Memeriksa sesi akun...</p></main>;

  return <main className="dashboard-page">
    <header className="dashboard-top">
      <div className="brand"><span className="brand-mark"><AudioWaveform size={21}/></span><span>kbmusik<small>AMBIENT STUDIO</small></span></div>
      <button className="dashboard-logout" onClick={logout}><LogOut size={16}/> Keluar</button>
    </header>
    <section className="dashboard-content">
      <div className="dashboard-welcome">
        <span className="eyebrow">PRIVATE WORKSPACE</span>
        <h1>Dashboard</h1>
        <p>Selamat datang, {email}</p>
        <span className="dashboard-role">{role === "super_admin" ? <ShieldCheck size={14}/> : null}{role === "super_admin" ? "Super Admin" : "Pengguna"}</span>
      </div>
      <h2>Menu utama</h2>
      <div className="dashboard-menu">
        <a href="/"><span><AudioWaveform size={22}/></span><b>Studio Produksi</b><small>Buat dan kelola produksi video ambient.</small></a>
        <a href="/video-jadi"><span><FolderOpen size={22}/></span><b>Video Jadi</b><small>Lihat hasil render dan kelola thumbnail.</small></a>
        <a href="/youtube"><span><Youtube size={22}/></span><b>Publikasi YouTube</b><small>Hubungkan channel YouTube.</small></a>
      </div>
    </section>
  </main>;
}
