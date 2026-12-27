/** Round numbers for an axis from 0 to at least `max`, for example 0, 200, 400, 600. */
export function axisTicks(max: number, count = 4): number[] {
  const rough = Math.max(1, max) / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, [1, 2, 5, 10].map((factor) => factor * power).find((candidate) => candidate >= rough)!);
  const ticks = [0];
  while (ticks[ticks.length - 1] < max || ticks.length < 2) {
    ticks.push(ticks[ticks.length - 1] + step);
  }
  return ticks;
}

/** Positions of labels that have room next to each other, always with the last one. */
export function labelIndexes(length: number, room: number): number[] {
  const every = Math.max(1, Math.ceil(length / Math.max(1, room)));
  const indexes: number[] = [];
  for (let index = length - 1; index >= 0; index -= every) {
    indexes.unshift(index);
  }
  return indexes;
}
