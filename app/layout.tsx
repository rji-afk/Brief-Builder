import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Creative Brief Builder — Xero",
  description:
    "An AI-powered creative brief builder for the Xero marketing team.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="h-full">
      <body className="h-full antialiased">{children}</body>
    </html>
  );
}
