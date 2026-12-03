import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { getSchema } from '@tiptap/core';
import { createVisualWriter, readVisualDocument, richTextExtensions } from '../src/components/document-rich-text.ts';

const schema = getSchema(richTextExtensions);
function visual(source: string) {
  const initial = readVisualDocument(source);
  assert.ok(initial);
  const doc = schema.nodeFromJSON(initial.content);
  doc.check();
  return { doc, write: createVisualWriter(initial, doc) };
}

test('visual edits preserve raw Markdown of duplicate-looking neighbors and fences', () => {
  const source = '\n\n# Title #\n\n**same**\n\n__same__\n\n\n\n~~~ts\nconst x = 1\n~~~\n\n';
  const { doc, write } = visual(source);
  const children = [...doc.content.content];
  const index = children.findLastIndex((node) => node.textContent === 'same');
  children[index] = schema.nodes.paragraph.create(null, schema.text('changed'));
  assert.equal(write(schema.topNodeType.create(null, children)), source.replace('__same__', 'changed'));
  assert.equal(write(doc), source);
});

test('literal Markdown prefixes and longer code fences survive visual serialization', () => {
  const { write } = visual('');
  const paragraphs = ['## Heading', '- Bullet', '+ Bullet', '1. Numbered', '12) Numbered', '    Indented', '---', '  Aligned']
    .map((text) => schema.nodes.paragraph.create(null, schema.text(text)));
  const code = schema.nodes.codeBlock.create({ language: 'md' }, schema.text('before\n```\nafter'));
  const quote = schema.nodes.blockquote.create(null, schema.nodes.paragraph.create(null, schema.text('# Literal')));
  const edited = schema.topNodeType.create(null, [...paragraphs, code, quote]);
  assert.ok(visual(write(edited)).doc.eq(edited));
});

test('adjacent Markdown lists reopen as distinct lists including nested items', () => {
  const { write } = visual('');
  const bullets = visual('- One\n  - Nested one\n\n* Two\n  - Nested two').doc;
  assert.equal(bullets.childCount, 2);
  assert.ok(visual(write(bullets)).doc.eq(bullets));

  const before = visual('1. Three').doc.firstChild!;
  const after = visual('1. Four').doc.firstChild!;
  const numbered = schema.topNodeType.create(null, [before, schema.nodes.paragraph.create(), after]);
  assert.ok(visual(write(numbered)).doc.eq(numbered));
});

test('source-only Markdown stays available and code literals stay visual', () => {
  for (const source of [
    'Preserve <!-- metadata --> in this line.',
    '[first][ref]\n\n[ref]: https://example.com',
    'See [[doc-id|details]] and ![[diagram-id]]',
    '![Alt](https://example.com/image.png)',
    '- [x] Task',
    '| A | B |\n| - | - |\n| 1 | 2 |',
  ]) assert.equal(readVisualDocument(source), null, source);
  assert.ok(readVisualDocument('Inline `[[doc-id]]` and\n\n```md\n<!-- literal -->\n```'));
});
