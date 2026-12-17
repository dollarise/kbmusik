import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "kbmusik — Ambient Studio",
  description: "Create, render, and publish long-form ambient videos.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="id"><body>{children}</body></html>;
}
