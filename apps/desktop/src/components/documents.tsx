import { lazy, Suspense, useEffect, useState, type FormEvent } from 'react';
import { Check, FileText, Pencil, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { documentLimit, documentMarkdown, type Document } from '../../../../packages/core/src/workspace.ts';

export const newDocument = ':new';
const Markdown = lazy(() => import('react-markdown'));
export type DocumentDraft = { base?: string; originalTitle: string; originalMarkdown: string; title: string; markdown: string };

export function startDocumentDraft(doc?: Document): DocumentDraft {
  const title = doc?.title ?? '';
  const markdown = doc ? documentMarkdown(doc.text) : '';
  return { base: doc?.hash, title, markdown, originalTitle: title, originalMarkdown: markdown };
}

export function documentDraftChanged(draft: DocumentDraft) {
  return draft.title !== draft.originalTitle || draft.markdown !== draft.originalMarkdown;
}

export function DocumentMarkdown({ markdown }: { markdown: string }) {
  return <div className="markdown-page"><Suspense fallback={<p role="status">Opening Markdown…</p>}><Markdown skipHtml components={{
    img: ({ alt }) => alt ? <span>{alt}</span> : null,
    a: ({ href, children }) => href && /^(https?:|mailto:)/i.test(href)
      ? <a href={href} target="_blank" rel="noreferrer">{children}</a>
      : <span>{children}</span>,
  }}>{markdown}</Markdown></Suspense></div>;
}

export function DocumentSurface({ doc, draft, onNew, onEdit, onChange, onSave, onDiscard, onLayout, saving }: {
  doc?: Document; draft?: DocumentDraft; onNew: () => void; onEdit: () => void; onChange: (draft: DocumentDraft) => void;
  onSave: () => Promise<void>; onDiscard: () => void; onLayout: (doc: Document) => void; saving: boolean;
}) {
  const [mode, setMode] = useState<'write' | 'preview' | 'disk'>('write');
  const [discard, setDiscard] = useState(false);
  const changed = draft && documentDraftChanged(draft);
  const conflict = !!draft?.base && doc?.hash !== draft.base;
  const tooLong = !!draft && draft.markdown !== draft.originalMarkdown && draft.markdown.length > documentLimit;
  const canSave = !!draft?.title.trim() && (!draft.base || changed) && !conflict && !saving && !tooLong;
  useEffect(() => {
    if (!draft) return;
    const save = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's' || event.altKey) return;
      event.preventDefault();
      if (canSave && !discard) void onSave();
    };
    window.addEventListener('keydown', save);
    return () => window.removeEventListener('keydown', save);
  }, [draft, canSave, onSave, discard]);

  function submit(event: FormEvent) { event.preventDefault(); if (canSave) void onSave(); }
  function closeEditor() { if (changed) setDiscard(true); else onDiscard(); }

  if (draft) return <>
    <header className="surface-bar" aria-label="Document actions">
      <div className="surface-title"><h1>{draft.base ? 'Edit document' : 'New document'}</h1></div>
      <div className="toolbar-actions">
        <Button size="sm" variant="ghost" disabled={saving} onClick={closeEditor}>Cancel</Button>
        <Button size="sm" disabled={!canSave} onClick={() => void onSave()}><Check />Save</Button>
      </div>
    </header>
    <div className="document-scroll">
      <form className="document-editor" onSubmit={submit}>
        {conflict && <div className="document-conflict" role="alert">
          <p>{doc ? 'This document changed on disk. Your draft is still here.' : 'The saved document was removed. Your draft is still here.'}</p>
          {doc && <Button type="button" size="sm" variant="outline" onClick={() => setMode(mode === 'disk' ? 'write' : 'disk')}>{mode === 'disk' ? 'Return to draft' : 'View saved version'}</Button>}
        </div>}
        <label className="field-label">Title<Input autoFocus required maxLength={150} value={draft.title} readOnly={saving}
          placeholder="Name this document" onChange={(event) => onChange({ ...draft, title: event.target.value })} /></label>
        <div className="document-modes" role="group" aria-label="Markdown view">
          <Button size="sm" type="button" variant="ghost" aria-pressed={mode === 'write'} onClick={() => setMode('write')}>Write</Button>
          <Button size="sm" type="button" variant="ghost" aria-pressed={mode === 'preview'} onClick={() => setMode('preview')}>Preview</Button>
        </div>
        {mode === 'write' ? <Textarea aria-label="Markdown body" className="document-source" placeholder="Write in Markdown…" value={draft.markdown}
          readOnly={saving} onChange={(event) => onChange({ ...draft, markdown: event.target.value })} /> :
          <div className="document-preview"><DocumentMarkdown markdown={mode === 'disk' && doc ? documentMarkdown(doc.text) : draft.markdown} /></div>}
        {tooLong && <p className="workspace-error" role="alert">Keep the document under {documentLimit.toLocaleString()} characters.</p>}
      </form>
    </div>
    <Dialog open={discard} onOpenChange={setDiscard}>
      <DialogContent>
        <DialogHeader><DialogTitle>Discard changes?</DialogTitle><DialogDescription>This will discard the draft in this session.</DialogDescription></DialogHeader>
        <DialogFooter><Button variant="outline" onClick={() => setDiscard(false)}>Keep editing</Button>
          <Button variant="destructive" onClick={onDiscard}>Discard draft</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </>;

  return <>
    <header className="surface-bar"><div className="surface-title"><h1>{doc?.title ?? 'Docs'}</h1></div>
      <div className="toolbar-actions">
        {doc && <><Button variant="ghost" size="sm" onClick={onEdit}><Pencil />Edit</Button>
          <Button variant="outline" size="sm" disabled={saving} onClick={() => onLayout(doc)}>Design screen</Button></>}
        {!doc && <Button size="sm" onClick={onNew}><Plus />New doc</Button>}
      </div>
    </header>
    {doc ? <article className="document-scroll"><div className="document-reading">
      {doc.body ? <DocumentMarkdown markdown={documentMarkdown(doc.text)} /> : <Button variant="ghost" onClick={onEdit}>Write something</Button>}
    </div></article> : <div className="surface-empty"><FileText /><h2>No documents yet</h2><p>Start with a brief or record a decision.</p></div>}
  </>;
}
