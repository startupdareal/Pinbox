import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

// Self-hosted by next/font at build time: no request to Google Fonts from the browser.
const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  // Each page sets its own title: "Contatos · Pinbox".
  title: { default: "Pinbox", template: "%s · Pinbox" },
  description: "Seu Gmail, resumido em post-its.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" className={inter.variable}>
      <body>{children}</body>
    </html>
  );
}
