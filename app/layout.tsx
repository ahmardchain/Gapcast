import type { Metadata, Viewport } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Gapcast — what your perp really costs to hold",
  description: "Fees plus funding over your hold time, on every exchange listing the perp, before you open it. Data from the CoinMarketCap API.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#0b0d10" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="top">
          <Link href="/" className="brand">
            gap<span>cast</span>
          </Link>
          <nav>
            <Link href="/">Calculator</Link>
            <Link href="/findings">Findings</Link>
            <Link href="/receipts">Receipts</Link>
          </nav>
        </header>
        <main>{children}</main>
        <footer className="foot">
          Data: CoinMarketCap API (derivatives, exchanges, liquidations), called server-side. Funding assumes the current rate holds for your whole hold time — it won&apos;t exactly.
          Not financial advice.
        </footer>
      </body>
    </html>
  );
}
