import { lazy, Suspense, useEffect, useState, type FormEvent } from 'react';
import { Check, FileText, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { documentLimit, documentMarkdown, type Document } from '../../../../packages/core/src/workspace.ts';

const LiveMarkdown = lazy(async () => ({ default: (await import('./live-markdown')).LiveMarkdown }));
const DocumentMarkdown = lazy(async () => ({ default: (await import('./live-markdown')).DocumentMarkdown }));

export const newDocument = ':new';
export type DocumentDraft = { base?: string; originalTitle: string; originalMarkdown: string; title: string; markdown: string };

export function startDocumentDraft(doc?: Document): DocumentDraft {
  const title = doc?.title ?? '';
  const markdown = doc ? documentMarkdown(doc.text) : '';
  return { base: doc?.hash, title, markdown, originalTitle: title, originalMarkdown: markdown };
}

export function documentDraftChanged(draft: DocumentDraft) {
  return draft.title !== draft.originalTitle || draft.markdown !== draft.originalMarkdown;
}

export function DocumentSurface({ doc, draft, onNew, onChange, onSave, onDiscard, onLayout, saving }: {
  doc?: Document; draft?: DocumentDraft; onNew: () => void; onChange: (draft: DocumentDraft) => void;
  onSave: () => Promise<void>; onDiscard: () => void; onLayout: (doc: Document) => void; saving: boolean;
}) {
  const [mode, setMode] = useState<'visual' | 'source' | 'disk'>('visual');
  const [discard, setDiscard] = useState(false);
  const [revision, resetEditor] = useState(0);
  const current = draft ?? (doc && startDocumentDraft(doc));
  const changed = draft && documentDraftChanged(draft);
  const conflict = !!draft?.base && doc?.hash !== draft.base;
  const tooLong = !!draft && draft.markdown !== draft.originalMarkdown && draft.markdown.length > documentLimit;
  const canSave = !!draft?.title.trim() && (!draft.base || changed) && !conflict && !saving && !tooLong;
  useEffect(() => {
    if (!current) return;
    const save = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's' || event.altKey) return;
      event.preventDefault();
      if (canSave && !discard) void onSave();
    };
    window.addEventListener('keydown', save);
    return () => window.removeEventListener('keydown', save);
  }, [current, canSave, onSave, discard]);

  function submit(event: FormEvent) { event.preventDefault(); if (canSave) void onSave(); }
  function discardChanges() {
    setDiscard(false);
    resetEditor((version) => version + 1);
    setMode('visual');
    onDiscard();
  }

  if (current) return <>
    <header className="surface-bar" aria-label="Document actions">
      <div className="surface-title"><h1>{doc?.title ?? (current.base ? current.originalTitle : 'New document')}</h1></div>
      <div className="toolbar-actions">
        {draft ? <>
          <Button size="sm" variant="ghost" disabled={saving} onClick={() => changed ? setDiscard(true) : discardChanges()}>Cancel</Button>
          <Button size="sm" disabled={!canSave} onClick={() => void onSave()}><Check />Save</Button>
        </> : doc && <Button variant="outline" size="sm" disabled={saving} onClick={() => onLayout(doc)}>Design screen</Button>}
      </div>
    </header>
    <div className="document-scroll">
      <form className="document-editor" onSubmit={submit}>
        {conflict && <div className="document-conflict" role="alert">
          <p>{doc ? 'This document changed on disk. Your draft is still here.' : 'The saved document was removed. Your draft is still here.'}</p>
          {doc && <Button type="button" size="sm" variant="outline" onClick={() => setMode(mode === 'disk' ? 'visual' : 'disk')}>{mode === 'disk' ? 'Return to draft' : 'View saved version'}</Button>}
        </div>}
        <label className="field-label">Title<Input required maxLength={150} value={current.title} readOnly={saving}
          placeholder="Name this document" onChange={(event) => onChange({ ...current, title: event.target.value })} /></label>
        <div className="document-modes" role="group" aria-label="Markdown view">
          <Button size="sm" type="button" variant="ghost" aria-pressed={mode === 'visual'} onClick={() => setMode('visual')}>Visual</Button>
          <Button size="sm" type="button" variant="ghost" aria-pressed={mode === 'source'} onClick={() => setMode('source')}>Source</Button>
        </div>
        <Suspense fallback={<p role="status">Opening document…</p>}>
          {mode === 'source' ? <Textarea autoFocus aria-label="Markdown body" className="document-source" placeholder="Write in Markdown…" value={current.markdown}
            readOnly={saving} onChange={(event) => onChange({ ...current, markdown: event.target.value })} /> :
            mode === 'disk' && doc ? <div className="document-preview"><DocumentMarkdown markdown={documentMarkdown(doc.text)} /></div> :
            <div className="document-live-panel"><LiveMarkdown key={(current.base ?? 'new') + ':' + revision} markdown={current.markdown} disabled={saving}
              change={(markdown) => onChange({ ...current, markdown })} openSource={() => setMode('source')} /></div>}
        </Suspense>
        {tooLong && <p className="workspace-error" role="alert">Keep the document under {documentLimit.toLocaleString()} characters.</p>}
      </form>
    </div>
    <Dialog open={discard} onOpenChange={setDiscard}>
      <DialogContent>
        <DialogHeader><DialogTitle>Discard changes?</DialogTitle><DialogDescription>This will discard the draft in this session.</DialogDescription></DialogHeader>
        <DialogFooter><Button variant="outline" onClick={() => setDiscard(false)}>Keep editing</Button>
          <Button variant="destructive" onClick={discardChanges}>Discard draft</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </>;

  return <>
    <header className="surface-bar"><div className="surface-title"><h1>Docs</h1></div>
      <Button size="sm" onClick={onNew}><Plus />New doc</Button>
    </header>
    <div className="surface-empty"><FileText /><h2>No documents yet</h2><p>Start with a brief or record a decision.</p></div>
  </>;
}
