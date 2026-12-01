import { ChevronDown, ChevronRight, ClipboardList, FileText, Folder, Layers2, Network, RotateCw, Terminal, TriangleAlert } from 'lucide-react';
import type { Workspace } from '../../../../packages/core/src/workspace.ts';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Separator } from '@/components/ui/separator';

export type Screen = 'diagram' | 'board' | 'notes';

export function Titlebar({ workspace, onRefresh, onConnect }: {
  workspace?: Workspace; onRefresh: () => void; onConnect: () => void;
}) {
  return (
    <header className="titlebar">
      <div className="brand"><span className="brand-mark"><Layers2 aria-hidden="true" /></span><strong>Athena</strong></div>
      <div className="titlebar-project">{workspace?.project.title}</div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className="prototype-trigger">Workspace <ChevronDown aria-hidden="true" /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={onRefresh}><RotateCw />Refresh from disk</DropdownMenuItem>
          <DropdownMenuItem onSelect={onConnect} disabled={!workspace}><Terminal />Connect an agent</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
}

export function Explorer({ workspace, screen, selected, proposal, navigate, openReview }: {
  workspace: Workspace; screen: Screen; selected?: string; proposal?: string;
  navigate: (screen: Screen, id?: string) => void; openReview: (id: string) => void;
}) {
  const notes = workspace.documents.filter(({ type }) => type === 'doc');
  const pending = workspace.proposals.filter(({ status }) => status === 'open');
  const history = workspace.proposals.filter(({ status }) => status !== 'open');
  return (
    <aside className="explorer" aria-label="Project explorer">
      <h2 className="explorer-project">{workspace.project.title}</h2>
      <Separator />
      <nav aria-label="Workspace">
        <h3 className="nav-label">Project files</h3>
        <div className="file-nav">
          <Collapsible defaultOpen>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" className="nav-entry folder-entry"><ChevronRight className="folder-caret" /><Folder />Diagrams</Button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              {workspace.diagrams.map(({ id, title }) => <Button key={id} variant="ghost" className="nav-entry file-entry"
                aria-current={screen === 'diagram' && selected === id ? 'page' : undefined} title={title} onClick={() => navigate('diagram', id)}><Network /><span>{title}</span></Button>)}
              {!workspace.diagrams.length && <p className="explorer-empty">No diagrams</p>}
            </CollapsibleContent>
          </Collapsible>
          <Button variant="ghost" className="nav-entry folder-entry" aria-current={screen === 'board' ? 'page' : undefined} onClick={() => navigate('board')}>
            <ClipboardList />Tasks
          </Button>
          <Collapsible defaultOpen={screen === 'notes'}>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" className="nav-entry folder-entry"><ChevronRight className="folder-caret" /><Folder />Docs</Button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              {notes.map(({ id, title }) => <Button key={id} variant="ghost" className="nav-entry file-entry"
                aria-current={screen === 'notes' && selected === id ? 'page' : undefined} title={title} onClick={() => navigate('notes', id)}><FileText /><span>{title}</span></Button>)}
              {!notes.length && <p className="explorer-empty">No docs</p>}
            </CollapsibleContent>
          </Collapsible>
        </div>
        <Separator className="attention-rule" />
        <h3 className="nav-label">Attention</h3>
        <div className="proposal-nav">
          {pending.map(({ id, title }) => <Button key={id} variant="ghost" className="nav-entry attention-entry" title={title}
            aria-pressed={proposal === id} onClick={() => openReview(id)}><TriangleAlert /><span>{title}</span></Button>)}
          {!pending.length && <p className="explorer-empty">No pending proposals</p>}
          {!!history.length && (
            <Collapsible defaultOpen={history.some(({ id }) => id === proposal)}>
              <CollapsibleTrigger asChild><Button variant="ghost" className="nav-entry folder-entry"><ChevronRight className="folder-caret" /><Folder />Review history</Button></CollapsibleTrigger>
              <CollapsibleContent>
                {history.map(({ id, title }) => <Button key={id} variant="ghost" className="nav-entry file-entry" title={title}
                  aria-pressed={proposal === id} onClick={() => openReview(id)}><FileText /><span>{title}</span></Button>)}
              </CollapsibleContent>
            </Collapsible>
          )}
          {!!workspace.diagnostics.length && <Badge variant="secondary">{workspace.diagnostics.length} file {workspace.diagnostics.length === 1 ? 'issue' : 'issues'}</Badge>}
        </div>
      </nav>
    </aside>
  );
}

export function StatusBar({ workspace, path, saving, connected }: {
  workspace: Workspace; path: string; saving: boolean; connected: boolean;
}) {
  const claims = workspace.tasks.filter(({ claim, status }) => status === 'doing' && claim && Date.parse(claim.expires) > Date.now()).length;
  return (
    <footer className="statusbar">
      <span className="status-path" title={workspace.directory + ' / .athena / ' + path}><Folder aria-hidden="true" /><span>.athena/{path}</span></span>
      <span className="agent-status" role="status" data-connected={connected}><i />{saving ? 'Saving…' : connected ? claims ? 'Saved · ' + claims + ' active ' + (claims === 1 ? 'claim' : 'claims') : 'Saved to Markdown' : 'Disconnected'}</span>
    </footer>
  );
}
