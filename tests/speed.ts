/**
 * The time a worst case may take, in milliseconds. The limits are set for a developer's machine.
 * A shared CI machine that runs other tests at the same time was measured 5.5 times slower than an
 * idle laptop, so it gets five times as long. Time that grows with the square of the input still fails.
 */
export function limitMs(ms: number): number {
  return process.env.CI ? ms * 5 : ms;
}
