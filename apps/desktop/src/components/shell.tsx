import { ChevronDown, ChevronRight, CircleDot, ClipboardList, FileText, Folder, Layers2, Network, RotateCw, Search, Terminal } from 'lucide-react';
import type { Workspace } from '../../../../packages/core/src/workspace.ts';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

export type Screen = 'diagram' | 'board' | 'notes';

export function Titlebar({ workspace, onRefresh, onConnect }: {
  workspace?: Workspace; onRefresh: () => void; onConnect: () => void;
}) {
  return (
    <header className="workspace-brand">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" className="brand-button" aria-label="Workspace menu" title="Workspace menu">
            <span className="brand-mark"><Layers2 aria-hidden="true" /></span>
            <span className="brand-text">
              <strong>{workspace?.project.title ?? 'Athena'}</strong>
              {workspace && <span>Athena workspace</span>}
            </span>
            <ChevronDown className="brand-caret" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onSelect={onRefresh}><RotateCw />Refresh from disk</DropdownMenuItem>
          <DropdownMenuItem onSelect={onConnect} disabled={!workspace}><Terminal />Connect an agent</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
}

export function Explorer({ workspace, screen, selected, proposal, navigate, openReview, onJump, onRefresh, onConnect }: {
  workspace: Workspace; screen: Screen; selected?: string; proposal?: string;
  navigate: (screen: Screen, id?: string) => void; openReview: (id: string) => void;
  onJump: () => void; onRefresh: () => void; onConnect: () => void;
}) {
  const notes = workspace.documents.filter(({ type }) => type === 'doc');
  const pending = workspace.proposals.filter(({ status }) => status === 'open');
  const history = workspace.proposals.filter(({ status }) => status !== 'open');
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  return (
    <aside className="explorer" aria-label="Project explorer">
      <Titlebar workspace={workspace} onRefresh={onRefresh} onConnect={onConnect} />
      <Button variant="outline" className="jump-trigger" onClick={onJump} aria-label="Jump to" aria-keyshortcuts="Control+k Meta+k">
        <Search /><span>Jump to…</span><kbd>{mac ? '⌘ K' : 'Ctrl K'}</kbd>
      </Button>
      <nav aria-label="Workspace">
        <Button variant="ghost" className="nav-entry" aria-current={screen === 'board' ? 'page' : undefined} onClick={() => navigate('board')}>
          <ClipboardList />Task board
        </Button>
        <h3 className="nav-label">Files</h3>
        <div className="file-nav">
          <Collapsible defaultOpen>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" className="nav-entry folder-entry"><ChevronRight className="folder-caret" /><Folder />Diagrams</Button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              {workspace.diagrams.map(({ id, title }) => <Button key={id} variant="ghost" className="nav-entry file-entry"
                aria-current={screen === 'diagram' && !proposal && selected === id ? 'page' : undefined} title={title}
                onClick={() => navigate('diagram', id)}><Network /><span>{title}</span></Button>)}
              {!workspace.diagrams.length && <p className="explorer-empty">No diagrams</p>}
            </CollapsibleContent>
          </Collapsible>
          <Collapsible defaultOpen={screen === 'notes'}>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" className="nav-entry folder-entry"><ChevronRight className="folder-caret" /><Folder />Docs</Button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              {notes.map(({ id, title }) => <Button key={id} variant="ghost" className="nav-entry file-entry"
                aria-current={screen === 'notes' && selected === id ? 'page' : undefined} title={title}
                onClick={() => navigate('notes', id)}><FileText /><span>{title}</span></Button>)}
              {!notes.length && <p className="explorer-empty">No docs</p>}
            </CollapsibleContent>
          </Collapsible>
        </div>
        {(pending.length > 0 || history.length > 0) && <div className="proposal-nav">
          <h3 className="nav-label">Reviews{pending.length > 0 && <span>{pending.length}</span>}</h3>
          {pending.map(({ id, title }) => <Button key={id} variant="ghost" className="nav-entry attention-entry" title={title}
            aria-pressed={proposal === id} onClick={() => openReview(id)}><CircleDot /><span>{title}</span></Button>)}
          {history.length > 0 && (
            <Collapsible defaultOpen={history.some(({ id }) => id === proposal)}>
              <CollapsibleTrigger asChild>
                <Button variant="ghost" className="nav-entry folder-entry"><ChevronRight className="folder-caret" /><Folder />History</Button>
              </CollapsibleTrigger>
              <CollapsibleContent>
                {history.map(({ id, title }) => <Button key={id} variant="ghost" className="nav-entry file-entry" title={title}
                  aria-pressed={proposal === id} onClick={() => openReview(id)}><FileText /><span>{title}</span></Button>)}
              </CollapsibleContent>
            </Collapsible>
          )}
        </div>}
        {workspace.diagnostics.length > 0 && <details className="file-issues">
          <summary>{workspace.diagnostics.length} file {workspace.diagnostics.length === 1 ? 'issue' : 'issues'}</summary>
          <ul>{workspace.diagnostics.map(({ path, message }, index) => <li key={path + index}><code>{path}</code><p>{message}</p></li>)}</ul>
        </details>}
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
      <span className="status-path" title={workspace.directory + ' / .athena / ' + path}><Folder aria-hidden="true" /><span>{path}</span></span>
      {claims > 0 && <span className="status-claims">{claims} active {claims === 1 ? 'claim' : 'claims'}</span>}
      <span className="agent-status" role="status" data-connected={connected} data-saving={saving}>
        <i />{saving ? 'Saving…' : connected ? 'Saved to Markdown' : 'Disconnected'}
      </span>
    </footer>
  );
}
