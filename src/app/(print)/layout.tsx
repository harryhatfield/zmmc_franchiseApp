/** Printable pages: no app header or navigation. */
export default function PrintLayout({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto max-w-3xl bg-white p-6 text-ink print:p-0">{children}</main>;
}
