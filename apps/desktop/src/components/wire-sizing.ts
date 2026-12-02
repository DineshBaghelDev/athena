import type { CSSProperties } from 'react';
import type { LayoutNode, LayoutViewport } from '../../../../packages/core/src/layout.ts';

export type WireDimensions = { width?: number; height?: number };
export type WireResizeDraft = WireDimensions & { id: string };
const flexibleReserve = 48;
export const sidebarMinWidth = 144;

export function wireWidth(node: LayoutNode, device: LayoutViewport, draft?: WireResizeDraft) {
  const width = draft?.id === node.id ? draft.width : undefined;
  const override = width ?? node.responsive?.[device]?.width;
  if (node.type === 'sidebar') {
    const preferred = override ?? (device === 'mobile' ? undefined : node.width ?? 204);
    return typeof preferred === 'number' ? Math.max(sidebarMinWidth, preferred) : preferred;
  }
  if (override !== undefined) return override;
  return device === 'mobile' && typeof node.width !== 'number' ? undefined : node.width;
}

export function wireRowSizing(node: LayoutNode, parent: LayoutNode, width: LayoutNode['width'], grow: number | undefined): CSSProperties {
  if (width !== undefined || grow !== undefined) return { flexGrow: grow, flexBasis: width === undefined && grow ? 0 : 'auto' };
  if (parent.type === 'navbar' || ['button', 'checkbox', 'divider'].includes(node.type)) return {};
  return { flexGrow: 1, flexBasis: 0 };
}

export function wireGridTracks(children: LayoutNode[], columns: number, gap: number, device: LayoutViewport, draft?: WireResizeDraft) {
  const widths = Array<number>(columns).fill(0);
  const rails = Array<boolean>(columns).fill(false);
  children.forEach((child, index) => {
    const column = index % columns;
    if (child.type === 'sidebar') rails[column] = true;
    const width = wireWidth(child, device, draft);
    if (typeof width === 'number') widths[column] = Math.max(widths[column], width);
  });
  const available = `max(0px, calc(100% - ${gap * (columns - 1)}px))`;
  const minimums = widths.map((width, index) => rails[index] ? sidebarMinWidth : width ? 0 : flexibleReserve);
  const floors = minimums.map((min) => min ? `min(${min}px, calc(${available} / ${columns}))` : '0px');
  const extras = widths.map((width, index) => Math.max(0, width - minimums[index]));
  const requested = extras.reduce((sum, value) => sum + value, 0);
  const budget = `max(0px, calc(${available} - ${floors.join(' - ')}))`;
  const template = widths.map((width, index) => {
    if (!width) return `minmax(${floors[index]}, 1fr)`;
    const extra = extras[index];
    return extra ? `minmax(0, calc(${floors[index]} + min(${extra}px, calc(${budget} * ${extra / requested}))))`
      : `minmax(0, ${floors[index]})`;
  }).join(' ');
  return { minimums, template };
}

export function wireResizeWidthLimit(element: HTMLElement, initial: number) {
  const parent = element.parentElement;
  if (!parent) return initial;
  const style = getComputedStyle(parent);
  const available = parent.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const gap = parseFloat(style.columnGap) || 0;
  const children = Array.from(parent.children).filter((item) => item.matches('.wire-block, [data-wire-chrome]'));
  let limit = available;
  if (style.display === 'grid' && parent.dataset.gridMinimums) {
    const minimums = parent.dataset.gridMinimums.split(',').map(Number);
    const tracks = style.gridTemplateColumns.split(' ').map(parseFloat);
    const column = children.filter((item) => item.matches('.wire-block')).indexOf(element) % minimums.length;
    const remainder = tracks.reduce((sum, track, index) =>
      index === column ? sum : sum + Math.min(track, Math.max(minimums[index], flexibleReserve)), 0);
    limit -= remainder + gap * (minimums.length - 1);
  } else if (style.display === 'flex' && style.flexDirection === 'row' && style.flexWrap === 'nowrap') {
    const remainder = children.reduce((sum, child) => {
      if (child === element) return sum;
      const width = child.getBoundingClientRect().width;
      const reserve = child.matches('[data-type="sidebar"]') ? sidebarMinWidth : flexibleReserve;
      return sum + (child.matches('[data-wire-chrome]') ? width : Math.min(width, reserve));
    }, 0);
    limit -= remainder + gap * Math.max(0, children.length - 1);
  }
  return Math.min(10_000, Math.max(Math.floor(limit), Math.round(initial)));
}
