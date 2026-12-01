/** Re-mounts on every navigation, so each page slides in softly. */
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="page-enter">{children}</div>;
}
