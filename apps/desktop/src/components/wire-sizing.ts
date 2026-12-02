import type { CSSProperties } from 'react';
import type { LayoutNode, LayoutViewport } from '../../../../packages/core/src/layout.ts';

export type WireDimensions = { width?: number; height?: number };
export type WireResizeDraft = WireDimensions & { id: string };
const flexibleReserve = 48;

export function wireWidth(node: LayoutNode, device: LayoutViewport, draft?: WireResizeDraft) {
  if (draft?.id === node.id && draft.width !== undefined) return draft.width;
  const override = node.responsive?.[device]?.width;
  if (override !== undefined) return override;
  if (node.type === 'sidebar') return device === 'mobile' ? undefined : node.width ?? 204;
  return device === 'mobile' && typeof node.width !== 'number' ? undefined : node.width;
}

export function wireRowSizing(node: LayoutNode, parent: LayoutNode, width: LayoutNode['width'], grow: number | undefined): CSSProperties {
  if (width !== undefined || grow !== undefined) return { flexGrow: grow, flexBasis: width === undefined && grow ? 0 : 'auto' };
  if (parent.type === 'navbar' || ['button', 'checkbox', 'divider'].includes(node.type)) return {};
  return { flexGrow: 1, flexBasis: 0 };
}

export function wireGridTracks(children: LayoutNode[], columns: number, gap: number, device: LayoutViewport, draft?: WireResizeDraft) {
  const widths = Array<number>(columns).fill(0);
  children.forEach((child, index) => {
    const width = wireWidth(child, device, draft);
    if (typeof width === 'number') widths[index % columns] = Math.max(widths[index % columns], width);
  });
  const fixed = widths.reduce((sum, width) => sum + width, 0);
  const flexible = widths.filter((width) => !width).length;
  const reserve = `min(${flexible * flexibleReserve}px, ${flexible / columns * 100}%)`;
  const budget = `max(0px, calc(100% - ${gap * (columns - 1)}px - ${reserve}))`;
  const template = widths.map((width) =>
    width ? `minmax(0, min(${width}px, calc(${budget} * ${width / fixed})))` : 'minmax(0, 1fr)').join(' ');
  return { widths, template };
}

export function wireResizeWidthLimit(element: HTMLElement, initial: number) {
  const parent = element.parentElement;
  if (!parent) return initial;
  const style = getComputedStyle(parent);
  const available = parent.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const gap = parseFloat(style.columnGap) || 0;
  const children = Array.from(parent.children).filter((item) => item.matches('.wire-block, [data-wire-chrome]'));
  let limit = available;
  if (style.display === 'grid' && parent.dataset.gridWidths) {
    const widths = parent.dataset.gridWidths.split(',').map(Number);
    const tracks = style.gridTemplateColumns.split(' ').map(parseFloat);
    const column = children.filter((item) => item.matches('.wire-block')).indexOf(element) % widths.length;
    const remainder = tracks.reduce((sum, track, index) =>
      index === column ? sum : sum + Math.min(track, flexibleReserve), 0);
    limit -= remainder + gap * (widths.length - 1);
  } else if (style.display === 'flex' && style.flexDirection === 'row' && style.flexWrap === 'nowrap') {
    const remainder = children.reduce((sum, child) => {
      if (child === element) return sum;
      const width = child.getBoundingClientRect().width;
      return sum + (child.matches('[data-wire-chrome]') ? width : Math.min(width, flexibleReserve));
    }, 0);
    limit -= remainder + gap * Math.max(0, children.length - 1);
  }
  return Math.min(10_000, Math.max(Math.floor(limit), Math.round(initial)));
}
