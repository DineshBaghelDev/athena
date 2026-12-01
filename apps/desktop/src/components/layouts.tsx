import { useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowRight, ArrowUp, Check, ChevronDown, ChevronRight, CirclePlus, Clipboard, Eye, Files, LayoutPanelTop, Link2, Monitor, PanelsTopLeft, Pencil, Plus, Smartphone, Tablet, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { layoutDiff, layoutDirections, layoutKinds, layoutNodes, layoutTemplates, type LayoutDocument, type LayoutFields, type LayoutKind, type LayoutNode, type LayoutViewport } from '../../../../packages/core/src/layout.ts';
import { stageLabels, type Document, type Proposal, type Workspace } from '../../../../packages/core/src/workspace.ts';
import type { Action } from '../../../../packages/core/src/workflow.ts';

type Write = (action: Action) => Promise<string | null>;
const kindNames: Record<LayoutKind, string> = { container: 'Section', navbar: 'Navigation', sidebar: 'Sidebar', heading: 'Heading', text: 'Text',
  button: 'Button', input: 'Input', select: 'Select', checkbox: 'Checkbox', card: 'Card', list: 'List', table: 'Table', image: 'Image', divider: 'Divider' };
const templates = { blank: 'Blank', dashboard: 'Dashboard', form: 'Form', 'list-detail': 'List and detail' } as const;
const devices = { desktop: Monitor, tablet: Tablet, mobile: Smartphone };
const deviceWidths: Record<LayoutViewport, number> = { desktop: 1120, tablet: 834, mobile: 390 };
const availableStates = ['default', 'loading', 'empty', 'error', 'disabled'];
const nodeTitle = (node: LayoutNode) => node.label || kindNames[node.type as LayoutKind] || node.type;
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

function AddBlock({ add, disabled, compact = false }: { add: (type: LayoutKind) => void; disabled: boolean; compact?: boolean }) {
  return <DropdownMenu><DropdownMenuTrigger asChild><Button type="button" size={compact ? 'icon-sm' : 'sm'} variant="outline" disabled={disabled} aria-label="Add block"><Plus />{!compact && 'Add block'}</Button></DropdownMenuTrigger>
    <DropdownMenuContent align="start" className="layout-block-menu">{layoutKinds.map((type) => <DropdownMenuItem key={type} onSelect={() => add(type)}>{kindNames[type]}</DropdownMenuItem>)}</DropdownMenuContent>
  </DropdownMenu>;
}

function Wireframe({ layout, device, state, selected, editing, select, navigate }: { layout: LayoutDocument; device: LayoutViewport; state: string;
  selected?: string; editing: boolean; select?: (node: string) => void; navigate?: (id: string) => void }) {
  function render(node: LayoutNode, root = false): ReactNode {
    const settings = { ...node, ...node.responsive?.[device] };
    if (settings.hidden) return null;
    const direction = device === 'mobile' && !node.responsive?.mobile?.direction && settings.direction === 'row' ? 'column' : settings.direction;
    const columns = node.responsive?.[device]?.columns ?? (device === 'mobile' ? 1 : device === 'tablet' ? Math.min(settings.columns ?? 2, 2) : settings.columns ?? 3);
    const style: CSSProperties = { width: device === 'mobile' && typeof settings.width !== 'number' ? undefined : settings.width,
      height: settings.height, flexGrow: settings.grow, gap: settings.gap, padding: settings.padding,
      ...(direction === 'grid' ? { display: 'grid', gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` } : direction ? { display: 'flex', flexDirection: direction } : {}) };
    const label = nodeTitle(node);
    const action = !editing && node.navigate && navigate ? <Button size="sm" disabled={state === 'disabled' && !!node.states?.includes('disabled')}
      type="button" onClick={() => navigate(node.navigate!)}>{label}<ArrowRight /></Button> : <span className="wire-button">{label}</span>;
    let face: ReactNode;
    if (node.states?.includes(state) && state !== 'default' && state !== 'disabled') face = <div className="wire-state">{state === 'empty' ? 'Nothing here yet' : state === 'loading' ? 'Loading…' : 'Could not load'}</div>;
    else if (node.type === 'container' || node.children?.length) face = node.children?.map((child) => render(child));
    else if (node.type === 'button') face = action;
    else if (node.type === 'heading') face = <strong className="wire-heading">{label}</strong>;
    else if (node.type === 'input' || node.type === 'select') face = <label className="wire-input"><span>{label}</span><Input tabIndex={-1} readOnly placeholder={node.placeholder ?? (node.type === 'select' ? 'Select…' : '')} /></label>;
    else if (node.type === 'checkbox') face = <span className="wire-check"><i />{label}</span>;
    else if (node.type === 'divider') face = <hr />;
    else if (['card', 'table', 'list', 'image'].includes(node.type)) face = <div className="wire-structured"><strong>{label}</strong>{(node.type === 'list' || node.type === 'table') && <span><i /><i /><i /></span>}</div>;
    else face = <span>{label}</span>;
    if (node.repeat && node.repeat.count > 1 && !node.children?.length) face = <div className="wire-repeat" data-grid={node.repeat.mode === 'grid'}>
      {Array.from({ length: node.repeat.count }, (_, index) => <span key={index}>{face}</span>)}
    </div>;
    return <div key={node.id} className={root ? 'wire-root' : 'wire-block'} style={style} data-type={node.type} data-block={node.id}
      data-selected={editing && selected === node.id} data-editing={editing && !root}
      onClick={editing && !root ? (event) => { event.stopPropagation(); select?.(node.id); } : undefined}>
      {face}{editing && !root && node.type === 'container' && !node.children?.length && <span className="wire-empty-section">{label}</span>}
    </div>;
  }
  const size = layout.model.viewports?.[device]?.split('x', 1)[0];
  return <div className="wireframe" data-device={device} style={{ maxWidth: size ? Number(size) : deviceWidths[device] }}>{render(layout.model.root, true)}</div>;
}

type BlockForm = { label: string; note: string; navigate: string; direction: string; columns: number; gap: string; padding: string;
  width: string; placeholder: string; states: string[]; repeat: number };
export type LayoutBlockDraft = { initial: BlockForm; values: BlockForm };

function blockForm(node: LayoutNode): BlockForm {
  return { label: node.label ?? '', note: node.note ?? '', navigate: node.navigate ?? '',
    direction: node.direction ?? 'column', columns: node.columns ?? 3, gap: String(node.gap ?? ''), padding: String(node.padding ?? ''),
    width: String(node.width ?? ''), placeholder: node.placeholder ?? '', states: node.states ?? [], repeat: node.repeat?.count ?? 1 };
}

function editedFields(initial: BlockForm, values: BlockForm) {
  return (Object.keys(values) as (keyof BlockForm)[]).filter((key) => JSON.stringify(initial[key]) !== JSON.stringify(values[key]));
}

function BlockDetails({ node, layout, workspace, save, saving, autofocus, draft, onDraft }: { node: LayoutNode; layout: LayoutDocument; workspace: Workspace;
  save: Write; saving: boolean; autofocus?: boolean; draft?: LayoutBlockDraft; onDraft: (value?: LayoutBlockDraft) => void }) {
  const current = blockForm(node);
  const initial = draft?.initial ?? current;
  const edited = draft ? editedFields(initial, draft.values) : [];
  const values = { ...current, ...Object.fromEntries(edited.map((key) => [key, draft?.values[key]])) };
  const stale = edited.some((key) => JSON.stringify(initial[key]) !== JSON.stringify(current[key]));
  function update<K extends keyof BlockForm>(key: K, value: BlockForm[K]) {
    const next = { ...values, [key]: value };
    onDraft(editedFields(current, next).length ? { initial: current, values: next } : undefined);
  }
  const container = node.type === 'container';
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!edited.length || stale || saving) return;
    const { label, note, navigate, direction, columns, gap, padding, width, placeholder, states, repeat } = values;
    const formFields: LayoutFields = { label, note, navigate, placeholder, states, repeat: { count: repeat, mode: node.repeat?.mode },
      width: width.trim() ? /^\d+(?:\.\d+)?$/.test(width.trim()) ? Number(width) : width.trim() : undefined,
      direction: direction as LayoutFields['direction'], columns, gap: gap ? Number(gap) : undefined, padding: padding ? Number(padding) : undefined };
    const fields = Object.fromEntries(edited.map((key) => [key, formFields[key]]));
    const clear = (['width', 'gap', 'padding'] as const).filter((key) => edited.includes(key) && formFields[key] === undefined);
    if (await save({ type: 'edit-layout', target: layout.id, base: layout.hash, change: { operation: 'update', node: node.id, fields, clear } })) onDraft();
  }
  return <form className="layout-form block-properties" onSubmit={(event) => void submit(event)}>
    {stale && <div className="workspace-error" role="status"><p>This screen changed since these fields loaded. Reload the latest values to continue editing.</p>
      <Button type="button" size="sm" variant="outline" onClick={() => onDraft()}>Reload latest values</Button></div>}
    <fieldset disabled={saving || stale} className="layout-block-fields">
    <label className="field-label">Label<Input autoFocus={autofocus} maxLength={150} value={values.label} onChange={(event) => update('label', event.target.value)} /></label>
    {['input', 'select'].includes(node.type) && <label className="field-label">Placeholder<Input maxLength={150} value={values.placeholder} onChange={(event) => update('placeholder', event.target.value)} /></label>}
    {container && <>
      <Choice label="Arrangement" value={values.direction} onChange={(value) => update('direction', value)} options={layoutDirections.map((id) => [id, ({ row: 'Row', column: 'Stack', grid: 'Grid' })[id]])} />
      {values.direction === 'grid' && <label className="field-label">Columns<Input type="number" min={1} max={12} value={values.columns} onChange={(event) => update('columns', Number(event.target.value))} /></label>}
      <div className="layout-field-row"><label className="field-label">Gap<Input type="number" min={0} max={200} value={values.gap} placeholder="Default" onChange={(e) => update('gap', e.target.value)} /></label>
        <label className="field-label">Padding<Input type="number" min={0} max={200} value={values.padding} placeholder="Default" onChange={(e) => update('padding', e.target.value)} /></label></div>
    </>}
    {node.id !== layout.model.root.id && <div className="layout-field-row"><label className="field-label">Width<Input value={values.width} placeholder="Auto" pattern="auto|[0-9]+(?:\.[0-9]+)?%?" onChange={(e) => update('width', e.target.value)} /></label>
      {!container && <label className="field-label">Repeat<Input type="number" min={1} max={30} value={values.repeat} onChange={(e) => update('repeat', Number(e.target.value))} /></label>}</div>}
    {node.type === 'button' && <Choice label="Opens screen" value={values.navigate} onChange={(value) => update('navigate', value)} options={[[ '', 'No destination' ],
      ...workspace.layouts.filter(({ id }) => id !== layout.id).map(({ id, title }) => [id, title] as const)]} />}
    <label className="field-label">Implementation notes<Textarea value={values.note} maxLength={6000} placeholder="Describe what should happen" onChange={(e) => update('note', e.target.value)} /></label>
    <fieldset className="layout-states"><legend>States to cover</legend>{availableStates.slice(1).map((state) => <Button key={state} type="button" size="xs" variant="outline"
      aria-pressed={values.states.includes(state)} onClick={() => update('states', values.states.includes(state) ? values.states.filter((item) => item !== state) : [...values.states, state])}>{state}</Button>)}</fieldset>
    <Button type="submit" size="sm" disabled={!edited.length || saving || stale}>Save block</Button>
    </fieldset>
  </form>;
}

type LayoutSurfaceProps = {
  workspace: Workspace; layout?: LayoutDocument; onCreate: () => void; onDoc: (id: string) => void; onScreen: (id: string) => void; onTask: (id: string) => void;
  block?: string; onConnect: () => void; save: Write; saving: boolean; error: string;
  initialTab: 'block' | 'work';
  blockDrafts: Record<string, LayoutBlockDraft>; onDraft: (keys: string[], draft?: LayoutBlockDraft) => void;
};

export function LayoutSurface({ workspace, layout, block, initialTab, onCreate, onDoc, onScreen, onTask, onConnect, save, saving, error, blockDrafts, onDraft }: LayoutSurfaceProps) {
  if (!layout) return <><header className="surface-bar"><div className="surface-title"><h1>Layouts</h1></div><Button size="sm" onClick={onCreate}><Plus />New layout</Button></header>
    <div className="surface-empty"><PanelsTopLeft /><h2>No screens yet</h2><p>Lay out a screen and turn it into work for an agent.</p><Button variant="outline" onClick={onConnect}>Connect an agent</Button></div></>;
  return <LayoutEditor key={layout.id + ':' + (block ?? '') + ':' + initialTab} {...{ workspace, layout, block, initialTab, onCreate, onDoc, onScreen, onTask, onConnect, save, saving, error, blockDrafts, onDraft }} />;
}

function LayoutEditor({ workspace, layout, block, initialTab, onCreate, onDoc, onScreen, onTask, onConnect, save, saving, error, blockDrafts, onDraft }:
  LayoutSurfaceProps & { layout: LayoutDocument }) {
  const root = layout.model.root;
  const [selected, select] = useState(block ?? root.id);
  const [device, setDevice] = useState<LayoutViewport>('desktop');
  const [state, setState] = useState('default');
  const [preview, setPreview] = useState(false);
  const [tab, setTab] = useState(initialTab);
  const [settings, setSettings] = useState(false);
  const [remove, setRemove] = useState(false);
  const [showOutline, setShowOutline] = useState(false);
  const [handoff, setHandoff] = useState(false);
  const [copied, setCopied] = useState('');
  const [focusBlock, setFocusBlock] = useState<string | null>(null);
  function selectBlock(id: string) { select(id); setTab('block'); }
  const nodes = [...layoutNodes(root)];
  const active = nodes.find(({ id }) => id === selected) ?? root;
  const draftKey = (id: string) => layout.id + '#' + id;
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
  const change = (patch: Extract<Action, { type: 'edit-layout' }>['change']) => save({ type: 'edit-layout', target: layout.id, base: layout.hash, change: patch });
  async function add(kind: LayoutKind) {
    const holder = active.type === 'container' ? active : parent ?? root;
    const added = await change({ operation: 'add', parent: holder.id, after: holder === active ? undefined : active.id, kind });
    if (added) { select(added); setTab('block'); setFocusBlock(added); }
  }
  async function plan() {
    if (await save({ type: 'plan-layout', target: layout.id, base: layout.hash, node: active.id })) setTab('work');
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
      {!preview && <><AddBlock add={(kind) => void add(kind)} disabled={saving} />
        <Button variant="ghost" size="icon-sm" aria-label="Outline" aria-pressed={showOutline} onClick={() => setShowOutline((open) => !open)}><Files /></Button></>}
      <ToggleGroup type="single" size="sm" variant="outline" value={device} aria-label="Preview device" onValueChange={(value) => { if (value) setDevice(value as LayoutViewport); }}>
        {Object.entries(devices).map(([key, Icon]) => <ToggleGroupItem key={key} value={key} aria-label={key + ' viewport'} title={key}><Icon /></ToggleGroupItem>)}
      </ToggleGroup>
      <Button variant="ghost" size="sm" aria-pressed={preview} onClick={() => { setPreview(!preview); setShowOutline(false); }}><Eye />{preview ? 'Edit' : 'Preview'}</Button>
      {!preview && <Button size="sm" className="layout-plan" variant={tasks.length ? 'outline' : 'default'} disabled={saving || (!unplanned.length && !tasks.length)}
        onClick={() => { if (unplanned.length) void plan(); else setTab('work'); }}>{unplanned.length ? 'Plan tasks' : 'Work plan'}</Button>}
      {!preview && <Button variant="ghost" size="sm" onClick={() => { setCopied(''); setHandoff(true); }}>Plan with an agent</Button>}
    </div>
    <div className="layout-workspace" data-preview={preview}>
      <div className="layout-stage">
        {showOutline && <div className="layout-outline" aria-label="Screen structure">{outline(root)}</div>}
        {preview && nodes.some((node) => node.states?.length) && <div className="layout-state-control"><Choice label="Preview state" value={state} onChange={setState}
          options={availableStates.filter((item) => item === 'default' || nodes.some((node) => node.states?.includes(item))).map((item) => [item, item])} /></div>}
        <Wireframe layout={layout} device={device} state={preview ? state : 'default'} editing={!preview} selected={active.id} select={selectBlock} navigate={onScreen} />
        {!root.children?.length && !preview && <div className="layout-start"><LayoutPanelTop /><h2>Start with a block</h2><AddBlock add={(kind) => void add(kind)} disabled={saving} /></div>}
      </div>
      {!preview && <aside className="layout-inspector" aria-label="Layout details">
        <div className="layout-inspector-tabs" role="group" aria-label="Layout sidebar">
          <Button size="sm" variant="ghost" aria-pressed={tab === 'block'} onClick={() => setTab('block')}>Block</Button>
          <Button size="sm" variant="ghost" aria-pressed={tab === 'work'} onClick={() => setTab('work')}>Work plan{tasks.length ? ` · ${tasks.length}` : ''}</Button>
        </div>
        {tab === 'block' ? <>
          <div className="layout-block-heading"><h2>{active === root ? 'Screen' : nodeTitle(active)}</h2>
            {active !== root && <div className="toolbar-actions">
              <Button variant="ghost" size="icon-xs" aria-label="Move block up" disabled={saving || position <= 0} onClick={() => void change({ operation: 'move', node: active.id, by: -1 })}><ArrowUp /></Button>
              <Button variant="ghost" size="icon-xs" aria-label="Move block down" disabled={saving || position === siblings.length - 1} onClick={() => void change({ operation: 'move', node: active.id, by: 1 })}><ArrowDown /></Button>
              <Button variant="ghost" size="icon-xs" aria-label="Remove block" disabled={saving} onClick={() => setRemove(true)}><Trash2 /></Button>
            </div>}
          </div>
          <BlockDetails key={active.id} node={active} layout={layout} workspace={workspace} save={save} saving={saving} autofocus={focusBlock === active.id}
            draft={blockDrafts[draftKey(active.id)]} onDraft={(draft) => onDraft([draftKey(active.id)], draft)} />
          {active !== root && <Button variant="ghost" size="sm" onClick={() => selectBlock(root.id)}>Select screen</Button>}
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
    {settings && <ScreenSettings workspace={workspace} layout={layout} save={save} saving={saving} close={() => setSettings(false)} />}
    <Dialog open={handoff} onOpenChange={setHandoff}><DialogContent className="wide-dialog">
      <DialogHeader><DialogTitle>Plan {layout.title} with an agent</DialogTitle><DialogDescription>Send this brief to a coding agent connected to Athena.</DialogDescription></DialogHeader>
      <pre className="copy-command layout-prompt">{planningPrompt}</pre>
      <DialogFooter><span role="status">{copied}</span><Button variant="outline" onClick={() => { setHandoff(false); onConnect(); }}>Connect an agent</Button>
        <Button onClick={async () => { try { await navigator.clipboard.writeText(planningPrompt); setCopied('Copied'); } catch { setCopied('Select the brief to copy it.'); } }}><Clipboard />Copy brief</Button></DialogFooter>
    </DialogContent></Dialog>
    <Dialog open={remove} onOpenChange={setRemove}><DialogContent>
      <DialogHeader><DialogTitle>Remove {nodeTitle(active)}?</DialogTitle><DialogDescription>This also removes any blocks inside it.</DialogDescription></DialogHeader>
      <DialogFooter><Button variant="outline" onClick={() => setRemove(false)}>Cancel</Button><Button variant="destructive" disabled={saving}
        onClick={async () => { if (await change({ operation: 'remove', node: active.id })) { onDraft([...layoutNodes(active)].map(({ id }) => draftKey(id))); select(parent?.id ?? root.id); setRemove(false); } }}>Remove block</Button></DialogFooter>
    </DialogContent></Dialog>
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
      <div className="layout-stage">{chosen ? <Wireframe layout={chosen} device={device} state="default" editing={false} /> : <p>Preview unavailable.</p>}</div>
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
