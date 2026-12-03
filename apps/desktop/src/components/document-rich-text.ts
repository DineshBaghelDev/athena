import type { JSONContent } from '@tiptap/core';
import CodeBlock from '@tiptap/extension-code-block';
import Paragraph from '@tiptap/extension-paragraph';
import { Markdown, MarkdownManager } from '@tiptap/markdown';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import StarterKit from '@tiptap/starter-kit';

const markdownParagraph = Paragraph.extend({
  renderMarkdown(node, helpers, context) {
    const value = this.parent?.(node, helpers, context) ?? '';
    // Literal paragraph text can start with characters that become blocks when Markdown is reopened.
    return value
      .replace(/^[ \t]+(?=\S)/gm, (space) => space.replace(/ /g, '&#32;').replace(/\t/g, '&#9;'))
      .replace(/^(#{1,6}|[-+]|\d{1,9}[.)])(?=[ \t]|$)|^([=-])(?=[=-]*[ \t]*$)/gm, (marker) =>
        /^\d/.test(marker) ? marker.slice(0, -1) + '\\' + marker.at(-1) : '\\' + marker);
  },
});
const markdownCodeBlock = CodeBlock.extend({
  renderMarkdown(node, helpers) {
    const code = helpers.renderChildren(node.content ?? []);
    let length = 3;
    for (const [match] of code.matchAll(/`{3,}/g)) length = Math.max(length, match.length + 1);
    const fence = '`'.repeat(length);
    return fence + (node.attrs?.language ?? '') + '\n' + code + '\n' + fence;
  },
});
const starterKit = StarterKit.configure({
  underline: false,
  trailingNode: false,
  paragraph: false,
  codeBlock: false,
  link: { openOnClick: false, isAllowedUri: (uri) => /^(https?:|mailto:)/i.test(uri) },
});
const markedOptions = { gfm: true };
const markdownNodes = [starterKit, markdownParagraph, markdownCodeBlock];
const markdown = new MarkdownManager({ extensions: markdownNodes, markedOptions });
export const richTextExtensions = [...markdownNodes, Markdown.configure({ markedOptions })];

type SourceBlock = { index: number; start: number; end: number };
export type VisualDocument = { source: string; content: JSONContent; blocks: SourceBlock[] };

const isEmptyParagraph = (node: JSONContent) => node.type === 'paragraph' && !node.content?.length;
const sourceOnlyTokens = new Set(['def', 'html', 'image', 'table', 'checkbox']);

export function readVisualDocument(source: string): VisualDocument | null {
  try {
    const lexer = markdown.instance;
    const tokens = lexer.lexer(source, { ...lexer.defaults, ...markedOptions });
    // Keep syntax the visual schema cannot faithfully represent in the source editor.
    let sourceOnly = Object.keys(tokens.links).length > 0;
    lexer.walkTokens(tokens, (token) => {
      if (sourceOnlyTokens.has(token.type) || (token.type === 'list_item' && token.task)
        || (token.type === 'text' && /\[\[[^\]\n]+\]\]/.test(token.raw))) sourceOnly = true;
    });
    if (sourceOnly || tokens.map((token) => token.raw).join('') !== source) return null;

    const content = markdown.parse(source);
    const children = content.content ?? [];
    const blocks: SourceBlock[] = [];
    let start = 0;
    let index = 0;
    for (const token of tokens) {
      const raw = token.raw.replace(/\n+$/, '');
      if (token.type !== 'space') {
        const block = markdown.parse(raw).content;
        if (block?.length !== 1) return null;
        const serialized = JSON.stringify(block[0]);
        while (index < children.length && isEmptyParagraph(children[index]) && JSON.stringify(children[index]) !== serialized) index++;
        if (JSON.stringify(children[index]) !== serialized) return null;
        blocks.push({ index: index++, start, end: start + raw.length });
      }
      start += token.raw.length;
    }
    if (children.slice(index).some((child) => !isEmptyParagraph(child))) return null;
    return { source, content: children.length ? content : { type: 'doc', content: [{ type: 'paragraph' }] }, blocks };
  } catch {
    return null;
  }
}

type EditedBlock = { index: number; node: ProseMirrorNode; original?: number };
const bulletMarker = /^( {0,3})([-*+])(?=[ \t]|$)/;

function separateBulletLists(parts: { name: string; text: string }[]) {
  let last = '';
  for (const [index, part] of parts.entries()) {
    const match = part.name === 'bulletList' ? bulletMarker.exec(part.text) : null;
    const current = match?.[2] ?? '';
    if (current && current === last) {
      const next = parts[index + 1];
      const nextMarker = next?.name === part.name ? bulletMarker.exec(next.text)?.[2] : '';
      last = ['-', '*', '+'].find((choice) => choice !== current && choice !== nextMarker)!;
      const indent = match?.[1];
      part.text = part.text.replace(new RegExp(bulletMarker.source, 'gm'), (original: string, space: string, delimiter: string) =>
        space === indent && delimiter === current ? space + last : original);
    } else {
      last = current;
    }
  }
}

export function createVisualWriter({ source, blocks }: VisualDocument, original: ProseMirrorNode) {
  const originalNodes = blocks.map(({ index }) => original.child(index));
  const origins = new Map(originalNodes.map((node, index) => [node, index]));

  return (doc: ProseMirrorNode) => {
    if (doc.eq(original)) return source;
    const edited: EditedBlock[] = [];
    doc.forEach((node, _, index) => {
      const origin = origins.get(node);
      if (origin !== undefined || node.type.name !== 'paragraph' || node.childCount) {
        edited.push({ index, node, original: origin });
      }
    });
    if (!edited.length) return '';

    // Unchanged ProseMirror nodes anchor the original spans, even for visually identical blocks.
    // When a run keeps its block count, edited blocks can also keep their original separators.
    let previous = -1;
    let previousOrigin = -1;
    edited.forEach(({ original: origin }, index) => {
      if (origin !== undefined) align(index, origin);
    });
    align(edited.length, blocks.length);

    function align(index: number, origin: number) {
      if (index - previous === origin - previousOrigin) {
        for (let offset = 1; offset < index - previous; offset++) {
          edited[previous + offset].original = previousOrigin + offset;
        }
      }
      previous = index;
      previousOrigin = origin;
    }

    const first = blocks[0];
    const last = blocks.at(-1);
    const beginning = first && first.index === edited[0].index
      ? source.slice(0, first.start) : '\n\n'.repeat(edited[0].index);
    const trailing = doc.childCount - 1 - edited[edited.length - 1].index;
    const ending = last && original.childCount - 1 - last.index === trailing
      ? source.slice(last.end) : '\n\n'.repeat(trailing);
    const parts = edited.map(({ node, original: origin }) => {
      const block = origin === undefined ? undefined : blocks[origin];
      const oldNode = origin === undefined ? undefined : originalNodes[origin];
      return { name: node.type.name, text: block && oldNode?.eq(node)
        ? source.slice(block.start, block.end)
        : markdown.serialize({ type: 'doc', content: [node.toJSON()] }).replace(/\n+$/, '') };
    });
    separateBulletLists(parts);

    let result = beginning;
    for (const [index, part] of edited.entries()) {
      const block = part.original === undefined ? undefined : blocks[part.original];
      const oldNode = part.original === undefined ? undefined : originalNodes[part.original];
      if (index) {
        const prior = edited[index - 1];
        const blanks = part.index - prior.index - 1;
        const oldPrior = prior.original === undefined ? undefined : blocks[prior.original];
        const oldPriorNode = prior.original === undefined ? undefined : originalNodes[prior.original];
        const originalGap = block && oldPrior && prior.original !== undefined && part.original === prior.original + 1
          && block.index - oldPrior.index - 1 === blanks ? source.slice(oldPrior.end, block.start) : undefined;
        const sameTypes = oldNode?.type === part.node.type && oldPriorNode?.type === prior.node.type;
        if (part.node.type.name === 'orderedList' && prior.node.type === part.node.type) {
          // Marked merges consecutive numbered lists even across multiple blank lines.
          result += '\n\n' + '&nbsp;\n\n'.repeat(Math.max(1, blanks));
        } else {
          result += originalGap !== undefined && (sameTypes || /\n[^\S\n]*\n/.test(originalGap))
            ? originalGap : '\n\n'.repeat(blanks + 1);
        }
      }
      result += parts[index].text;
    }
    return result + ending;
  };
}
