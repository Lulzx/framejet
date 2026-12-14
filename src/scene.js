// No Node dependencies. Also used inside the browser bundle.
export function defineScene(scene) {
  return scene;
}
export function timing(width, height, fps, duration) {
  if (![width, height].every((x) => Number.isSafeInteger(x) && x >= 2 && x <= 8192 && x % 2 === 0))
    throw Error('Width and height must be even integers from 2 to 8192');
  if (!Number.isInteger(fps) || fps < 1 || fps > 240)
    throw Error('fps must be an integer from 1 to 240');
  if (!Number.isFinite(duration) || duration <= 0 || duration > 86400)
    throw Error('Duration must be positive and at most 86400 seconds');
  const frames = Math.round(duration * fps);
  if (!frames) throw Error('Duration is shorter than half a frame');
  return { width, height, fps, frames, duration: frames / fps };
}
export function clock(frame, { fps, frames }) {
  if (!Number.isInteger(frame) || frame < 0 || frame >= frames) throw Error('Frame out of range');
  return { frame, time: frame / fps, progress: frames === 1 ? 0 : frame / (frames - 1) };
}
export function random(seed = 1) {
  let state = seed >>> 0;
  return () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
}
export function ease(start, end, t) {
  const u = Math.min(1, Math.max(0, (t - start) / (end - start)));
  return u * u * (3 - 2 * u);
}

// Small, seekable timelines. The parent defines resolution and cadence.
// Each child gets a private canvas because 2D and WebGL contexts can't share one.
export function sequence(scenes, { fade = 0, ...format } = {}) {
  if (!scenes.length || !Number.isFinite(fade) || fade < 0)
    throw Error('Expected at least one scene and a nonnegative fade');
  let end = 0;
  const cuts = scenes.map((scene, i) => {
    if (
      !Number.isFinite(scene.duration) ||
      scene.duration <= 0 ||
      scene.duration < fade * ((i > 0) + (i < scenes.length - 1))
    )
      throw Error('Invalid scene duration or overlapping fades at scene ' + i);
    const start = end - (i ? fade : 0);
    end = start + scene.duration;
    return { scene, start, end };
  });
  return defineScene({
    ...format,
    duration: end,
    async setup(ctx) {
      const { canvas, fps, width, height } = ctx;
      if (Math.round(end * fps) !== ctx.frames) throw Error('A sequence controls its own duration');
      const output = canvas.getContext('2d', { alpha: false });
      const layers = [];
      for (const { scene, start, end } of cuts) {
        const target = document.createElement('canvas');
        target.width = width;
        target.height = height;
        const first = Math.round(start * fps),
          last = Math.round(end * fps),
          frames = last - first;
        if (!frames) throw Error('Each scene needs at least one frame');
        const draw = await scene.setup({ ...ctx, canvas: target, frames, duration: frames / fps });
        layers.push({ first, last, frames, target, draw });
      }
      return async ({ frame }) => {
        output.fillStyle = 'black';
        output.fillRect(0, 0, width, height);
        for (const [i, layer] of layers.entries()) {
          if (frame < layer.first || frame >= layer.last) continue;
          const t = clock(frame - layer.first, { fps, frames: layer.frames });
          const view = await layer.draw(t);
          const overlap = i ? layers[i - 1].last - layer.first : 0;
          output.globalAlpha = overlap ? ease(0, overlap, t.frame) : 1;
          output.drawImage(
            view instanceof HTMLCanvasElement || view instanceof OffscreenCanvas ? view : layer.target,
            0,
            0,
            width,
            height,
          );
          output.globalAlpha = 1;
        }
      };
    },
  });
}
