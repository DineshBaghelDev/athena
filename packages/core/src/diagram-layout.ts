import type { Diagram } from './workspace.ts';

export type Point = { x: number; y: number };

/** Place dependencies in successive ranks. For cycles, visit the first unplaced node in file order. */
export function diagramRanks(model: Diagram): string[][] {
  const ids = model.nodes.filter(({ meta }) => !meta?.athenaPlacement).map(({ id }) => id);
  const following = new Map(ids.map((id) => [id, [] as string[]]));
  const hasIncoming = new Set<string>();
  for (const { from, to } of model.edges) {
    if (from === to || !following.has(from) || !following.has(to)) continue;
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
