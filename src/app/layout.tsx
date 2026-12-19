import type { Metadata } from "next";
import "./globals.css";
import WorkspaceFrame from "@/components/workspace-frame";

export const metadata: Metadata = {
  title: "KBMusik",
  description: "Create, render, and publish ambient videos.",
  icons: { icon: "/favicon.svg", shortcut: "/favicon.svg", apple: "/favicon.svg" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="id"><body><WorkspaceFrame>{children}</WorkspaceFrame></body></html>;
}
