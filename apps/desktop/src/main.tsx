import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ReactFlowProvider } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import './styles.css';
import { Workspace } from './Workspace.tsx';

const root = document.getElementById('root');
if (!root) throw new Error('Missing KnitOS workspace root.');

createRoot(root).render(
  <StrictMode>
    <ReactFlowProvider><Workspace /></ReactFlowProvider>
  </StrictMode>,
);
