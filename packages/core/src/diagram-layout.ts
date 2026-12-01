import type { Diagram, NodeSide } from './workspace.ts';

export type Point = { x: number; y: number };
export const diagramBox = { width: 214, height: 82, gapX: 22, gapY: 28 };
const sides: Record<NodeSide, Point> = { left: { x: -1, y: 0 }, right: { x: 1, y: 0 }, top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 } };

export function diagramPort(point: Point, side: NodeSide) {
  return { x: point.x + (sides[side].x + 1) * diagramBox.width / 2,
    y: point.y + (sides[side].y + 1) * diagramBox.height / 2 };
}

export function nearestBoxPosition(target: Point, occupied: Iterable<Point>): Point {
  const boxes = [...occupied];
  const width = diagramBox.width + diagramBox.gapX;
  const height = diagramBox.height + diagramBox.gapY;
  const free = (point: Point) => boxes.every(({ x, y }) => Math.abs(point.x - x) >= width || Math.abs(point.y - y) >= height);
  if (free(target)) return target;
  let best: Point | undefined;
  let bestDistance = Infinity;
  for (const { x, y } of boxes) {
    for (const point of [{ x: x - width, y: target.y }, { x: x + width, y: target.y },
      { x: target.x, y: y - height }, { x: target.x, y: y + height }]) {
      const distance = (point.x - target.x) ** 2 + (point.y - target.y) ** 2;
      if (distance < bestDistance && free(point)) { best = point; bestDistance = distance; }
    }
  }
  return best ?? target;
}

/** Route along open horizontal or vertical channels, with room at both ports for the arrow. */
export function routeDiagramWire(from: Point, fromSide: NodeSide, to: Point, toSide: NodeSide, boxes: readonly Point[], lead = 18, separate = false) {
  const begin = diagramPort(from, fromSide);
  const end = diagramPort(to, toSide);
  const axis = sides[fromSide].x ? 'x' : 'y';
  if (sides[fromSide][axis] === -sides[toSide][axis]) {
    const distance = (end[axis] - begin[axis]) * sides[fromSide][axis];
    if (distance > 0) lead = Math.min(lead, Math.max(7, distance / 2));
  }
  const extend = (point: Point, side: NodeSide) => ({ x: point.x + sides[side].x * lead, y: point.y + sides[side].y * lead });
  const a = extend(begin, fromSide);
  const b = extend(end, toSide);
  const padding = 6;
  const bounds = (point: Point) => ({ left: point.x - padding, top: point.y - padding,
    right: point.x + diagramBox.width + padding, bottom: point.y + diagramBox.height + padding });
  const obstacles = boxes.map(bounds);
  const insideRoute = [...obstacles, bounds(from), bounds(to)];
  function clear(p: Point, q: Point, blockers: typeof obstacles) {
    return blockers.every(({ left, right, top, bottom }) => p.x === q.x
      ? p.x <= left || p.x >= right || Math.max(p.y, q.y) <= top || Math.min(p.y, q.y) >= bottom
      : p.y <= top || p.y >= bottom || Math.max(p.x, q.x) <= left || Math.min(p.x, q.x) >= right);
  }
  if (!clear(begin, a, obstacles) || !clear(b, end, obstacles)) return;
  const xLane = (x: number) => [{ x, y: a.y }, { x, y: b.y }];
  const yLane = (y: number) => [{ x: a.x, y }, { x: b.x, y }];
  let result: Point[] | undefined;
  let distance = Infinity;
  function consider(choice: Point[]) {
    const path = [a, ...choice, b];
    let length = 0;
    for (let index = 1; index < path.length; index++) {
      const p = path[index - 1];
      const q = path[index];
      if (!clear(p, q, insideRoute)) return;
      length += Math.abs(p.x - q.x) + Math.abs(p.y - q.y);
    }
    if (length < distance) { distance = length; result = [begin, ...path, end]; }
  }
  if (separate) {
    if (axis === 'x') {
      consider(yLane(Math.max(begin.y, end.y) + 26));
      consider(yLane(Math.min(begin.y, end.y) - 26));
    } else {
      consider(xLane(Math.max(begin.x, end.x) + 26));
      consider(xLane(Math.min(begin.x, end.x) - 26));
    }
    if (result) return result;
  }
  for (const choice of [xLane((a.x + b.x) / 2), yLane((a.y + b.y) / 2), [{ x: a.x, y: b.y }], [{ x: b.x, y: a.y }]]) consider(choice);
  if (!result) for (const { left, right, top, bottom } of insideRoute) {
    for (const lane of [xLane(left - padding), xLane(right + padding), yLane(top - padding), yLane(bottom + padding)]) consider(lane);
  }
  return result;
}

/** Place dependencies in successive ranks. For cycles, visit the first unplaced node in file order. */
export function diagramRanks(model: Diagram): string[][] {
  const ids = model.nodes.filter(({ meta }) => !meta?.athenaPlacement).map(({ id }) => id);
  const following = new Map(ids.map((id) => [id, [] as string[]]));
  const hasIncoming = new Set<string>();
  for (const { from, to, athenaPorts } of model.edges) {
    // A connection drawn between laid-out boxes keeps their current ranks.
    if (athenaPorts || from === to || !following.has(from) || !following.has(to)) continue;
    following.get(from)!.push(to);
    hasIncoming.add(to);
  }
  const seen = new Set<string>();
  const ranks: string[][] = [];
  const queue: { id: string; rank: number }[] = [];
  function enqueue(id: string, rank: number) {
    if (seen.has(id)) return;
    seen.add(id);
    queue.push({ id, rank });
    (ranks[rank] ??= []).push(id);
  }
  for (const id of ids) if (!hasIncoming.has(id)) enqueue(id, 0);
  let cursor = 0;
  for (const id of ids) {
    while (cursor < queue.length) {
      const current = queue[cursor++];
      for (const next of following.get(current.id) ?? []) enqueue(next, current.rank + 1);
    }
    enqueue(id, 0);
  }
  return ranks;
}
