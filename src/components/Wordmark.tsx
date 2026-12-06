export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`font-serif font-semibold tracking-wide text-gold ${className}`}>
      The Zero Miles Meat Company
    </span>
  );
}
