import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Big_Shoulders, Geist, Geist_Mono } from "next/font/google";
import { Nav } from "./nav";
import "./globals.css";

const display = Big_Shoulders({ subsets: ["latin"], display: "swap", variable: "--font-display", weight: "variable", axes: ["opsz"] });
const sans = Geist({ subsets: ["latin"], display: "swap", variable: "--font-sans", weight: "variable" });
const mono = Geist_Mono({ subsets: ["latin"], display: "swap", variable: "--font-mono", weight: ["400", "500"] });

export const metadata: Metadata = {
  title: "Gapcast — what your perp really costs to hold",
  description: "Fees plus funding over your hold time, on every exchange listing the perp, before you open it. Data from the CoinMarketCap API.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#0e0f11" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable} ${mono.variable}`}>
      <body>
        <header className="mast">
          <div className="mast-in">
            <div className="mast-top">
              <Link href="/" className="wordmark">
                Gapcast
              </Link>
              <Nav />
            </div>
            <p className="mast-sub">Holding costs for perpetual futures, priced before you open the trade.</p>
          </div>
        </header>
        <main>{children}</main>
        <footer className="colophon">
          <div className="colophon-in">
            <p>
              Figures from the CoinMarketCap API, requested server-side. Funding is shown as if the current rate holds for the whole hold. It will not. This is not financial advice.
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
