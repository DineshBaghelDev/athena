import { createContext, createElement, lazy, Suspense, useContext, useLayoutEffect, useRef, useState,
  type HTMLAttributes, type KeyboardEvent, type PointerEvent } from 'react';
import type { Components, ExtraProps } from 'react-markdown';
import { Textarea } from '@/components/ui/textarea';
import '../live-markdown.css';

const Markdown = lazy(() => import('react-markdown'));
const blockTags = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'blockquote', 'ul', 'ol', 'pre', 'hr', 'table'] as const;
type BlockTag = typeof blockTags[number];
type EditRange = { start: number; end: number; tag: BlockTag };
type ActiveBlock = EditRange & { source: string; before: string; after: string; append?: boolean };
type InlineContext = { active: ActiveBlock | null; markdown: string; change: (value: string) => void; close: () => void; next: () => void; disabled: boolean };
const InlineEdit = createContext<InlineContext | null>(null);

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

function renderedBlock(tag: BlockTag) {
  return function Block({ node, ...props }: HTMLAttributes<HTMLElement> & ExtraProps) {
    const context = useContext(InlineEdit);
    const start = node?.position?.start.offset;
    const end = node?.position?.end.offset;
    const active = context?.active;
    if (context && active && !active.append && active.start === start && active.end === end && active.tag === tag) {
      return <InlineBlock edit={active} {...context} />;
    }
    return createElement(tag, { ...props, tabIndex: start === undefined || context?.disabled ? undefined : 0,
      'data-md-start': start, 'data-md-end': end, 'data-md-tag': tag });
  };
}

const liveComponents: Components = {
  ...Object.fromEntries(blockTags.map((tag) => [tag, renderedBlock(tag)])),
  img: readComponents.img,
  a: ({ href, children }) => href && /^(https?:|mailto:)/i.test(href)
    ? <a href={href} target="_blank" rel="noreferrer" title="Ctrl or Command click to open"
      onClick={(event) => { if (!event.ctrlKey && !event.metaKey) event.preventDefault(); }}>{children}</a> : <span>{children}</span>,
};

function headingMarkers(source: string, tag: BlockTag) {
  if (!tag.startsWith('h') || tag === 'hr') return { prefix: '', suffix: '', needsSpace: false };
  const hashes = /^ {0,3}#{1,6}(?=[ \t]|$)/.exec(source)?.[0];
  if (!hashes) return { prefix: '', suffix: /\r?\n {0,3}(?:=+|-+)[ \t]*$/.exec(source)?.[0] ?? '', needsSpace: false };
  const tail = source.slice(hashes.length);
  const suffix = /[ \t]+#+[ \t]*$/.exec(tail)?.[0] ?? '';
  const space = /^[ \t]*/.exec(tail.slice(0, tail.length - suffix.length))?.[0] ?? '';
  return { prefix: hashes + space, suffix, needsSpace: !space };
}

function InlineBlock({ edit, markdown, change, close, next, disabled, focus = true, activate }:
  InlineContext & { edit: ActiveBlock; focus?: boolean; activate?: () => void }) {
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    if (!focus || !field.current) return;
    field.current.focus({ preventScroll: true });
    const end = field.current.value.length;
    field.current.setSelectionRange(end, end);
  }, [focus]);
  const { prefix, suffix, needsSpace } = headingMarkers(edit.source.slice(edit.start, edit.end), edit.tag);
  const raw = markdown.slice(edit.before.length + prefix.length, markdown.length - edit.after.length - suffix.length);
  const text = needsSpace && raw.startsWith(' ') ? raw.slice(1) : raw;
  useLayoutEffect(() => {
    const input = field.current;
    if (!input || CSS.supports('field-sizing', 'content')) return;
    input.style.height = 'auto';
    input.style.height = input.scrollHeight + 'px';
  }, [text]);
  const lineEnding = edit.source.includes('\r\n') ? '\r\n' : '\n';
  const heading = edit.tag.startsWith('h') && edit.tag !== 'hr';
  const label = edit.append ? edit.source.trim() ? 'Continue writing' : 'Write Markdown' :
    heading ? 'Edit heading' : edit.tag === 'p' ? 'Edit paragraph' : 'Edit Markdown block';
  function write(value: string) {
    const content = value.replace(/\r?\n/g, lineEnding);
    change(edit.before + prefix + (needsSpace && content ? ' ' : '') + content + suffix + edit.after);
  }
  return <div className="document-inline-block" data-inline-editor data-tag={edit.tag} data-tail={!!edit.append}>
    <Textarea ref={field} aria-label={label}
      rows={1} className="document-inline-field" readOnly={disabled} value={text} spellCheck={edit.tag !== 'pre'}
      placeholder={edit.tag === 'p' ? edit.append && edit.source.trim() ? 'Continue writing…' : 'Write Markdown…' : undefined}
      onFocus={activate} onChange={(event) => write(event.target.value)}
      onBlur={close}
      onKeyDown={(event) => {
        if (event.key === 'Escape' || (event.key === 'Enter' && (event.ctrlKey || event.metaKey))) {
          event.preventDefault();
          close();
          return;
        }
        if (event.key !== 'Enter' || event.shiftKey || disabled || event.nativeEvent.isComposing) return;
        const field = event.currentTarget;
        if ((heading || edit.tag === 'p') && text.trim() && !edit.after.trim() && field.selectionStart === field.value.length) {
          event.preventDefault();
          next();
        } else if (heading) {
          event.preventDefault();
          close();
        } else if (edit.tag === 'p') {
          event.preventDefault();
          field.setRangeText('\n\n', field.selectionStart, field.selectionEnd, 'end');
          write(field.value);
        }
      }} />
  </div>;
}

export function LiveMarkdown({ markdown, change, disabled }: { markdown: string; change: (value: string) => void; disabled: boolean }) {
  const [active, setActive] = useState<ActiveBlock | null>(null);
  const body = useRef<HTMLDivElement>(null);
  function select(event: PointerEvent<HTMLDivElement> | KeyboardEvent<HTMLDivElement>) {
    if (disabled || !(event.target instanceof HTMLElement) || event.target.closest('[data-inline-editor]')) return;
    if ((event.ctrlKey || event.metaKey) && event.target.closest('a[href]')) return;
    let target = event.target;
    while (target.parentElement && target.parentElement !== body.current) target = target.parentElement;
    const { mdStart, mdEnd, mdTag } = target.dataset;
    if (target.parentElement !== body.current || mdStart === undefined || mdEnd === undefined || !mdTag) return;
    const start = Number(mdStart), end = Number(mdEnd);
    const delta = active && !active.append && start >= active.end ? markdown.length - active.source.length : 0;
    event.preventDefault();
    event.stopPropagation();
    begin(start + delta, end + delta, mdTag as BlockTag);
  }
  function begin(start: number, end: number, tag: BlockTag) {
    setActive({ start, end, tag, source: markdown, before: markdown.slice(0, start), after: markdown.slice(end) });
  }
  function endOfDocument(): ActiveBlock {
    const eol = markdown.includes('\r\n') ? '\r\n' : '\n';
    const gap = markdown.endsWith(eol + eol) || !markdown ? '' : markdown.endsWith(eol) ? eol : eol + eol;
    const start = markdown.length + gap.length;
    return { start, end: start, tag: 'p', source: markdown, before: markdown + gap, after: '', append: true };
  }
  const tail = active?.append ? active : endOfDocument();
  const context = { active, markdown, change, disabled,
    close: () => setActive((current) => current === active ? null : current),
    next: () => setActive(endOfDocument()) };
  return <InlineEdit.Provider value={context}>
    <div ref={body} className="markdown-page document-live-body" aria-label="Editable Markdown document"
      onPointerDown={(event) => { if (event.button === 0) select(event); }}
      onKeyDown={(event) => { if (event.key === 'Enter') select(event); }}>
      <Suspense fallback={<p role="status">Opening Markdown…</p>}>
        <Markdown skipHtml components={liveComponents}>{active?.source ?? markdown}</Markdown>
      </Suspense>
      <InlineBlock key={tail.start} edit={tail} {...context} focus={!!active?.append || !markdown}
        activate={disabled || active?.append ? undefined : () => setActive(tail)}
        change={(value) => { if (!active?.append) setActive(tail); change(value); }} />
    </div>
  </InlineEdit.Provider>;
}
