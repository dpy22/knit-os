import { ReactFlowProvider } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Workspace } from './Workspace.tsx';

export default function Library({ compare }: { compare: (ids: string[]) => void }) {
  return <ReactFlowProvider><Workspace compare={compare} /></ReactFlowProvider>;
}
