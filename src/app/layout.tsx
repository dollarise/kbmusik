import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Live-KBMusik",
  description: "Create, render, and publish long-form ambient videos.",
  icons: { icon: "/favicon.svg", shortcut: "/favicon.svg", apple: "/favicon.svg" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="id"><body>{children}</body></html>;
}
