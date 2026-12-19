"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import {
  AudioWaveform, Clapperboard, Film, Gauge, FolderOpen, Youtube,
  RadioTower, Settings2, LogIn, LogOut
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";

const navigation = [
  { label: "YouTube Video", href: "/", icon: AudioWaveform },
  { label: "YouTube Shorts", href: "/youtube-shorts", icon: Clapperboard },
  { label: "Short Jadi", href: "/shorts-jadi", icon: Film },
  { label: "Antrean Render", href: "/antrean-render", icon: Gauge },
  { label: "Tes Video", href: "/tes-video", icon: Film },
  { label: "Video Jadi", href: "/video-jadi", icon: FolderOpen },
  { label: "Publikasi YouTube", href: "/youtube", icon: Youtube },
  { label: "Live", href: "https://live.kbmusik.web.id/", icon: RadioTower, external: true },
  { label: "Pengaturan", href: "/pengaturan", icon: Settings2 },
];

export default function WorkspaceFrame({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const supabase = useMemo(() => createClient(), []);
  const [email, setEmail] = useState("");

  useEffect(() => {
    let alive = true;
    supabase.auth.getUser().then(({ data }) => {
      if (alive) setEmail(data.user?.email ?? "");
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (alive) setEmail(session?.user.email ?? "");
    });
    return () => { alive = false; data.subscription.unsubscribe(); };
  }, [supabase]);

  if (pathname === "/" || pathname === "/login") return <>{children}</>;

  const current = navigation.find(item => item.href === pathname);
  async function logout() {
    await supabase.auth.signOut();
    window.location.assign("/login");
  }

  return (
    <div className="shell">
      <aside className="sidebar">
        <a className="brand brand-link" href="/">
          <span className="brand-mark brand-logo-mark"><img src="/kbmusik-symbol.svg" alt="KBMusik logo"/></span>
          <span>KBMusik<small>INSTRUMEN</small></span>
        </a>
        <div className="workspace-label">WORKSPACE</div>
        <nav>
          {navigation.map(({ label, href, icon: Icon, external }) => (
            <a key={label} href={href} className={pathname === href ? "nav-item active" : "nav-item"}
              aria-current={pathname === href ? "page" : undefined}
              target={external ? "_blank" : undefined} rel={external ? "noreferrer" : undefined}>
              <Icon size={18}/>{label}
            </a>
          ))}
        </nav>
        <div className="sidebar-bottom"><span className="status-dot"/> Sistem siap digunakan <span className="version">v0.2</span></div>
      </aside>
      <section className="main-area">
        <header className="topbar">
          <div><span className="eyebrow">AMBIENT PRODUCTION</span><h1>{current?.label ?? "Studio"}</h1></div>
          <div className="top-actions">
            {email ? <><span className="cloud-state">{email}</span><button className="home-login-link" onClick={logout}><LogOut size={15}/> Keluar</button></> : <a href="/login" className="home-login-link"><LogIn size={15}/> Masuk</a>}
            <div className="avatar">{email ? email.charAt(0).toUpperCase() : "K"}</div>
          </div>
        </header>
        <div className="workspace-page-content">{children}</div>
      </section>
    </div>
  );
}
