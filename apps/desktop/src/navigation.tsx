export function Navigation({ library }: { library: boolean }) {
  return (
    <nav className="workspace-nav" aria-label="KnitOS views">
      <a href="#tasks" aria-current={library ? undefined : 'page'}>Tasks</a>
      <a href="#library" aria-current={library ? 'page' : undefined}>Library</a>
    </nav>
  );
}
