export type Format = { width: number; height: number; fps: number; duration: number };
export type Timing = Format & { frames: number };
export type Frame = { frame: number; time: number; progress: number };
export type Draw = (
  frame: Frame,
) => void | HTMLCanvasElement | OffscreenCanvas | Promise<void | HTMLCanvasElement | OffscreenCanvas>;
export type Context<P = Record<string, unknown>> = Timing & {
  canvas: HTMLCanvasElement;
  props: P;
  random: () => number;
};
export type Scene<P = Record<string, unknown>> = Partial<Format> & {
  duration: number;
  setup(context: Context<P>): Draw | Promise<Draw>;
};
export function defineScene<P = Record<string, unknown>>(scene: Scene<P>): Scene<P>;
export function sequence<P = Record<string, unknown>>(
  scenes: Scene<P>[],
  format?: Partial<Omit<Format, 'duration'>> & { fade?: number },
): Scene<P>;
export function timing(width: number, height: number, fps: number, duration: number): Timing;
export function clock(frame: number, format: Pick<Timing, 'fps' | 'frames'>): Frame;
export function ease(start: number, end: number, t: number): number;
export function random(seed?: number): () => number;
