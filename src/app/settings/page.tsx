"use client";

import { useEffect } from "react";

export default function SettingsAliasPage() {
  useEffect(() => {
    window.location.replace("/pengaturan");
  }, []);

  return (
    <main className="video-page" style={{ minHeight: "60vh", display: "grid", placeItems: "center" }}>
      <p>Membuka Pengaturan... <a href="/pengaturan">Klik di sini jika tidak berpindah otomatis.</a></p>
    </main>
  );
}
