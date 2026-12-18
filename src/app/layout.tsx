import type { Metadata } from "next";
import "./globals.css";
import { ResearchProvider } from "@/lib/store/research-store";
import { AppShell } from "@/components/layout/AppShell";

export const metadata: Metadata = {
  title: "ResearchPilot — Market Research & Data Intelligence",
  description:
    "AI-ready market research, structured database extraction, and auditable source-verification platform.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-[#060a13] text-slate-100 antialiased">
        <ResearchProvider>
          <AppShell>{children}</AppShell>
        </ResearchProvider>
      </body>
    </html>
  );
}
