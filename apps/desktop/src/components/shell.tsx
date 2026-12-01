import { ChevronDown, ChevronRight, ClipboardList, FileText, Folder, GitBranch, Layers2, Network, RotateCcw, TriangleAlert } from 'lucide-react';
import type { Session } from '../../../../packages/core/src/workflow.ts';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Separator } from '@/components/ui/separator';
import { workspace } from '@/workspace';

export type Screen = 'diagram' | 'board' | 'notes';

export function Titlebar({ onReset }: { onReset: () => void }) {
  return (
    <header className="titlebar">
      <div className="brand"><span className="brand-mark"><Layers2 aria-hidden="true" /></span><strong>Athena</strong></div>
      <div className="titlebar-project">{workspace.project.title} / platform</div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className="prototype-trigger">Prototype <ChevronDown aria-hidden="true" /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={onReset}><RotateCcw />Reset sample session</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
}

export function Explorer({ screen, session, inspector, navigate, openReview }: {
  screen: Screen;
  session: Session;
  inspector: boolean;
  navigate: (screen: Screen) => void;
  openReview: () => void;
}) {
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
              <Button variant="ghost" className="nav-entry file-entry" aria-current={screen === 'diagram' ? 'page' : undefined} onClick={() => navigate('diagram')}>
                <Network />{workspace.diagram.title}
              </Button>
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
              <Button variant="ghost" className="nav-entry file-entry" aria-current={screen === 'notes' ? 'page' : undefined} onClick={() => navigate('notes')}>
                <FileText />{workspace.notes.title}
              </Button>
            </CollapsibleContent>
          </Collapsible>
        </div>
        <Separator className="attention-rule" />
        <h3 className="nav-label">Attention</h3>
        <Button variant="ghost" className="nav-entry attention-entry" aria-pressed={screen === 'diagram' && inspector} onClick={openReview}>
          <TriangleAlert /><span>{workspace.proposal.title}</span>
          {session.proposal === 'open' && <Badge className="inbox-count">1</Badge>}
        </Button>
      </nav>
    </aside>
  );
}

export function StatusBar({ screen, session }: { screen: Screen; session: Session }) {
  const activePath = screen === 'diagram' ? workspace.diagram.path : screen === 'notes' ? workspace.notes.path : 'tasks/';
  return (
    <footer className="statusbar">
      <span className="branch"><GitBranch aria-hidden="true" />main</span>
      <span className="status-path"><Folder aria-hidden="true" /><span>.athena/{activePath}</span></span>
      <span className="agent-status" role="status"><i />{session.claim ? `Claimed by ${session.claim}` : 'Sample workspace'}</span>
    </footer>
  );
}
