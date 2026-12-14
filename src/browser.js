import scene from 'framejet:entry';
import { clock, timing, random } from './scene.js';

async function open(options) {
  const spec = timing(
    options.width ?? scene.width ?? 1920,
    options.height ?? scene.height ?? 1080,
    options.fps ?? scene.fps ?? 30,
    options.duration ?? scene.duration,
  );
  const canvas = document.createElement('canvas');
  canvas.width = spec.width;
  canvas.height = spec.height;
  document.body.replaceChildren(canvas);
  if (typeof scene.setup !== 'function')
    throw Error('The scene must export default {duration, setup(ctx) { return draw }}');
  const draw = await scene.setup({
    ...spec,
    canvas,
    random: random(options.seed),
    props: options.props ?? {},
  });
  if (typeof draw !== 'function') throw Error('setup must return a frame function');
  await document.fonts.ready;
  const paint = async (frame) => {
    const result = await draw(clock(frame, spec));
    const surface =
      result instanceof HTMLCanvasElement || result instanceof OffscreenCanvas ? result : canvas;
    if (surface.width !== spec.width || surface.height !== spec.height)
      throw Error('Draw canvas size does not match the requested dimensions');
    return surface;
  };
  return { spec, paint };
}

function image(canvas, type) {
  if (canvas instanceof OffscreenCanvas) return canvas.convertToBlob({ type, quality: 0.965 });
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(Error('Canvas capture failed'))), type, 0.965),
  );
}
async function codec(spec, options) {
  if (options.still) return 'png';
  if (options.encoder !== 'ffmpeg' && globalThis.VideoEncoder) {
    const pixels = spec.width * spec.height;
    // Constrained baseline, Annex B. No B frames: decode and display order agree.
    const level = pixels > 2228224 || pixels * spec.fps > 133693440 ? '34' : '2a';
    const config = {
      codec: 'avc1.42E0' + level,
      width: spec.width,
      height: spec.height,
      framerate: spec.fps,
      bitrate: options.bitrate ?? Math.round(Math.max(1500000, pixels * spec.fps * 0.36)),
      latencyMode: 'realtime',
      avc: { format: 'annexb' },
    };
    for (const hardwareAcceleration of ['prefer-hardware', 'no-preference']) {
      const c = { ...config, hardwareAcceleration };
      if ((await VideoEncoder.isConfigSupported(c)).supported) return c;
    }
  }
  if (options.encoder === 'webcodecs') throw Error('H.264 WebCodecs unavailable at these settings');
  return 'ffmpeg';
}
async function send(blob) {
  const res = await fetch('./stream', { method: 'POST', body: blob });
  if (!res.ok) throw Error('Encoder stopped accepting data: ' + (await res.text()));
}
let job;
window.prepare = async (options) => {
  const { spec, paint } = await open(options);
  const config = await codec(spec, options);
  job = { spec, paint, config, options };
  return {
    ...spec,
    encoder: typeof config === 'string' ? config : 'webcodecs',
    acceleration: config.hardwareAcceleration,
  };
};
window.run = async () => {
  const { spec, paint, config, options } = job;
  if (config === 'png') {
    const frame = Math.floor(options.at * spec.fps);
    await send(await image(await paint(frame), 'image/png'));
    return;
  }
  let batch = [],
    failure,
    encoder,
    count = 0,
    previous = -1;
  // Keep both the GPU queue and outgoing memory bounded. Awaiting the POST
  // propagates slow filesystem or FFmpeg writes back to the frame producer.
  const drain = async () => {
    if (failure) throw failure;
    if (!batch.length) return;
    const bytes = new Blob(batch);
    batch = [];
    await send(bytes);
  };
  if (config !== 'ffmpeg') {
    encoder = new VideoEncoder({
      output(chunk) {
        if (chunk.timestamp <= previous) failure = Error('Encoder reordered frames');
        previous = chunk.timestamp;
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        batch.push(data);
        count++;
      },
      error(e) {
        failure = e;
      },
    });
    encoder.configure(config);
  }
  try {
    for (let i = 0; i < spec.frames; i++) {
      if (failure) throw failure;
      const canvas = await paint(i);
      if (encoder) {
        const frame = new VideoFrame(canvas, {
          timestamp: Math.round((i * 1e6) / spec.fps),
          alpha: 'discard',
        });
        try {
          encoder.encode(frame, { keyFrame: i % (2 * spec.fps) === 0 });
        } finally {
          frame.close();
        }
        if (encoder.encodeQueueSize >= 6)
          await new Promise((resolve) => encoder.addEventListener('dequeue', resolve, { once: true }));
      } else {
        batch.push(await image(canvas, 'image/jpeg'));
        count++;
      }
      if (batch.length >= 8) await drain();
    }
    if (encoder) await encoder.flush();
    await drain();
    if (count !== spec.frames) throw Error('Encoded ' + count + ' of ' + spec.frames + ' frames');
  } finally {
    if (encoder && encoder.state !== 'closed') encoder.close();
  }
};
window.preview = async () => {
  const { spec, paint } = job;
  const slider = document.createElement('input');
  slider.type = 'range';
  slider.min = 0;
  slider.max = spec.frames - 1;
  slider.value = 0;
  const button = document.createElement('button');
  button.textContent = 'Play';
  const label = document.createElement('output');
  document.body.append(button, slider, label);
  let playing = false,
    origin = 0,
    last = -1;
  button.onclick = () => {
    playing = !playing;
    button.textContent = playing ? 'Pause' : 'Play';
    origin = performance.now() - (Number(slider.value) * 1000) / spec.fps;
  };
  slider.oninput = () => {
    origin = performance.now() - (Number(slider.value) * 1000) / spec.fps;
  };
  async function tick() {
    if (playing)
      slider.value = Math.floor(((performance.now() - origin) * spec.fps) / 1000) % spec.frames;
    const frame = Number(slider.value);
    if (frame !== last) {
      const surface = await paint(frame);
      const visible = document.querySelector('canvas');
      if (surface !== visible) visible.getContext('2d').drawImage(surface, 0, 0);
      label.textContent = (frame / spec.fps).toFixed(2) + ' s';
      last = frame;
    }
    requestAnimationFrame(tick);
  }
  await tick();
};
