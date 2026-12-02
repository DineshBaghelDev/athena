import { z } from 'zod';
import { isMap, isNode, isScalar, isSeq, parse, parseDocument, stringify, type YAMLMap } from 'yaml';
import { docId, elementId, hashValue } from './identifiers.ts';
import type { Document } from './workspace.ts';

export const layoutKinds = ['container', 'navbar', 'sidebar', 'heading', 'text', 'button', 'input', 'select', 'checkbox', 'card', 'list', 'table', 'image', 'divider'] as const;
export const layoutTemplates = ['blank', 'dashboard', 'form', 'list-detail'] as const;
export const layoutDirections = ['row', 'column', 'grid'] as const;
export const layoutViewports = ['desktop', 'tablet', 'mobile'] as const;
export const layoutSides = ['left', 'right', 'top', 'bottom'] as const;
export const layoutAlignments = ['start', 'center', 'end', 'stretch'] as const;
export const layoutVerticalPositions = ['start', 'center', 'end'] as const;
export const layoutJustifications = ['start', 'center', 'end', 'space-between'] as const;
export type LayoutKind = typeof layoutKinds[number];
export type LayoutViewport = typeof layoutViewports[number];
export type LayoutSide = typeof layoutSides[number];
const size = z.union([z.number().min(0).max(10_000), z.string().regex(/^(auto|\d+(?:\.\d+)?%)$/)]);
const alignmentFields = {
  align: z.enum(layoutAlignments).optional(),
  justify: z.enum(layoutJustifications).optional(),
  alignSelf: z.enum(layoutAlignments).optional(),
  alignY: z.enum(layoutVerticalPositions).optional(),
};
const projection = z.looseObject({
  direction: z.enum(layoutDirections).optional(), columns: z.number().int().min(1).max(12).optional(),
  padding: z.number().min(0).max(200).optional(), gap: z.number().min(0).max(200).optional(),
  width: size.optional(), height: size.optional(), grow: z.number().min(0).optional(), hidden: z.boolean().optional(),
  ...alignmentFields,
});
export const layoutFields = projection.extend({
  label: z.string().max(150).optional(), placeholder: z.string().max(150).optional(), note: z.string().max(6000).optional(),
  navigate: z.union([docId, z.literal('')]).optional(),
  states: z.array(z.string().min(1).max(50)).max(10).optional(),
  repeat: z.object({ count: z.number().int().min(1).max(30), mode: z.enum(['list', 'grid']).optional() }).optional(),
}).strip();
export type LayoutFields = z.infer<typeof layoutFields>;
export type LayoutNode = LayoutFields & {
  id: string; type: string; children?: LayoutNode[];
  responsive?: Partial<Record<LayoutViewport, z.infer<typeof projection>>>;
};
export function layoutCanContain(node: Pick<LayoutNode, 'type'>) {
  return node.type === 'container' || node.type === 'sidebar' || node.type === 'navbar';
}
export function layoutArrangement(node: LayoutNode, device: LayoutViewport): LayoutFields['direction'] {
  const override = node.responsive?.[device]?.direction;
  const direction = override ?? node.direction ?? (node.type === 'navbar' ? 'row' : layoutCanContain(node) ? 'column' : undefined);
  return device === 'mobile' && !override && direction === 'row' && node.type !== 'navbar' ? 'column' : direction;
}

// Existing authored layouts may carry alignment metadata from before it was editable.
const legacyAlignments = {
  align: alignmentFields.align.catch(undefined),
  justify: alignmentFields.justify.catch(undefined),
  alignSelf: alignmentFields.alignSelf.catch(undefined),
  alignY: alignmentFields.alignY.catch(undefined),
};
const layoutNode: z.ZodType<LayoutNode> = z.lazy(() => layoutFields.loose().extend({
  ...legacyAlignments,
  id: elementId, type: z.string().min(1), children: z.array(layoutNode).optional(),
  responsive: z.partialRecord(z.enum(layoutViewports), projection.extend(legacyAlignments)).optional(),
}));
const modelSchema = z.looseObject({
  version: z.literal(1), root: layoutNode,
  viewports: z.partialRecord(z.enum(layoutViewports), z.string().regex(/^\d{2,4}x\d{2,4}$/)).optional(),
}).superRefine((model, ctx) => {
  const ids = new Set<string>();
  for (const { id } of layoutNodes(model.root)) {
    if (ids.has(id)) ctx.addIssue({ code: 'custom', message: 'Layout block IDs must be unique' });
    ids.add(id);
  }
  if (model.root.type !== 'container') ctx.addIssue({ code: 'custom', message: 'A layout must have a root container' });
});
export type LayoutModel = z.infer<typeof modelSchema>;
export type LayoutDocument = Document & { model: LayoutModel };

export const screenPlanTask = z.object({
  key: elementId, title: z.string().trim().min(1).max(150), requirements: z.string().trim().max(6000).default(''),
  acceptance: z.array(z.string().trim().min(1).max(1000)).min(1).max(30),
  blocks: z.array(elementId).max(20).default([]), after: z.array(elementId).max(20).default([]),
  paths: z.array(z.string().trim().min(1).max(300)).max(20).default([]),
});
export const screenPlan = z.array(screenPlanTask).max(30);
export type ScreenPlanTask = z.infer<typeof screenPlanTask>;

export function layoutDiff(before: LayoutModel, after: LayoutModel) {
  const old = new Map([...layoutNodes(before.root)].map((node) => [node.id, node]));
  const next = [...layoutNodes(after.root)];
  const newIds = new Set(next.map(({ id }) => id));
  function fields({ children, ...node }: LayoutNode) { return { ...node, children: children?.map(({ id }) => id) }; }
  return {
    added: next.filter(({ id }) => !old.has(id)),
    removed: [...old.values()].filter(({ id }) => !newIds.has(id)),
    changed: next.filter((node) => old.has(node.id) && stringify(fields(node), { sortMapEntries: true }) !== stringify(fields(old.get(node.id)!), { sortMapEntries: true })),
  };
}

export function* layoutNodes(root: LayoutNode): Generator<LayoutNode> {
  yield root;
  for (const child of root.children ?? []) yield* layoutNodes(child);
}

function managedLayout(text: string) {
  const block = /^```athena-layout[ \t]*\r?\n([\s\S]*?)\r?\n```[ \t]*\r?$/m.exec(text);
  if (!block) throw new Error('Missing athena-layout block');
  const offset = block.index + block[0].indexOf('\n') + 1;
  return { source: block[1], offset, eol: block[0].includes('\r\n') ? '\r\n' : '\n' };
}

export function readLayout(doc: Document): LayoutDocument {
  return { ...doc, model: modelSchema.parse(parse(managedLayout(doc.body).source)) };
}

export function layoutMarkdown(model: LayoutModel) {
  return '```athena-layout\n' + stringify(modelSchema.parse(model), { lineWidth: 0 }).trimEnd() + '\n```';
}

export function applyLayoutModel(text: string, model: unknown) {
  const next = modelSchema.parse(model);
  const block = managedLayout(text);
  const yaml = parseDocument(block.source);
  const current = modelSchema.parse(yaml.toJS());
  if (!isMap(yaml.contents)) throw new Error('A layout must be a YAML map.');
  const source: YAMLMap = yaml.contents;

  const previous = new Map<string, { model: LayoutNode; source: YAMLMap }>();
  function index(node: LayoutNode, source: unknown) {
    if (!isMap(source)) return;
    previous.set(node.id, { model: node, source });
    const children = source.get('children', true);
    if (isSeq(children)) node.children?.forEach((child, position) => index(child, children.items[position]));
  }
  index(current.root, source.get('root', true));

  let changed = false;
  function setField(map: YAMLMap, key: string, old: unknown, value: unknown) {
    if (JSON.stringify(old) === JSON.stringify(value)) return;
    changed = true;
    if (value === undefined) { map.delete(key); return; }
    const existing = map.get(key, true);
    if (isScalar(existing) && typeof value !== 'object') { existing.value = value; return; }
    const replacement = yaml.createNode(value);
    if (isNode(existing)) {
      replacement.comment = existing.comment;
      replacement.commentBefore = existing.commentBefore;
      replacement.spaceBefore = existing.spaceBefore;
    }
    map.set(key, replacement);
  }

  const knownFields = new Set(['id', 'type', 'responsive', ...Object.keys(layoutFields.shape)]);
  function reconcile(node: LayoutNode): YAMLMap {
    const entry = previous.get(node.id);
    const old = entry?.model as (LayoutNode & Record<string, unknown>) | undefined;
    const source = entry?.source ?? yaml.createNode({}) as YAMLMap;
    for (const key of new Set([...knownFields, ...Object.keys(node)])) {
      if (key !== 'children') setField(source, key, old?.[key], (node as LayoutNode & Record<string, unknown>)[key]);
    }
    const children = node.children?.map(reconcile);
    const existing = source.get('children', true);
    if (children && isSeq(existing)) {
      if (existing.items.length !== children.length || children.some((child, position) => child !== existing.items[position])) {
        changed = true;
        existing.items = children;
      }
    } else if (children || existing !== undefined) setField(source, 'children', existing, children);
    return source;
  }
  const previousRoot = previous.get(current.root.id)?.source;
  const root = reconcile(next.root);
  setField(source, 'viewports', current.viewports, next.viewports);
  if (root !== previousRoot) { source.set('root', root); changed = true; }
  if (!changed) return text;
  modelSchema.parse(yaml.toJS());
  return text.slice(0, block.offset) + yaml.toString({ lineWidth: 0 }).trimEnd().replace(/\r?\n/g, block.eol) + text.slice(block.offset + block.source.length);
}

export function replaceLayoutBlock(text: string, proposed: string) {
  return applyLayoutModel(text, parse(managedLayout(proposed).source));
}

export const layoutEdit = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('add'), parent: elementId, before: elementId.optional(), after: elementId.optional(),
    kind: z.enum(layoutKinds), direction: z.enum(layoutDirections).optional() }),
  z.object({ operation: z.literal('add-beside'), node: elementId, side: z.enum(layoutSides),
    kind: z.enum(layoutKinds), direction: z.enum(layoutDirections).optional(), viewport: z.enum(layoutViewports) }),
  z.object({ operation: z.literal('update'), node: elementId, fields: layoutFields,
    clear: z.array(z.enum(['width', 'height', 'gap', 'padding', 'align', 'justify', 'alignSelf', 'alignY'])).max(8).optional(),
    responsiveSize: z.object({
      viewport: z.enum(layoutViewports),
      width: size.nullable().optional(), height: size.nullable().optional(), grow: z.number().min(0).nullable().optional(),
    }).optional() }),
  z.object({ operation: z.literal('move'), node: elementId, by: z.union([z.literal(-1), z.literal(1)]) }),
  z.object({ operation: z.literal('relocate'), node: elementId, parent: elementId, before: elementId.optional() }),
  z.object({ operation: z.literal('remove'), node: elementId,
    keepTasks: z.array(z.object({ task: docId, base: hashValue })).optional() }),
]);
export type LayoutEdit = z.infer<typeof layoutEdit>;
export type LayoutBlockInput = Pick<Extract<LayoutEdit, { operation: 'add' }>, 'kind' | 'direction'>;

export function layoutBlockPath(node: LayoutNode, id: string, path: (string | number)[] = ['root']): (string | number)[] | undefined {
  if (node.id === id) return path;
  for (const [index, child] of (node.children ?? []).entries()) {
    const match = layoutBlockPath(child, id, [...path, 'children', index]);
    if (match) return match;
  }
}

export function layoutNewBlock(id: string, type: LayoutKind, direction: NonNullable<LayoutFields['direction']> = 'column'): LayoutNode {
  const labels: Record<LayoutKind, string> = { container: 'Section', navbar: 'Navigation', sidebar: 'Sidebar', heading: 'Heading', text: 'Text',
    button: 'Button', input: 'Text input', select: 'Select an option', checkbox: 'Checkbox', card: 'Card', list: 'List', table: 'Table', image: 'Image', divider: '' };
  return { id, type, label: labels[type], ...(type === 'sidebar' || type === 'navbar' ? { children: [] } : {}), ...(type === 'container' ? {
    direction, label: direction === 'row' ? 'Row' : direction === 'grid' ? 'Grid' : labels.container,
    gap: 12, padding: 12, children: [],
  } : {}) };
}

export function editLayoutBlock(text: string, model: LayoutModel, change: LayoutEdit, id: string) {
  const block = managedLayout(text);
  const yaml = parseDocument(block.source);
  const nodeId = change.operation === 'add' ? change.parent : change.node;
  const path = layoutBlockPath(model.root, nodeId);
  if (!path) throw new Error('The layout block no longer exists.');
  if (change.operation === 'add' || change.operation === 'relocate') {
    const destination = change.operation === 'add' ? path : layoutBlockPath(model.root, change.parent)!;
    const parent = yaml.getIn(destination, true);
    if (!isMap(parent)) throw new Error('The destination section no longer exists.');
    const existing: unknown = parent.get('children', true);
    const sequence = isSeq(existing) ? existing : undefined;
    const anchor = change.before ?? (change.operation === 'add' ? change.after : undefined);
    const anchorIndex = anchor ? Number(layoutBlockPath(model.root, anchor)?.at(-1)) : undefined;
    let index = anchorIndex === undefined ? (sequence?.items.length ?? 0) : anchorIndex + (change.before ? 0 : 1);
    let node;
    if (change.operation === 'add') node = yaml.createNode(layoutNewBlock(id, change.kind, change.direction));
    else {
      const from = yaml.getIn(path.slice(0, -1), true);
      const oldIndex = Number(path.at(-1));
      if (!isSeq(from)) throw new Error('The layout block cannot be moved.');
      if (from === sequence && oldIndex < index) index--;
      if (from === sequence && oldIndex === index) return text;
      [node] = from.items.splice(oldIndex, 1);
    }
    if (sequence) sequence.items.splice(index, 0, node);
    else parent.set('children', yaml.createNode([node]));
  } else if (change.operation === 'add-beside') {
    const siblings = yaml.getIn(path.slice(0, -1), true);
    const index = path.at(-1);
    const nodes = [...layoutNodes(model.root)];
    const parent = nodes.find((node) => node.children?.some((child) => child.id === nodeId));
    if (!parent || !layoutCanContain(parent) || !isSeq(siblings) || typeof index !== 'number') {
      throw new Error('The block has no section to place another block beside it.');
    }
    const { side, viewport } = change;
    const direction = side === 'left' || side === 'right' ? 'row' : 'column';
    const before = side === 'left' || side === 'top';
    const arrangement = layoutArrangement(parent, viewport);
    const added = yaml.createNode(layoutNewBlock(id, change.kind, change.direction));
    if (arrangement === direction) {
      siblings.items.splice(index + (before ? 0 : 1), 0, added);
    } else if (parent.type === 'container' && siblings.items.length === 1 && arrangement !== 'grid') {
      const parentPath = path.slice(0, -2);
      const directionPath = viewport === 'desktop' && !parent.responsive?.desktop?.direction
        ? [...parentPath, 'direction'] : [...parentPath, 'responsive', viewport, 'direction'];
      const existing = yaml.getIn(directionPath, true);
      if (isScalar(existing)) existing.value = direction;
      else yaml.setIn(directionPath, direction);
      siblings.items.splice(index + (before ? 0 : 1), 0, added);
    } else {
      const identifiers = new Set([id, ...nodes.map((node) => node.id)]);
      let groupId = id.slice(0, 58) + '-group';
      for (let counter = 2; identifiers.has(groupId); counter++) {
        const suffix = '-group-' + counter;
        groupId = id.slice(0, 64 - suffix.length) + suffix;
      }
      const settings = { ...layoutNewBlock(groupId, 'container', direction), padding: 0 };
      const anchor = siblings.items[index];
      const children = before ? [added, anchor] : [anchor, added];
      const responsive = viewport === 'mobile' && direction === 'row' ? { mobile: { direction } } : undefined;
      siblings.items[index] = yaml.createNode({ ...settings, ...(responsive && { responsive }), children });
    }
  } else if (change.operation === 'update') {
    for (const key of change.clear ?? []) yaml.deleteIn([...path, key]);
    for (const [key, value] of Object.entries(change.fields)) {
      const fieldPath = [...path, key];
      const existing = yaml.getIn(fieldPath, true);
      if (value === undefined || value === '') yaml.deleteIn(fieldPath);
      else if (isScalar(existing) && typeof value !== 'object') existing.value = value;
      else yaml.setIn(fieldPath, value);
    }
    if (change.responsiveSize) {
      const { viewport, ...fields } = change.responsiveSize;
      const viewportPath = [...path, 'responsive', viewport];
      for (const [key, value] of Object.entries(fields)) {
        if (value === undefined) continue;
        const fieldPath = [...viewportPath, key];
        const existing = yaml.getIn(fieldPath, true);
        if (value === null) { if (existing !== undefined) yaml.deleteIn(fieldPath); }
        else if (isScalar(existing)) existing.value = value;
        else yaml.setIn(fieldPath, value);
      }
    }
  } else if (change.operation === 'remove') yaml.deleteIn(path);
  else {
    const sequence = yaml.getIn(path.slice(0, -1), true);
    const index = path.at(-1);
    if (!isSeq(sequence) || typeof index !== 'number' || !sequence.items.at(index + change.by) || index + change.by < 0) return text;
    const [node] = sequence.items.splice(index, 1);
    sequence.items.splice(index + change.by, 0, node);
  }
  modelSchema.parse(yaml.toJS());
  return text.slice(0, block.offset) + yaml.toString({ lineWidth: 0 }).trimEnd().replace(/\r?\n/g, block.eol) + text.slice(block.offset + block.source.length);
}

export function makeLayout(template: typeof layoutTemplates[number]): LayoutModel {
  const node = (id: string, type: LayoutKind, label: string, extra: Partial<LayoutNode> = {}): LayoutNode => ({ id, type, label, ...extra });
  const header = node('navigation', 'navbar', 'Navigation');
  const children: Record<typeof layoutTemplates[number], LayoutNode[]> = {
    blank: [],
    dashboard: [header, node('dashboard', 'container', 'Dashboard content', { direction: 'column', gap: 18, children: [
      node('page-title', 'heading', 'Overview'), node('metrics', 'container', 'Metrics', { direction: 'grid', columns: 3, children: [
        node('metric-primary', 'card', 'Primary metric'), node('metric-secondary', 'card', 'Secondary metric'), node('metric-tertiary', 'card', 'Supporting metric'),
      ] }),
      node('activity', 'table', 'Recent activity'),
    ] })],
    form: [node('intro', 'heading', 'Create a record'), node('details', 'container', 'Record details', { direction: 'column', gap: 12, children: [
      node('name', 'input', 'Name', { placeholder: 'Enter a name' }), node('category', 'select', 'Category'), node('submit', 'button', 'Save changes'),
    ] })],
    'list-detail': [header, node('content', 'container', 'Browse and inspect', { direction: 'row', gap: 20, children: [
      node('items', 'list', 'Items', { width: '35%' }), node('details', 'card', 'Item details', { grow: 1 }),
    ] })],
  };
  return { version: 1, viewports: { desktop: '1440x900', tablet: '834x1112', mobile: '390x844' },
    root: { id: 'root', type: 'container', direction: 'column', gap: 16, padding: 20, children: children[template] } };
}

export function layoutContext(layout: LayoutDocument, anchor?: string) {
  const root = anchor ? [...layoutNodes(layout.model.root)].find(({ id }) => id === anchor) : layout.model.root;
  if (!root) return null;
  const rows = (node: LayoutNode, depth: number): string[] => {
    const details = [node.direction, node.columns ? `${node.columns} columns` : '', node.width !== undefined ? `width ${node.width}` : '',
      node.repeat ? `repeat ${node.repeat.count}` : '', node.states?.length ? `states ${node.states.join(', ')}` : '',
      node.placeholder ? `placeholder “${node.placeholder}”` : '', node.navigate ? `opens ${node.navigate}` : ''].filter(Boolean);
    const line = '  '.repeat(depth) + '- ' + (node.label || node.type) + ' [' + node.id + ', ' + [node.type, ...details].join(', ') + ']' + (node.note ? ' — ' + node.note : '');
    return [line, ...(node.children ?? []).flatMap((child) => rows(child, depth + 1))];
  };
  const viewports = Object.entries(layout.model.viewports ?? {}).map(([name, size]) => `${name} ${size}`).join(', ');
  return [layout.path + '#' + root.id, ...(viewports ? ['Viewports: ' + viewports] : []), ...rows(root, 0)].join('\n');
}
