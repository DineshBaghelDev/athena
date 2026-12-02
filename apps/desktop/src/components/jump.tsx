import { useState } from 'react';
import { ClipboardList, FileText, GitPullRequest, Network, PanelsTopLeft, Plus, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import type { Workspace } from '../../../../packages/core/src/workspace.ts';

type Destination = { id: string; title: string; kind: 'board' | 'diagram' | 'notes' | 'layout' | 'proposal' | 'task' | 'new-doc' | 'new-layout' };
const kinds = {
  board: { icon: ClipboardList, label: 'Workspace' },
  diagram: { icon: Network, label: 'Diagram' },
  notes: { icon: FileText, label: 'Document' },
  layout: { icon: PanelsTopLeft, label: 'Screen' },
  'new-doc': { icon: Plus, label: 'Action' },
  'new-layout': { icon: Plus, label: 'Action' },
  proposal: { icon: GitPullRequest, label: 'Review' },
  task: { icon: ClipboardList, label: 'Task' },
};

export function JumpDialog({ workspace, close, choose }: {
  workspace: Workspace; close: () => void; choose: (destination: Destination) => void;
}) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const entries: Destination[] = [
    { id: 'board', title: 'Task board', kind: 'board' },
    { id: 'doc', title: 'New doc', kind: 'new-doc' },
    { id: 'layout', title: 'New layout', kind: 'new-layout' },
    ...workspace.diagrams.map(({ id, title }) => ({ id, title, kind: 'diagram' as const })),
    ...workspace.layouts.map(({ id, title }) => ({ id, title, kind: 'layout' as const })),
    ...workspace.tasks.map(({ id, title }) => ({ id, title, kind: 'task' as const })),
    ...workspace.proposals.map(({ id, title }) => ({ id, title, kind: 'proposal' as const })),
    ...workspace.documents.filter(({ type }) => type === 'doc').map(({ id, title }) => ({ id, title, kind: 'notes' as const })),
  ];
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const results = entries.filter((entry) => {
    const search = (entry.title + ' ' + entry.id + ' ' + kinds[entry.kind].label).toLowerCase();
    return words.every((word) => search.includes(word));
  });
  const active = Math.min(selected, results.length - 1);
  function open(entry: Destination) { close(); choose(entry); }

  return <Dialog open onOpenChange={(value) => { if (!value) close(); }}>
    <DialogContent className="jump-dialog">
      <DialogTitle className="sr-only">Jump to</DialogTitle>
      <DialogDescription className="sr-only">Find a diagram, task, document, or review in this workspace.</DialogDescription>
      <div className="jump-input"><Search aria-hidden="true"/><Input aria-label="Find in workspace" placeholder="Find a task, diagram, or document…"
        autoFocus value={query} role="combobox" aria-expanded="true" aria-controls="jump-results"
        aria-activedescendant={active >= 0 ? 'jump-result-' + active : undefined}
        onChange={(event) => { setQuery(event.target.value); setSelected(0); }}
        onKeyDown={(event) => {
          if (!results.length) return;
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            const index = (active + (event.key === 'ArrowDown' ? 1 : results.length - 1)) % results.length;
            setSelected(index);
            document.getElementById('jump-result-' + index)?.scrollIntoView({ block: 'nearest' });
          } else if (event.key === 'Enter' && results[active]) {
            event.preventDefault();
            open(results[active]);
          }
        }} /></div>
      <div id="jump-results" className="jump-results" role="listbox" aria-label="Workspace results">
        {results.map((entry, index) => {
          const { icon: Icon, label } = kinds[entry.kind];
          return <Button key={entry.kind + ':' + entry.id} id={'jump-result-' + index} role="option" aria-selected={active === index}
            variant="ghost" onClick={() => open(entry)}><Icon /><span>{entry.title}</span><small>{label}</small></Button>;
        })}
        {!results.length && <p>No matches for “{query.trim()}”.</p>}
      </div>
    </DialogContent>
  </Dialog>;
}
