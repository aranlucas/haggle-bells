import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Haggle Bells",
  description: "Phones shops for quotes, checks the fine print and bargains with the truth.",
  robots: { index: false },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#f2b521" };

export default function Layout({ children }: { readonly children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Chango&family=Fredoka:wght@400;600&display=swap" />
      </head>
      <body>{children}</body>
    </html>
  );
}
