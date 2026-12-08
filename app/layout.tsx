import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { IBM_Plex_Mono, Source_Sans_3, Source_Serif_4 } from "next/font/google";
import { Nav } from "./nav";
import "./globals.css";

const serif = Source_Serif_4({ subsets: ["latin"], display: "swap", variable: "--font-serif", weight: ["400", "500", "600"] });
const sans = Source_Sans_3({ subsets: ["latin"], display: "swap", variable: "--font-sans", weight: ["400", "500", "600"] });
const mono = IBM_Plex_Mono({ subsets: ["latin"], display: "swap", variable: "--font-mono", weight: ["400", "500"] });

export const metadata: Metadata = {
  title: "Gapcast — what your perp really costs to hold",
  description: "Fees plus funding over your hold time, on every exchange listing the perp, before you open it. Data from the CoinMarketCap API.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#111111" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${serif.variable} ${sans.variable} ${mono.variable}`}>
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
