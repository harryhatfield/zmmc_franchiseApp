import Image from "next/image";

/** The gold roundel (registered), for dark backgrounds. */
export function Roundel({ className = "h-11 w-auto" }: { className?: string }) {
  return (
    <Image
      src="/brand/roundel-gold.png"
      alt="The Zero Miles Meat Company®"
      width={39}
      height={44}
      priority
      className={`shrink-0 ${className}`}
    />
  );
}

/** The registered word mark in the brand serif. */
export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`font-serif font-semibold tracking-wide text-gold ${className}`}>
      The Zero Miles Meat Company<sup className="ml-0.5 align-super text-[0.55em]">®</sup>
    </span>
  );
}

/** The horizontal lockup (roundel and name), for the sign-in pages. */
export function Lockup() {
  return (
    <Image
      src="/brand/lockup-gold.png"
      alt="The Zero Miles Meat Company®"
      width={313}
      height={120}
      priority
      className="mx-auto h-auto w-64 sm:w-80"
    />
  );
}
