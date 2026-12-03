import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import { Bold, Code, FileCode, Heading1, Heading2, Italic, List, ListOrdered, Quote, Redo2, Undo2 } from 'lucide-react';
import type { Components } from 'react-markdown';
import { Button } from '@/components/ui/button';
import { createVisualWriter, readVisualDocument, richTextExtensions, type VisualDocument } from './document-rich-text';
import '../live-markdown.css';

const Markdown = lazy(() => import('react-markdown'));
const readComponents: Components = {
  img: ({ alt }) => alt ? <span>{alt}</span> : null,
  a: ({ href, children }) => href && /^(https?:|mailto:)/i.test(href)
    ? <a href={href} target="_blank" rel="noreferrer">{children}</a> : <span>{children}</span>,
};

export function DocumentMarkdown({ markdown }: { markdown: string }) {
  return <div className="markdown-page"><Suspense fallback={<p role="status">Opening Markdown…</p>}>
    <Markdown skipHtml components={readComponents}>{markdown}</Markdown>
  </Suspense></div>;
}

function DocumentFormatting({ editor, disabled }: { editor: Editor; disabled: boolean }) {
  const state = useEditorState({
    editor,
    selector: ({ editor }) => ({
      heading1: editor.isActive('heading', { level: 1 }),
      heading2: editor.isActive('heading', { level: 2 }),
      bold: editor.isActive('bold'),
      italic: editor.isActive('italic'),
      bullet: editor.isActive('bulletList'),
      numbered: editor.isActive('orderedList'),
      quote: editor.isActive('blockquote'),
      code: editor.isActive('code'),
      codeBlock: editor.isActive('codeBlock'),
      undo: editor.can().undo(),
      redo: editor.can().redo(),
    }),
  });
  const tools = [
    { label: 'Heading 1', Icon: Heading1, active: state.heading1, apply: () => editor.chain().focus().toggleHeading({ level: 1 }).run() },
    { label: 'Heading 2', Icon: Heading2, active: state.heading2, apply: () => editor.chain().focus().toggleHeading({ level: 2 }).run() },
    { label: 'Bold', Icon: Bold, active: state.bold, apply: () => editor.chain().focus().toggleBold().run() },
    { label: 'Italic', Icon: Italic, active: state.italic, apply: () => editor.chain().focus().toggleItalic().run() },
    { label: 'Bullet list', Icon: List, active: state.bullet, apply: () => editor.chain().focus().toggleBulletList().run() },
    { label: 'Numbered list', Icon: ListOrdered, active: state.numbered, apply: () => editor.chain().focus().toggleOrderedList().run() },
    { label: 'Blockquote', Icon: Quote, active: state.quote, apply: () => editor.chain().focus().toggleBlockquote().run() },
    { label: 'Inline code', Icon: Code, active: state.code, apply: () => editor.chain().focus().toggleCode().run() },
    { label: 'Code block', Icon: FileCode, active: state.codeBlock, apply: () => editor.chain().focus().toggleCodeBlock().run() },
    { label: 'Undo', Icon: Undo2, unavailable: !state.undo, apply: () => editor.chain().focus().undo().run() },
    { label: 'Redo', Icon: Redo2, unavailable: !state.redo, apply: () => editor.chain().focus().redo().run() },
  ];
  return <div className="document-formatting" role="group" aria-label="Document formatting">
    {tools.map(({ label, Icon, active, unavailable, apply }) => (
      <Button key={label} type="button" size="icon-sm" variant="ghost" title={label} aria-label={label}
        aria-pressed={active} disabled={disabled || unavailable} onMouseDown={(event) => event.preventDefault()} onClick={apply}>
        <Icon />
      </Button>
    ))}
  </div>;
}

function RichText({ initial, change, disabled }: { initial: VisualDocument; change: (value: string) => void; disabled: boolean }) {
  const write = useRef<ReturnType<typeof createVisualWriter> | null>(null);
  const editor = useEditor({
    extensions: richTextExtensions,
    content: initial.content,
    autofocus: initial.source ? false : 'start',
    editable: !disabled,
    editorProps: {
      attributes: { class: 'markdown-page document-rich-body', 'aria-label': 'Document body',
        'aria-multiline': 'true', role: 'textbox' },
      handleClick: (_view, _pos, event) => {
        if (!(event.ctrlKey || event.metaKey) || !(event.target instanceof Element)) return false;
        const href = event.target.closest('a[href]')?.getAttribute('href');
        if (!href || !/^(https?:|mailto:)/i.test(href)) return false;
        window.open(href, '_blank', 'noopener,noreferrer');
        return true;
      },
    },
    onUpdate: ({ editor, transaction }) => {
      write.current ??= createVisualWriter(initial, transaction.before);
      change(write.current(editor.state.doc));
    },
  });
  const empty = useEditorState({ editor, selector: ({ editor }) => editor?.isEmpty ?? true });
  useEffect(() => { editor?.setEditable(!disabled, false); }, [editor, disabled]);
  if (!editor) return null;
  return <>
    <DocumentFormatting editor={editor} disabled={disabled} />
    <EditorContent editor={editor} className="document-rich-content" data-empty={empty} />
  </>;
}

export function LiveMarkdown({ markdown, change, disabled, openSource }: {
  markdown: string; change: (value: string) => void; disabled: boolean; openSource: () => void;
}) {
  const [initial] = useState(() => readVisualDocument(markdown));
  if (initial) return <RichText initial={initial} change={change} disabled={disabled} />;
  return <div className="document-source-fallback">
    <div className="document-source-notice">
      <p>This document uses Markdown syntax that needs Source editing.</p>
      <Button type="button" size="sm" variant="outline" onClick={openSource}>Edit Markdown</Button>
    </div>
    <DocumentMarkdown markdown={markdown} />
  </div>;
}
