import type { Metadata } from "next";
import { Anton } from "next/font/google";
import Link from "next/link";
import { DISCOVERY } from "@/lib/discovery";
import { bookBase } from "@/server/discovery/urls";
import "./book.css";

const anton = Anton({ subsets: ["latin"], weight: "400", variable: "--font-anton", display: "swap" });

export const metadata: Metadata = {
  title: { absolute: "Book a Discovery Day | The Zero Miles Meat Company" },
  description: "See a working Zero Miles hub before you commit. Book a Saturday Discovery Day at Hampton Estate, Surrey.",
  // Not indexed until launch (spec section 13).
  robots: { index: false, follow: false },
};

export default async function BookLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const base = await bookBase();
  return (
    <div className={`dd ${anton.variable}`}>
      <header>
        <div className="wrap top">
          <Link href={base || "/"} aria-label="Discovery Days home">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/discovery/lockup.png" alt="The Zero Miles Meat Company" width={120} height={46} />
          </Link>
          <a className="cta" href={base ? `${base}#choose` : "/#choose"}>
            Book a place
          </a>
        </div>
      </header>
      {children}
      <footer>
        <div className="wrap">
          <span>The Zero Miles Meat Company</span>
          <span>
            <a href={DISCOVERY.privacyUrl}>Privacy notice</a> · <a href={`mailto:${DISCOVERY.contact}`}>{DISCOVERY.contact}</a>
          </span>
        </div>
      </footer>
    </div>
  );
}
