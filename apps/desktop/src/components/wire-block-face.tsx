import { useId, useState } from 'react';
import { ArrowRight, ChevronDown, CircleAlert, House, Image, Layers3, LayoutGrid, Settings } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { LayoutNode } from '../../../../packages/core/src/layout.ts';
import '../layout-blocks.css';

type FaceProps = {
  node: LayoutNode;
  label: string;
  state: string;
  interactive: boolean;
  navigate?: (id: string) => void;
};

const selectOptions = ['Option 1', 'Option 2', 'Option 3'];
const sidebarItems = [{ label: 'Home', icon: House }, { label: 'Projects', icon: LayoutGrid }, { label: 'Settings', icon: Settings }];
const navbarItems = ['Overview', 'Activity', 'Settings'];

export function WireNavigationChrome({ kind, label, empty }: { kind: 'sidebar' | 'navbar'; label: string; empty: boolean }) {
  return <div className="wire-nav-chrome" data-wire-chrome data-kind={kind}>
    <div className="wire-nav-brand"><Layers3 aria-hidden="true" /><strong>{label}</strong></div>
    {empty && (kind === 'sidebar' ? <ul className="wire-sidebar-items" aria-hidden="true">
      {sidebarItems.map(({ label, icon: Icon }, index) => <li key={label} data-active={index === 0}><Icon /><span>{label}</span></li>)}
    </ul> : <div className="wire-navbar-items" aria-hidden="true">
      {navbarItems.map((item) => <span key={item}>{item}</span>)}
    </div>)}
  </div>;
}

function SelectFace({ label, placeholder, interactive, disabled }: { label: string; placeholder: string; interactive: boolean; disabled: boolean }) {
  const labelId = useId();
  const valueId = useId();
  const [value, setValue] = useState('');
  return <div className="wire-form-field">
    <span id={labelId}>{label}</span>
    {interactive ? <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="wire-select-trigger" aria-labelledby={labelId + ' ' + valueId} disabled={disabled}>
          <span id={valueId} data-placeholder={!value}>{value || placeholder}</span><ChevronDown data-icon="inline-end" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="wire-select-options">
        <DropdownMenuRadioGroup value={value} onValueChange={setValue}>
          {selectOptions.map((option) => <DropdownMenuRadioItem key={option} value={option}>{option}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu> : <div className="wire-static-input"><span>{placeholder}</span><ChevronDown aria-hidden="true" /></div>}
  </div>;
}

function StatusFace({ state }: { state: string }) {
  return <div className="wire-face wire-status-face" data-state={state}>
    {state === 'error' && <CircleAlert aria-hidden="true" />}
    {state === 'empty' ? 'Nothing here yet' : state === 'loading' ? 'Loading…' : 'Could not load'}
  </div>;
}

export function WireBlockFace({ node, label, state, interactive, navigate }: FaceProps) {
  const id = useId();
  const currentState = node.states?.includes(state) ? state : 'default';
  if (currentState !== 'default' && currentState !== 'disabled') return <StatusFace state={currentState} />;
  const disabled = currentState === 'disabled';

  switch (node.type) {
    case 'heading':
      return <h2 className="wire-face-heading">{label}</h2>;
    case 'text':
      return <p className="wire-face-text">{label}</p>;
    case 'button': {
      const destination = node.navigate;
      const missing = !!destination && !navigate;
      const content = <>{label}{destination && <ArrowRight data-icon="inline-end" aria-hidden="true" />}</>;
      return interactive ? <Button type="button" size="sm" className="wire-face-action" disabled={disabled || missing}
        aria-description={missing ? 'Linked screen is unavailable' : undefined}
        onClick={destination && navigate ? () => navigate(destination) : undefined}>{content}</Button>
        : <span className="wire-face-action" data-disabled={disabled}>{content}</span>;
    }
    case 'input':
      return interactive ? <label className="wire-form-field" htmlFor={id}>
        <span>{label}</span>
        <Input id={id} type="text" placeholder={node.placeholder} disabled={disabled} />
      </label> : <div className="wire-form-field"><span>{label}</span><span className="wire-static-input">{node.placeholder || '\u00a0'}</span></div>;
    case 'select':
      return <SelectFace {...{ label, interactive, disabled }} placeholder={node.placeholder || 'Choose an option'} />;
    case 'checkbox':
      return interactive ? <label className="wire-checkbox" htmlFor={id}>
        <Checkbox id={id} disabled={disabled} />
        {label}
      </label> : <div className="wire-checkbox"><span aria-hidden="true" />{label}</div>;
    case 'card': {
      const destination = node.navigate;
      const content = <span className="wire-card-body">
        <span className="wire-card-title"><strong>{label}</strong>{destination && <ArrowRight aria-hidden="true" />}</span>
        <span aria-hidden="true" className="wire-card-lines"><i /><i /></span>
      </span>;
      if (!interactive || !destination) return <div className="wire-face wire-card-face">{content}</div>;
      return <Button type="button" variant="outline" className="wire-face wire-card-face" disabled={disabled || !navigate}
        aria-description={!navigate ? 'Linked screen is unavailable' : undefined}
        onClick={navigate ? () => navigate(destination) : undefined}>{content}</Button>;
    }
    case 'list':
      return <div className="wire-face wire-list-face">
        <strong>{label}</strong>
        <ul>{['First item', 'Second item', 'Third item'].map((item) => <li key={item}><span aria-hidden="true" />{item}</li>)}</ul>
      </div>;
    case 'table':
      return <div className="wire-face wire-table-face">
        <Table>
          <TableCaption>{label}</TableCaption>
          <TableHeader>
            <TableRow><TableHead scope="col">Name</TableHead><TableHead scope="col">Status</TableHead><TableHead scope="col">Updated</TableHead></TableRow>
          </TableHeader>
          <TableBody>
            <TableRow><TableCell>Project A</TableCell><TableCell>Active</TableCell><TableCell>Today</TableCell></TableRow>
            <TableRow><TableCell>Project B</TableCell><TableCell>Draft</TableCell><TableCell>Yesterday</TableCell></TableRow>
            <TableRow><TableCell>Project C</TableCell><TableCell>Done</TableCell><TableCell>Last week</TableCell></TableRow>
          </TableBody>
        </Table>
      </div>;
    case 'image':
      return <figure className="wire-face wire-image-face">
        <div aria-hidden="true"><Image /></div><figcaption>{label}</figcaption>
      </figure>;
    case 'divider':
      return <div className="wire-face-divider"><Separator decorative={false} /></div>;
    default:
      return <div className="wire-face wire-unknown-face">
        <strong>{label}</strong>
        <span title={node.type}><CircleAlert aria-hidden="true" />Unknown block type</span>
      </div>;
  }
}
