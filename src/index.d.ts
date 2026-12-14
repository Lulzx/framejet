export * from './scene.js';
import type { Format, Timing } from './scene.js';
export type Options = Partial<Format> & { seed?: number; props?: Record<string, unknown> };
export type RenderOptions = Options & {
  output: string;
  at?: number;
  overwrite?: boolean;
  chrome?: string;
  audio?: string;
  encoder?: 'auto' | 'webcodecs' | 'ffmpeg';
  bitrate?: number;
  timeout?: number;
};
export type RenderResult = Timing & {
  output: string;
  seconds: number;
  drawSeconds: number;
  encoder: 'webcodecs' | 'ffmpeg' | 'png';
  acceleration?: string;
  realtime?: number;
  at?: number;
};
export function render(entry: string, options: RenderOptions): Promise<RenderResult>;
export function preview(entry: string, options?: Options): Promise<{ url: string; close(): void }>;
export function chromePath(explicit?: string): string;
