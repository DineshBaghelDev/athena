import { useEffect, useEffectEvent, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { ArrowDown, ArrowRight, ArrowUp, Check, ChevronDown, ChevronRight, CirclePlus, Clipboard, CornerLeftUp, Eye, Files, Link2, Monitor, PanelRight, PanelsTopLeft, Pencil, Plus, Smartphone, Tablet, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { BlockPalette, LayoutDragContext, Wireframe, blockKinds, layoutGripId, nodeTitle, type LayoutDragItem, type Placement } from './layout-canvas';
import { sidebarMinWidth, type WireDimensions } from './wire-sizing';
import { layoutAlignments, layoutArrangement, layoutCanContain, layoutDiff, layoutDirections, layoutFields, layoutJustifications, layoutKinds, layoutVerticalPositions,
  layoutNodes, layoutTemplates, layoutViewports, type LayoutBlockInput, type LayoutDocument, type LayoutEdit, type LayoutFields, type LayoutKind,
  type LayoutNode, type LayoutSide, type LayoutViewport } from '../../../../packages/core/src/layout.ts';
import { stageLabels, type Document, type Proposal, type Task, type Workspace } from '../../../../packages/core/src/workspace.ts';
import { layoutRemovalTasks, type Action } from '../../../../packages/core/src/workflow.ts';

type Write = (action: Action) => Promise<string | null>;
const templates = { blank: 'Blank', dashboard: 'Dashboard', form: 'Form', 'list-detail': 'List and detail' } as const;
const devices = { desktop: Monitor, tablet: Tablet, mobile: Smartphone };
const availableStates = ['default', 'loading', 'empty', 'error', 'disabled'];
const docsIn = (workspace: Workspace) => workspace.documents.filter(({ type }) => type === 'doc');

export function NewLayout({ brief, onSave, onClose, saving }: { brief?: Document; onSave: Write; onClose: () => void; saving: boolean }) {
  const [title, setTitle] = useState('');
  const [template, setTemplate] = useState<(typeof layoutTemplates)[number]>('blank');
  return <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
    <DialogContent>
      <DialogHeader><DialogTitle>New layout</DialogTitle><DialogDescription>{brief ? 'Design a screen for ' + brief.title + '.' : 'Start with an empty screen or a template.'}</DialogDescription></DialogHeader>
      <form className="layout-form" onSubmit={async (event) => {
        event.preventDefault();
        if (title.trim() && await onSave({ type: 'create-layout', title, template, brief: brief?.id })) onClose();
      }}>
        <label className="field-label">Screen name<Input required autoFocus value={title} maxLength={150} placeholder="e.g. Project overview" onChange={(event) => setTitle(event.target.value)} /></label>
        <Choice label="Starting layout" value={template} options={layoutTemplates.map((id) => [id, templates[id]])} onChange={(value) => setTemplate(value as typeof template)} />
        <DialogFooter><Button type="submit" disabled={!title.trim() || saving}>Create layout</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

function Choice({ label, value, options, onChange }: { label: string; value: string; options: ReadonlyArray<readonly [string, string]>; onChange: (value: string) => void }) {
  return <div className="field-label">{label}<DropdownMenu>
    <DropdownMenuTrigger asChild><Button type="button" variant="outline" size="sm" className="layout-select" aria-label={label}>
      <span>{options.find(([id]) => id === value)?.[1] ?? value}</span><ChevronDown /></Button></DropdownMenuTrigger>
    <DropdownMenuContent align="start"><DropdownMenuRadioGroup value={value} onValueChange={onChange}>
      {options.map(([id, name]) => <DropdownMenuRadioItem key={id} value={id}>{name}</DropdownMenuRadioItem>)}
    </DropdownMenuRadioGroup></DropdownMenuContent>
  </DropdownMenu></div>;
}

function ScreenSettings({ workspace, layout, save, close, saving }: { workspace: Workspace; layout: LayoutDocument; save: Write; close: () => void; saving: boolean }) {
  const docs = docsIn(workspace);
  const [title, setTitle] = useState(layout.title);
  const [brief, setBrief] = useState(() => docs.find(({ id }) => layout.links.includes(id))?.id ?? '');
  const [base] = useState(layout.hash);
  return <Dialog open onOpenChange={(open) => { if (!open && !saving) close(); }}><DialogContent>
    <DialogHeader><DialogTitle>Screen details</DialogTitle><DialogDescription>The linked brief travels with tasks from this screen.</DialogDescription></DialogHeader>
    <form className="layout-form" onSubmit={async (event) => { event.preventDefault(); if (await save({ type: 'describe-layout', target: layout.id, base, title, brief: brief || null })) close(); }}>
      <label className="field-label">Screen name<Input required value={title} maxLength={150} onChange={(event) => setTitle(event.target.value)} /></label>
      <Choice label="Linked brief" value={brief} onChange={setBrief} options={[[ '', 'No linked brief' ], ...docs.map(({ id, title }) => [id, title] as const)]} />
      <DialogFooter><Button type="submit" disabled={saving || !title.trim() || base !== layout.hash}>Save details</Button></DialogFooter>
    </form>
  </DialogContent></Dialog>;
}

function AddBlock({ add, disabled }: { add: (type: LayoutKind) => void; disabled: boolean }) {
  return <DropdownMenu><DropdownMenuTrigger asChild><Button type="button" size="sm" variant="outline" disabled={disabled}><Plus />Add block</Button></DropdownMenuTrigger>
    <DropdownMenuContent align="start" className="layout-block-menu">{layoutKinds.map((type) => <DropdownMenuItem key={type} onSelect={() => add(type)}>{blockKinds[type].label}</DropdownMenuItem>)}</DropdownMenuContent>
  </DropdownMenu>;
}

type BlockForm = { label: string; note: string; navigate: string; direction: string; columns: number; gap: string; padding: string;
  width: string; height: string; placeholder: string; states: string[]; repeat: number; repeatMode: 'list' | 'grid';
  align: string; justify: string; alignSelf: string; alignY: string };
export type LayoutBlockDraft = { initial: BlockForm; values: BlockForm };

function sizeViewport(node: LayoutNode, device: LayoutViewport): LayoutViewport | undefined {
  const desktop = node.responsive?.desktop;
  return device !== 'desktop' || desktop?.width !== undefined || desktop?.height !== undefined || desktop?.grow !== undefined ? device : undefined;
}

function blockForm(node: LayoutNode, viewport?: LayoutViewport): BlockForm {
  const sizing = viewport ? node.responsive?.[viewport] : node;
  return { label: node.label ?? '', note: node.note ?? '', navigate: node.navigate ?? '',
    direction: node.direction ?? (node.type === 'navbar' ? 'row' : 'column'), columns: node.columns ?? 3, gap: String(node.gap ?? ''), padding: String(node.padding ?? ''),
    width: String(sizing?.width ?? ''), height: String(sizing?.height ?? ''), placeholder: node.placeholder ?? '',
    states: node.states ?? [], repeat: node.repeat?.count ?? 1, repeatMode: node.repeat?.mode ?? 'list',
    align: node.align ?? '', justify: node.justify ?? '', alignSelf: node.alignSelf ?? '', alignY: node.alignY ?? '' };
}

const layoutSize = (raw: string) => /^\d+(?:\.\d+)?$/.test(raw) ? Number(raw) : raw || undefined;

function editedFields(initial: BlockForm, values: BlockForm) {
  return (Object.keys(values) as (keyof BlockForm)[]).filter((key) => JSON.stringify(initial[key]) !== JSON.stringify(values[key]));
}

type BlockPatch = Pick<Extract<LayoutEdit, { operation: 'update' }>, 'fields' | 'clear' | 'responsiveSize'>;
const alignmentNames = { start: 'Start', center: 'Center', end: 'End', stretch: 'Stretch', 'space-between': 'Space between' };
const alignOptions: ReadonlyArray<readonly [string, string]> = [['', 'Default'], ...layoutAlignments.map((key) => [key, alignmentNames[key]] as const)];
const justifyOptions: ReadonlyArray<readonly [string, string]> = [['', 'Default'], ...layoutJustifications.map((key) => [key, alignmentNames[key]] as const)];
const verticalNames = { start: 'Top', center: 'Center', end: 'Bottom' };
const verticalOptions: ReadonlyArray<readonly [string, string]> = [['', 'Default'], ...layoutVerticalPositions.map((key) => [key, verticalNames[key]] as const)];

function blockPatch(node: LayoutNode, viewport: LayoutViewport | undefined, values: BlockForm, edited: (keyof BlockForm)[]): BlockPatch {
  const { label, note, navigate, direction, columns, gap, padding, width, height, placeholder, states, repeat, repeatMode, align, justify, alignSelf, alignY } = values;
  const preferredWidth = layoutSize(width.trim());
  const formFields: LayoutFields = { label, note, navigate, placeholder, states, repeat: { count: repeat, mode: repeatMode },
    width: node.type === 'sidebar' && typeof preferredWidth === 'number' ? Math.max(sidebarMinWidth, preferredWidth) : preferredWidth,
    height: layoutSize(height.trim()), direction: direction as LayoutFields['direction'], columns,
    gap: gap ? Number(gap) : undefined, padding: padding ? Number(padding) : undefined,
    align: (align || undefined) as LayoutFields['align'], justify: (justify || undefined) as LayoutFields['justify'],
    alignSelf: (alignSelf || undefined) as LayoutFields['alignSelf'], alignY: (alignY || undefined) as LayoutFields['alignY'] };
  const baseEdits = edited.filter((key): key is Exclude<keyof BlockForm, 'repeatMode'> =>
    key !== 'repeatMode' && (!viewport || (key !== 'width' && key !== 'height')));
  if (edited.includes('repeatMode') && !baseEdits.includes('repeat')) baseEdits.push('repeat');
  const fields: LayoutFields = Object.fromEntries(baseEdits.map((key) => [key, formFields[key]]));
  const clear = (['width', 'height', 'gap', 'padding', 'align', 'justify', 'alignSelf', 'alignY'] as const)
    .filter((key) => baseEdits.includes(key) && formFields[key] === undefined);
  const responsiveSize = viewport ? { viewport,
    ...(edited.includes('width') ? { width: formFields.width ?? null } : {}),
    ...(edited.includes('height') ? { height: formFields.height ?? null } : {}),
  } : undefined;
  return { fields, clear, responsiveSize };
}

function validBlockPatch(patch: BlockPatch) {
  const { width, height } = patch.responsiveSize ?? {};
  return layoutFields.safeParse(patch.fields).success
    && layoutFields.safeParse({ width: width ?? undefined, height: height ?? undefined }).success;
}

function draftTarget(workspace: Workspace, key: string) {
  const [id, block, viewportName] = key.split(/[#/]/);
  const device = layoutViewports.find((value) => value === viewportName);
  const layout = workspace.layouts.find((entry) => entry.id === id);
  const node = layout && [...layoutNodes(layout.model.root)].find((entry) => entry.id === block);
  if (device && layout && node) return { device, layout, node };
}

export function useLayoutAutosave(workspace: Workspace | null, busy: boolean, drafts: Record<string, LayoutBlockDraft>,
  setDrafts: Dispatch<SetStateAction<Record<string, LayoutBlockDraft>>>,
  perform: (action: Action) => Promise<{ workspace: Workspace } | null>) {
  const failed = useRef(new WeakSet<LayoutBlockDraft>());
  useEffect(() => {
    if (!workspace || busy) return;
    // Save a single draft at a time against the latest workspace hash.
    for (const [key, draft] of Object.entries(drafts)) {
      if (failed.current.has(draft)) continue;
      const target = draftTarget(workspace, key);
      if (!target) continue;
      const { layout, node, device } = target;
      const viewport = sizeViewport(node, device);
      const saved = blockForm(node, viewport);
      const edited = editedFields(draft.initial, draft.values);
      if (!edited.length) {
        setDrafts((all) => {
          if (all[key] !== draft) return all;
          const remaining = { ...all };
          delete remaining[key];
          return remaining;
        });
        return;
      }
      if (edited.some((field) => JSON.stringify(draft.initial[field]) !== JSON.stringify(saved[field]))) continue;
      const patch = blockPatch(node, viewport, draft.values, edited);
      if (!validBlockPatch(patch)) continue;
      const timer = window.setTimeout(async () => {
        const result = await perform({ type: 'edit-layout', target: layout.id, base: layout.hash,
          change: { operation: 'update', node: node.id, ...patch } });
        if (!result) { failed.current.add(draft); return; }
        setDrafts((all) => {
          const latest = all[key];
          if (!latest) return all;
          const remaining = { ...all };
          delete remaining[key];
          const updated = draftTarget(result.workspace, key);
          if (!updated || latest === draft) return remaining;
          const initial = blockForm(updated.node, sizeViewport(updated.node, updated.device));
          const values = { ...initial, ...Object.fromEntries(editedFields(draft.values, latest.values).map((field) => [field, latest.values[field]])) };
          if (editedFields(initial, values).length) remaining[key] = { initial, values };
          return remaining;
        });
      }, 300);
      return () => window.clearTimeout(timer);
    }
  }, [workspace, busy, drafts, perform, setDrafts]);
}

function previewBlock(node: LayoutNode, device: LayoutViewport, draftFor: (id: string) => LayoutBlockDraft | undefined): LayoutNode {
  const draft = draftFor(node.id);
  const children = node.children?.map((child) => previewBlock(child, device, draftFor));
  const block = children?.some((child, index) => child !== node.children?.[index]) ? { ...node, children } : node;
  if (!draft) return block;
  const viewport = sizeViewport(node, device);
  const saved = blockForm(node, viewport);
  const keys = editedFields(draft.initial, draft.values);
  if (keys.some((key) => JSON.stringify(draft.initial[key]) !== JSON.stringify(saved[key]))) return block;
  const { fields, clear, responsiveSize } = blockPatch(node, viewport, draft.values, keys);
  const valid = layoutFields.safeParse(fields);
  if (!valid.success) return block;
  const next = { ...block, ...valid.data };
  for (const key of clear ?? []) delete next[key];
  if (responsiveSize) {
    const { viewport: key, width, height } = responsiveSize;
    if (!layoutFields.safeParse({ width: width ?? undefined, height: height ?? undefined }).success) return block;
    const overrides = { ...block.responsive?.[key] };
    if (width === null) delete overrides.width;
    else if (width !== undefined) overrides.width = width;
    if (height === null) delete overrides.height;
    else if (height !== undefined) overrides.height = height;
    next.responsive = { ...block.responsive, [key]: overrides };
  }
  return next;
}

function BlockDetails({ node, parent, layout, workspace, device, saving, autofocus, draft, onDraft, error }: {
  node: LayoutNode; parent?: LayoutNode; layout: LayoutDocument; workspace: Workspace; device: LayoutViewport;
  saving: boolean; autofocus?: boolean; draft?: LayoutBlockDraft; error: string; onDraft: (value?: LayoutBlockDraft) => void }) {
  const viewport = sizeViewport(node, device);
  const current = blockForm(node, viewport);
  const initial = draft?.initial ?? current;
  const edited = draft ? editedFields(initial, draft.values) : [];
  const values = { ...current, ...Object.fromEntries(edited.map((key) => [key, draft?.values[key]])) };
  const stale = edited.some((key) => JSON.stringify(initial[key]) !== JSON.stringify(current[key]));
  function update<K extends keyof BlockForm>(key: K, value: BlockForm[K]) {
    const next = { ...values, [key]: value };
    onDraft(editedFields(current, next).length || saving ? { initial: current, values: next } : undefined);
  }
  const container = layoutCanContain(node);
  const parentArrangement = parent && layoutArrangement(parent, device);
  const valid = !draft || validBlockPatch(blockPatch(node, viewport, values, edited));
  return <div className="layout-form block-properties">
    {stale && <div className="workspace-error" role="status"><p>This screen changed since these fields loaded. Reload the latest values to continue editing.</p>
      <Button type="button" size="sm" variant="outline" onClick={() => onDraft()}>Reload latest values</Button></div>}
    <fieldset disabled={stale} className="layout-block-fields">
    <label className="field-label">Label<Input autoFocus={autofocus} maxLength={150} value={values.label} onChange={(event) => update('label', event.target.value)} /></label>
    {parentArrangement && <div className="layout-field-row">
      {parentArrangement !== 'row' && <Choice label="Horizontal position" value={values.alignSelf}
        onChange={(value) => update('alignSelf', value)} options={alignOptions} />}
      <Choice label="Vertical position" value={values.alignY} onChange={(value) => update('alignY', value)} options={verticalOptions} />
    </div>}
    {(values.alignY === 'center' || values.alignY === 'end') && parent && parent.height === undefined &&
      parent.responsive?.[device]?.height === undefined && <p className="layout-size-hint">Set the parent’s height if it needs more room for vertical positioning.</p>}
    {['input', 'select'].includes(node.type) && <label className="field-label">Placeholder<Input maxLength={150} value={values.placeholder} onChange={(event) => update('placeholder', event.target.value)} /></label>}
    {container && <>
      <Choice label="Arrangement" value={values.direction} onChange={(value) => update('direction', value)} options={layoutDirections.map((id) => [id, ({ row: 'Row', column: 'Stack', grid: 'Grid' })[id]])} />
      {values.direction === 'grid' && <label className="field-label">Columns<Input type="number" min={1} max={12} value={values.columns} onChange={(event) => update('columns', Number(event.target.value))} /></label>}
      <div className="layout-field-row">
        <Choice label={values.direction === 'row' ? 'Vertical alignment' : 'Horizontal alignment'} value={values.align}
          onChange={(value) => update('align', value)} options={alignOptions} />
        {values.direction !== 'grid' && <Choice label={values.direction === 'row' ? 'Horizontal distribution' : 'Vertical distribution'} value={values.justify}
          onChange={(value) => update('justify', value)} options={justifyOptions} />}
      </div>
      <div className="layout-field-row"><label className="field-label">Gap<Input type="number" min={0} max={200} value={values.gap} placeholder="Default" onChange={(e) => update('gap', e.target.value)} /></label>
        <label className="field-label">Padding<Input type="number" min={0} max={200} value={values.padding} placeholder="Default" onChange={(e) => update('padding', e.target.value)} /></label></div>
    </>}
    <div className="layout-field-row">
      {(['width', 'height'] as const).filter((axis) => axis === 'height' || node.id !== layout.model.root.id).map((axis) => <label key={axis} className="field-label layout-size-field">{axis === 'width' ? 'Width' : 'Height'}
        <Input value={values[axis]} placeholder={viewport ? 'Inherit' : 'Auto'} pattern="auto|[0-9]+(?:\.[0-9]+)?%?" onChange={(event) => update(axis, event.target.value)} />
      </label>)}
    </div>
    {node.type === 'sidebar' && <p className="layout-size-hint">Sidebar width starts at {sidebarMinWidth} px when space allows.</p>}
    {viewport && <p className="layout-size-hint">Sizes for {viewport}. An empty field inherits the base size.</p>}
    {!container && <label className="field-label">Repeat<Input type="number" min={1} max={30} value={values.repeat} onChange={(event) => update('repeat', Number(event.target.value))} /></label>}
    {!container && values.repeat > 1 && <Choice label="Repeat layout" value={values.repeatMode} options={[[ 'list', 'List' ], [ 'grid', 'Grid' ]]}
      onChange={(value) => update('repeatMode', value === 'grid' ? 'grid' : 'list')} />}
    {['button', 'card'].includes(node.type) && <Choice label="Opens screen" value={values.navigate} onChange={(value) => update('navigate', value)} options={[[ '', 'No destination' ],
      ...workspace.layouts.filter(({ id }) => id !== layout.id).map(({ id, title }) => [id, title] as const)]} />}
    <label className="field-label">Implementation notes<Textarea value={values.note} maxLength={6000} placeholder="Describe what should happen" onChange={(e) => update('note', e.target.value)} /></label>
    <fieldset className="layout-states"><legend>States to cover</legend>{availableStates.slice(1).map((state) => <Button key={state} type="button" size="xs" variant="outline"
      aria-pressed={values.states.includes(state)} onClick={() => update('states', values.states.includes(state) ? values.states.filter((item) => item !== state) : [...values.states, state])}>{state}</Button>)}</fieldset>
    </fieldset>
    {!!edited.length && !stale && <div className="layout-property-actions">
      <span role="status">{!valid ? 'Enter valid block values.' : error && !saving ? 'Changes pending' : 'Saving changes…'}</span>
      {valid && error && !saving && draft && <Button type="button" variant="outline" size="xs" onClick={() => onDraft({ ...draft })}>Retry</Button>}
      <Button type="button" variant="ghost" size="xs" disabled={saving} onClick={() => onDraft()}>Discard</Button>
    </div>}
  </div>;
}

type LayoutSurfaceProps = {
  workspace: Workspace; layout?: LayoutDocument; onCreate: () => void; onDoc: (id: string) => void;
  onScreen: (id: string, previewDevice?: LayoutViewport) => void; onTask: (id: string) => void;
  block?: string; onConnect: () => void; save: Write; saving: boolean; error: string;
  initialTab: 'block' | 'work';
  previewDevice?: LayoutViewport;
  blockDrafts: Record<string, LayoutBlockDraft>; onDraft: (keys: string[], draft?: LayoutBlockDraft) => void;
};
type Removal = {
  node: LayoutNode; parent: string; base: string;
  tasks: Pick<Task, 'id' | 'title' | 'hash'>[];
};

export function LayoutSurface({ workspace, layout, block, initialTab, previewDevice, onCreate, onDoc, onScreen, onTask, onConnect, save, saving, error, blockDrafts, onDraft }: LayoutSurfaceProps) {
  if (!layout) return <><header className="surface-bar"><div className="surface-title"><h1>Layouts</h1></div><Button size="sm" onClick={onCreate}><Plus />New layout</Button></header>
    <div className="surface-empty"><PanelsTopLeft /><h2>No screens yet</h2><p>Lay out a screen and turn it into work for an agent.</p><Button variant="outline" onClick={onConnect}>Connect an agent</Button></div></>;
  return <LayoutEditor key={layout.id + ':' + (block ?? '') + ':' + initialTab} {...{ workspace, layout, block, initialTab, previewDevice, onCreate, onDoc, onScreen, onTask, onConnect, save, saving, error, blockDrafts, onDraft }} />;
}

function LayoutEditor({ workspace, layout, block, initialTab, previewDevice, onCreate, onDoc, onScreen, onTask, onConnect, save, saving, error, blockDrafts, onDraft }:
  LayoutSurfaceProps & { layout: LayoutDocument }) {
  const root = layout.model.root;
  const [selected, select] = useState(block ?? root.id);
  const [device, setDevice] = useState<LayoutViewport>(previewDevice ?? 'desktop');
  const [state, setState] = useState('default');
  const [preview, setPreview] = useState(!!previewDevice);
  const [tab, setTab] = useState(initialTab);
  const [settings, setSettings] = useState(false);
  const [remove, setRemove] = useState<Removal | null>(null);
  const [showDetails, setShowDetails] = useState(true);
  const [showOutline, setShowOutline] = useState(false);
  const [handoff, setHandoff] = useState(false);
  const [copied, setCopied] = useState('');
  const [focusBlock, setFocusBlock] = useState<string | null>(null);
  const [focusGrip, setFocusGrip] = useState<{ id: string } | null>(null);
  useEffect(() => {
    if (focusGrip) document.getElementById(layoutGripId(focusGrip.id))?.focus({ preventScroll: true });
  }, [focusGrip]);
  function selectBlock(id: string) { select(id); setTab('block'); }
  const nodes = [...layoutNodes(root)];
  const active = nodes.find(({ id }) => id === selected) ?? root;
  const draftKey = (id: string, viewport = device) => layout.id + '#' + id + '/' + viewport;
  const draftRoot = previewBlock(root, device, (id) => blockDrafts[draftKey(id)]);
  const displayedLayout = draftRoot === root ? layout : { ...layout, model: { ...layout.model, root: draftRoot } };
  const parent = nodes.find((node) => node.children?.some(({ id }) => id === active.id));
  const siblings = parent?.children ?? [];
  const position = siblings.findIndex(({ id }) => id === active.id);
  const brief = docsIn(workspace).find(({ id }) => layout.links.includes(id));
  const tasks = workspace.tasks.filter((task) => task.links.some((ref) => ref === layout.id || ref.startsWith(layout.id + '#')));
  const drafts = tasks.filter(({ status }) => status === 'draft');
  const destinations = [...new Set(nodes.flatMap(({ navigate }) => navigate ? [navigate] : []))];
  const planNodes = (active.id === root.id ? root.children ?? [] : [active]).filter(({ type }) => type !== 'divider');
  const unplanned = planNodes.filter(({ id }) => !tasks.some((task) => task.links.includes(layout.id + '#' + id)));
  const planningPrompt = `Plan the ${layout.title} screen in Athena. Use read_layout with id ${layout.id}.` +
    (brief ? ` Read the linked brief with read_document and id ${brief.id}.` : ' Ask a concise question if a missing decision would change the design.') +
    ' Propose the wireframe and small implementation tasks with create_plan using the layout hash. Attach each task to block IDs, record dependencies, and give each task observable acceptance checks. Include relevant mobile and loading, empty, and error behavior. Wait for human approval before starting implementation.';
  const change = (patch: Extract<Action, { type: 'edit-layout' }>['change'], base = layout.hash) => save({ type: 'edit-layout', target: layout.id, base, change: patch });
  async function add(block: LayoutBlockInput) {
    const holder = layoutCanContain(active) ? active : parent && layoutCanContain(parent) ? parent : root;
    const added = await change({ operation: 'add', parent: holder.id, after: holder === parent ? active.id : undefined, ...block });
    if (added) { selectBlock(added); setFocusBlock(added); }
  }
  async function addBeside(id: string, side: LayoutSide, block: LayoutBlockInput, base: string) {
    const added = await change({ operation: 'add-beside', node: id, side, viewport: device, ...block }, base);
    if (added) { selectBlock(added); setFocusBlock(added); }
  }
  async function place(item: LayoutDragItem, target: Placement, base: string, keyboard: boolean) {
    const saved = await change('kind' in item ? { operation: 'add', kind: item.kind, direction: item.direction, ...target }
      : { operation: 'relocate', node: item.node.id, ...target }, base);
    if (saved) {
      selectBlock(saved);
      setFocusBlock(null);
      if (keyboard) setFocusGrip({ id: saved });
    }
  }
  function resize(id: string, dimensions: WireDimensions, base: string) {
    const node = nodes.find((entry) => entry.id === id);
    if (!node) return;
    const viewport = sizeViewport(node, device);
    const grow = node.responsive?.[device]?.grow ?? node.grow;
    const fields = { ...dimensions, ...(dimensions.width !== undefined && grow ? { grow: 0 } : {}) };
    void change({ operation: 'update', node: id, fields: viewport ? {} : fields,
      responsiveSize: viewport ? { ...fields, viewport } : undefined }, base);
  }
  async function plan() {
    if (await save({ type: 'plan-layout', target: layout.id, base: layout.hash, node: active.id })) openWorkPlan();
  }
  function openWorkPlan() { setTab('work'); setShowDetails(true); }
  function confirmRemoval() {
    if (!parent) return;
    setRemove({ node: active, parent: parent.id, base: layout.hash,
      tasks: layoutRemovalTasks(workspace, layout, active).map(({ id, title, hash }) => ({ id, title, hash })) });
  }
  const deleteSelection = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== 'Delete' || event.defaultPrevented || event.repeat || event.ctrlKey || event.metaKey || event.altKey
      || preview || saving || !parent || document.querySelector('[role="dialog"], [role="menu"], .layout-drag-surface[data-dragging="true"]')) return;
    if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable], [role="textbox"]')) return;
    event.preventDefault();
    confirmRemoval();
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => deleteSelection(event);
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, []);
  async function removeBlock() {
    if (!remove) return;
    const saved = await change({ operation: 'remove', node: remove.node.id,
      keepTasks: remove.tasks.map(({ id, hash }) => ({ task: id, base: hash })) }, remove.base);
    if (saved) {
      onDraft([...layoutNodes(remove.node)].flatMap(({ id }) => layoutViewports.map((viewport) => draftKey(id, viewport))));
      selectBlock(remove.parent);
      setRemove(null);
    }
  }
  function outline(node: LayoutNode, depth = 0): ReactNode {
    return <div key={node.id}>
      <Button variant="ghost" size="sm" className="layout-outline-row" aria-pressed={active.id === node.id} style={{ paddingLeft: 8 + depth * 12 }} onClick={() => { selectBlock(node.id); setShowOutline(false); }}>
        {node.children?.length ? <ChevronRight /> : <span className="outline-spacer" />}<span>{node === root ? 'Screen' : nodeTitle(node)}</span>
      </Button>{node.children?.map((child) => outline(child, depth + 1))}
    </div>;
  }
  return <>
    <header className="surface-bar">
      <div className="surface-title"><h1>{layout.title}</h1>{brief && <Button size="xs" variant="link" className="layout-brief" onClick={() => onDoc(brief.id)}><Link2 />{brief.title}</Button>}</div>
      <div className="toolbar-actions"><Button variant="ghost" size="icon-sm" onClick={() => setSettings(true)} aria-label="Edit screen details"><Pencil /></Button>
        <Button variant="outline" size="sm" onClick={onCreate}><Plus />New layout</Button></div>
    </header>
    <div className="layout-toolbar">
      {!preview && <><AddBlock add={(kind) => void add({ kind })} disabled={saving} />
        <Button variant="ghost" size="icon-sm" aria-label="Outline" aria-pressed={showOutline} onClick={() => setShowOutline((open) => !open)}><Files /></Button>
        <Button variant="ghost" size="icon-sm" aria-expanded={showDetails} aria-controls="layout-details"
          aria-label={showDetails ? 'Hide layout details' : 'Show layout details'} title={showDetails ? 'Hide layout details' : 'Show layout details'}
          onClick={() => setShowDetails((open) => !open)}><PanelRight /></Button></>}
      <ToggleGroup type="single" size="sm" variant="outline" value={device} aria-label="Preview device" onValueChange={(value) => { if (value) setDevice(value as LayoutViewport); }}>
        {Object.entries(devices).map(([key, Icon]) => <ToggleGroupItem key={key} value={key} aria-label={key + ' viewport'} title={key}><Icon /></ToggleGroupItem>)}
      </ToggleGroup>
      <Button variant="ghost" size="sm" aria-pressed={preview} onClick={() => { setPreview(!preview); setShowOutline(false); }}><Eye />{preview ? 'Edit' : 'Preview'}</Button>
      {!preview && <Button size="sm" className="layout-plan" variant={tasks.length ? 'outline' : 'default'} disabled={saving || (!unplanned.length && !tasks.length)}
        onClick={() => { if (unplanned.length) void plan(); else openWorkPlan(); }}>{unplanned.length ? 'Plan tasks' : 'Work plan'}</Button>}
      {!preview && <Button variant="ghost" size="sm" onClick={() => { setCopied(''); setHandoff(true); }}>Plan with an agent</Button>}
    </div>
    <LayoutDragContext base={layout.hash} disabled={saving || preview} onPlace={(...args) => void place(...args)}>
    <div className="layout-workspace" data-preview={preview} data-editing={!preview} data-details={showDetails}>
      {!preview && <BlockPalette disabled={saving} onAdd={(block) => void add(block)} />}
      <div className="layout-stage">
        {showOutline && <div className="layout-outline" aria-label="Screen structure">{outline(root)}</div>}
        {preview && nodes.some((node) => node.states?.length) && <div className="layout-state-control"><Choice label="Preview state" value={state} onChange={setState}
          options={availableStates.filter((item) => item === 'default' || nodes.some((node) => node.states?.includes(item))).map((item) => [item, item])} /></div>}
        <Wireframe layout={displayedLayout} device={device} state={preview ? state : 'default'} navigate={(id) => onScreen(id, device)} interactive={preview}
          screenIds={preview ? new Set(workspace.layouts.map(({ id }) => id)) : undefined}
          edit={preview ? undefined : { selected: active.id, select: selectBlock, disabled: saving, resize, addBeside: (...args) => void addBeside(...args) }} />
      </div>
      {!preview && showDetails && <aside id="layout-details" className="layout-inspector" data-tab={tab} aria-label="Layout details">
        <div className="layout-inspector-tabs" role="group" aria-label="Layout sidebar">
          <Button size="sm" variant="ghost" aria-pressed={tab === 'block'} onClick={() => setTab('block')}>Block</Button>
          <Button size="sm" variant="ghost" aria-pressed={tab === 'work'} onClick={() => setTab('work')}>Work plan{tasks.length ? ` · ${tasks.length}` : ''}</Button>
        </div>
        {tab === 'block' ? <>
          {parent && <Button variant="ghost" size="xs" className="layout-parent" onClick={() => selectBlock(parent.id)}>
            <CornerLeftUp />Select {parent === root ? 'screen' : nodeTitle(parent)}
          </Button>}
          <div className="layout-block-heading"><h2>{active === root ? 'Screen' : nodeTitle(active)}</h2>
            {active !== root && <div className="toolbar-actions">
              <Button variant="ghost" size="icon-xs" aria-label="Move block up" disabled={saving || position <= 0} onClick={() => void change({ operation: 'move', node: active.id, by: -1 })}><ArrowUp /></Button>
              <Button variant="ghost" size="icon-xs" aria-label="Move block down" disabled={saving || position === siblings.length - 1} onClick={() => void change({ operation: 'move', node: active.id, by: 1 })}><ArrowDown /></Button>
              <Button variant="ghost" size="icon-xs" aria-label="Remove block" aria-keyshortcuts="Delete" title="Remove block (Delete)"
                disabled={saving} onClick={confirmRemoval}><Trash2 /></Button>
            </div>}
          </div>
          <BlockDetails key={active.id} node={active} parent={parent} layout={layout} workspace={workspace} device={device} saving={saving} error={error} autofocus={focusBlock === active.id}
            draft={blockDrafts[draftKey(active.id)]} onDraft={(draft) => onDraft([draftKey(active.id)], draft)} />
          {parent && parent !== root && <Button variant="ghost" size="sm" onClick={() => selectBlock(root.id)}>Select screen</Button>}
        </> : <div className="layout-work-plan">
          {tasks.length ? <><h2>Implementation tasks</h2>{tasks.map((task) => <Button key={task.id} variant="ghost" className="layout-task" onClick={() => onTask(task.id)}>
            <span>{task.title}</span><Badge variant="secondary">{stageLabels[task.status]}</Badge></Button>)}
            {!!drafts.length && <Button size="sm" disabled={saving || drafts.length > 60} onClick={() => void save({ type: 'queue-layout', target: layout.id, base: layout.hash,
              tasks: drafts.map(({ id, hash }) => ({ task: id, base: hash })) })}><Check />Queue {drafts.length} {drafts.length === 1 ? 'task' : 'tasks'}</Button>}
          </> : <><h2>No implementation tasks</h2><p>Plan tasks from the screen or a selected block.</p></>}
          {!!unplanned.length && <Button variant="outline" size="sm" disabled={saving} onClick={() => void plan()}><CirclePlus />{active === root ? 'Plan screen tasks' : 'Plan selected block'}</Button>}
          <Button variant="outline" size="sm" onClick={() => { setCopied(''); setHandoff(true); }}>Plan with an agent</Button>
          {!!destinations.length && <div className="layout-destinations"><h2>Screen flow</h2>{destinations.map((id) => {
            const next = workspace.layouts.find((item) => item.id === id);
            return next ? <Button key={id} variant="ghost" size="sm" onClick={() => onScreen(id)}>{next.title}<ArrowRight /></Button> : <p key={id}>Missing screen · {id}</p>;
          })}</div>}
          {error && <p className="workspace-error" role="alert">{error}</p>}
        </div>}
      </aside>}
    </div>
    </LayoutDragContext>
    {settings && <ScreenSettings workspace={workspace} layout={layout} save={save} saving={saving} close={() => setSettings(false)} />}
    <Dialog open={handoff} onOpenChange={setHandoff}><DialogContent className="wide-dialog">
      <DialogHeader><DialogTitle>Plan {layout.title} with an agent</DialogTitle><DialogDescription>Send this brief to a coding agent connected to Athena.</DialogDescription></DialogHeader>
      <pre className="copy-command layout-prompt">{planningPrompt}</pre>
      <DialogFooter><span role="status">{copied}</span><Button variant="outline" onClick={() => { setHandoff(false); onConnect(); }}>Connect an agent</Button>
        <Button onClick={async () => { try { await navigator.clipboard.writeText(planningPrompt); setCopied('Copied'); } catch { setCopied('Select the brief to copy it.'); } }}><Clipboard />Copy brief</Button></DialogFooter>
    </DialogContent></Dialog>
    {remove && <Dialog open onOpenChange={(open) => { if (!open && !saving) setRemove(null); }}><DialogContent>
      <DialogHeader><DialogTitle>Remove {nodeTitle(remove.node)}?</DialogTitle><DialogDescription>
        {remove.node.children?.length ? 'This also removes the blocks inside it. ' : ''}
        {remove.tasks.length ? 'The tasks below will stay in the work plan and link to this screen.' : 'This removes the block from the screen.'}
      </DialogDescription></DialogHeader>
      {!!remove.tasks.length && <ul className="layout-removal-tasks" aria-label="Tasks linked to this block">
        {remove.tasks.map(({ id, title }) => <li key={id}>{title}</li>)}
      </ul>}
      {error && <p className="workspace-error" role="alert">{error}</p>}
      <DialogFooter><Button variant="outline" disabled={saving} onClick={() => setRemove(null)}>Cancel</Button>
        <Button variant="destructive" disabled={saving} onClick={() => void removeBlock()}>
          {remove.tasks.length ? 'Remove block and keep tasks' : 'Remove block'}
        </Button></DialogFooter>
    </DialogContent></Dialog>}
  </>;
}

export function LayoutReview({ proposal, busy, onApprove, onRequest, onClose, onOpenWorkPlan }: { proposal: Proposal; busy: boolean; onApprove: () => void;
  onRequest: () => void; onClose: () => void; onOpenWorkPlan: () => void }) {
  const screen = proposal.screen!;
  const [version, setVersion] = useState('proposed');
  const [device, setDevice] = useState<LayoutViewport>('desktop');
  const chosen = version === 'current' ? screen.target : version === 'before' ? screen.original : screen.proposed;
  const changes = screen.proposed && layoutDiff((screen.original ?? screen.target).model, screen.proposed.model);
  const open = proposal.status === 'open';
  return <>
    <header className="surface-bar"><div className="surface-title"><h1>{proposal.title}</h1><p>{screen.target.title} · {proposal.author}</p></div><Button variant="outline" size="sm" onClick={onClose}>Close review</Button></header>
    <div className="layout-toolbar">
      <ToggleGroup type="single" size="sm" variant="outline" value={version} aria-label="Layout version" onValueChange={(value) => { if (value) setVersion(value); }}>
        <ToggleGroupItem value="current">Current</ToggleGroupItem><ToggleGroupItem value="proposed" disabled={!screen.proposed}>Proposed</ToggleGroupItem>
        {screen.original && screen.target.hash !== screen.original.hash && <ToggleGroupItem value="before">Before</ToggleGroupItem>}
      </ToggleGroup>
      <ToggleGroup type="single" size="sm" variant="outline" value={device} aria-label="Preview device" onValueChange={(value) => { if (value) setDevice(value as LayoutViewport); }}>
        {Object.entries(devices).map(([id, Icon]) => <ToggleGroupItem key={id} value={id} aria-label={id + ' viewport'}><Icon /></ToggleGroupItem>)}
      </ToggleGroup>
    </div>
    <div className="layout-workspace">
      <div className="layout-stage">{chosen ? <Wireframe layout={chosen} device={device} state="default" /> : <p>Preview unavailable.</p>}</div>
      <aside className="layout-inspector layout-work-plan" aria-label="Plan review">
        <h2>Agent plan</h2>
        {proposal.summary && <p>{proposal.summary}</p>}
        {proposal.issue && <p role="alert" className="workspace-error">{proposal.issue}</p>}
        {changes && <div className="layout-change-list">{([['Added', changes.added], ['Changed', changes.changed], ['Removed', changes.removed]] as const).map(([label, nodes]) => nodes.length ?
          <p key={label}><strong>{label}</strong> · {nodes.map(nodeTitle).join(', ')}</p> : null)}</div>}
        {proposal.plan.length > 0 && <div className="layout-plan-checks"><h2>Proposed work</h2>{proposal.plan.map((task) => <section key={task.key}>
          <strong>{task.title}</strong><ul>{task.acceptance.map((rule, index) => <li key={index}>{rule}</li>)}</ul>
          {!!task.after.length && <p>After {task.after.map((key) => proposal.plan.find((entry) => entry.key === key)?.title ?? key).join(', ')}</p>}
        </section>)}</div>}
        {open ? <div className="layout-review-actions"><Button disabled={busy || !!proposal.issue || !screen.proposed} onClick={onApprove}><Check />Approve plan</Button>
          <Button variant="outline" disabled={busy} onClick={onRequest}>Request changes</Button></div> : proposal.status === 'accepted' ?
          <div className="layout-review-actions"><p role="status">Plan approved.</p><Button size="sm" onClick={onOpenWorkPlan}>Open work plan<ArrowRight /></Button></div> :
          <p role="status">{proposal.feedback || 'This review is closed.'}</p>}
      </aside>
    </div>
  </>;
}
