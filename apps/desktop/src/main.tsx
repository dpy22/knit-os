import { lazy, StrictMode, Suspense, useEffect, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import './tasks.css';
import { Composer } from './tasks/Composer.tsx';
import type { ComposerSelection } from './tasks/Composer.tsx';
import { TaskDesk } from './tasks/TaskDesk.tsx';

const Library = lazy(() => import('./Library.tsx'));

function subscribe(callback: () => void) {
  window.addEventListener('hashchange', callback);
  return () => window.removeEventListener('hashchange', callback);
}

function getLocation() { return window.location.hash; }

function openTask(id?: string) { window.location.hash = id ? `tasks/${id}` : 'tasks'; }

function KnitOS() {
  const location = useSyncExternalStore(subscribe, getLocation);
  const selected = /^#tasks\/([0-9a-f-]{36})$/iu.exec(location)?.[1];
  const [composer, setComposer] = useState<ComposerSelection | null>(null);
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setComposer(current => current ?? {});
      }
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);

  return (
    <>
      {location === '#library' ? (
        <Suspense fallback={<p className="workspace-main" role="status">Opening the library…</p>}>
          <Library compare={sourceIds => setComposer({ sourceIds })} />
        </Suspense>
      ) : <TaskDesk selectedId={selected} open={openTask} compose={parent => setComposer({ parent })} />}
      {composer && <Composer {...composer} close={() => setComposer(null)} created={id => { setComposer(null); openTask(id); }} />}
    </>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Missing KnitOS workspace root.');

createRoot(root).render(
  <StrictMode>
    <KnitOS />
  </StrictMode>,
);
