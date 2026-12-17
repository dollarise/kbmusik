"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { AudioWaveform, Loader2, LockKeyhole } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export default function LoginPage() {
  const supabase = useMemo(() => createClient(), []);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active && data.session) window.location.replace("/dashboard");
    });
    return () => { active = false; };
  }, [supabase]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const { error: authError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (authError) setError(authError.message);
    else window.location.assign("/dashboard");
    setBusy(false);
  }

  return <main className="login-page"><section className="login-card">
    <div className="login-brand"><span><AudioWaveform size={22}/></span><b>KBMusik<small>INSTRUMEN</small></b></div>
    <span className="eyebrow">PRIVATE WORKSPACE</span><h1>Masuk ke workspace</h1>
    <p>Masuk menggunakan email dan password akun KBMusik.</p>
    <form onSubmit={submit}><label>Email<input type="email" required autoComplete="username" placeholder="nama@email.com" value={email} onChange={(event) => setEmail(event.target.value)}/></label>
      <label>Password<input type="password" required autoComplete="current-password" placeholder="Masukkan password" value={password} onChange={(event) => setPassword(event.target.value)}/></label>
      {error && <div className="feedback error">{error}</div>}
      <button className="login-submit" type="submit" disabled={busy}>{busy ? <Loader2 className="spin" size={16}/> : <LockKeyhole size={16}/>} Masuk</button>
    </form>
  </section></main>;
}
