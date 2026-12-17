"use client";

import { FormEvent, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AudioWaveform, Loader2, Mail } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export default function LoginPage() {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const { error: authError } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: window.location.origin + "/video-jadi" },
    });
    if (authError) setError(authError.message);
    else setSent(true);
    setBusy(false);
  }

  return <main className="login-page"><section className="login-card">
    <div className="login-brand"><span><AudioWaveform size={22}/></span><b>kbmusik<small>AMBIENT STUDIO</small></b></div>
    <span className="eyebrow">PRIVATE WORKSPACE</span><h1>Masuk ke workspace</h1>
    <p>Gunakan email untuk menerima tautan masuk yang aman.</p>
    {sent ? <div className="login-success"><Mail size={22}/><b>Tautan masuk sudah dikirim</b><span>Periksa inbox {email}. Klik tautan dari Supabase untuk melanjutkan.</span></div> :
      <form onSubmit={submit}><label>Email<input type="email" required autoComplete="email" placeholder="nama@email.com" value={email} onChange={(event) => setEmail(event.target.value)}/></label>
        {error && <div className="feedback error">{error}</div>}
        <button className="login-submit" type="submit" disabled={busy}>{busy ? <Loader2 className="spin" size={16}/> : <Mail size={16}/>} Kirim tautan masuk</button>
      </form>}
    <a className="login-back" href="/">Kembali ke Studio</a>
  </section></main>;
}
