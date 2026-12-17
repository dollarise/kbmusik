"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AudioWaveform, ArrowLeft, Loader2, UserPlus, CheckCircle2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export default function AdminUsersPage() {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [ready, setReady] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [createdEmail, setCreatedEmail] = useState("");

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      const user = data.session?.user;
      if (!user) { router.replace("/login"); return; }
      const allowed = user.email?.toLowerCase() === "edi@kbmusik.com" && user.app_metadata?.role === "super_admin";
      if (!allowed) { router.replace("/dashboard"); return; }
      setReady(true);
    });
    return () => { active = false; };
  }, [router, supabase]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setCreatedEmail("");
    const { data, error: invokeError } = await supabase.functions.invoke("admin-create-user", {
      body: { display_name: displayName.trim(), email: email.trim(), password },
    });
    if (invokeError) {
      const details = data && typeof data === "object" && "error" in data ? String(data.error) : invokeError.message;
      setError(details);
    } else if (data?.error) {
      setError(String(data.error));
    } else {
      setCreatedEmail(String(data?.user?.email ?? email.trim()));
      setDisplayName("");
      setEmail("");
      setPassword("");
    }
    setBusy(false);
  }

  if (!ready) return <main className="login-page"><Loader2 className="spin" size={22}/></main>;

  return (
    <main className="login-page">
      <section className="login-card">
        <a className="login-back" href="/dashboard"><ArrowLeft size={13}/> Kembali ke Dashboard</a>
        <div className="login-brand"><span><AudioWaveform size={22}/></span><b>KBMusik<small>SUPER ADMIN</small></b></div>
        <span className="eyebrow">ACCOUNT MANAGEMENT</span>
        <h1>Buat Akun Workspace</h1>
        <p>Buat akun anggota workspace. Akun baru mendapat akses standar, bukan Super Admin.</p>
        {createdEmail && <div className="login-success"><CheckCircle2 size={18}/><b>Akun berhasil dibuat</b><span>{createdEmail} sekarang dapat masuk menggunakan password yang ditetapkan.</span></div>}
        {error && <div className="feedback error">{error}</div>}
        <form onSubmit={submit}>
          <label>Nama anggota<input value={displayName} onChange={e => setDisplayName(e.target.value)} placeholder="Nama anggota" maxLength={80}/></label>
          <label>Email<input type="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="anggota@email.com" autoComplete="off"/></label>
          <label>Password awal<input type="password" required minLength={12} value={password} onChange={e => setPassword(e.target.value)} placeholder="Minimal 12 karakter" autoComplete="new-password"/></label>
          <button className="login-submit" type="submit" disabled={busy}>{busy ? <Loader2 className="spin" size={16}/> : <UserPlus size={16}/>} Buat Akun</button>
        </form>
      </section>
    </main>
  );
}
