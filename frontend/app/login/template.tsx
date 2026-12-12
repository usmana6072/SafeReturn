// Short opacity-only entrance for public routes (no exit delay, no movement; see .page-enter in motion.css).
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="page-enter">{children}</div>;
}
