export function minimalChange(
  current: string,
  next: string,
): { from: number; to: number; insert: string } | null {
  if (current === next) return null;
  let from = 0;
  while (from < current.length && from < next.length && current[from] === next[from]) from++;
  let tail = 0;
  while (
    tail < current.length - from &&
    tail < next.length - from &&
    current[current.length - 1 - tail] === next[next.length - 1 - tail]
  )
    tail++;
  return { from, to: current.length - tail, insert: next.slice(from, next.length - tail) };
}
