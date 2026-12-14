# Framejet

Write a JavaScript or TypeScript function that draws a frame. Preview it in a browser, seek to any frame, and export H.264 MP4 or a PNG. Canvas 2D, Three.js and custom WebGL renderers share the same clock and export pipeline.

## Video examples

Click a preview to open the full MP4. Each example includes the scene code that produced it.

| Orbit · Three.js | Ripple · Canvas 2D | Crossfade · Both scenes |
| :---: | :---: | :---: |
| [![A multicolored ribbed knot turns in space](media/orbit.gif)](media/orbit.mp4) | [![Colorful concentric waves pulse around a title](media/ripple.gif)](media/ripple.mp4) | [![The animated waves dissolve into the rotating knot](media/cut.gif)](media/cut.mp4) |
| [Watch 12 s](media/orbit.mp4) · [Source](examples/orbit.js) | [Watch 10 s](media/ripple.mp4) · [Source](examples/ripple.js) | [Watch 11 s](media/cut.mp4) · [Source](examples/cut.js) |

The gallery uses short looping GIFs and 720p MP4s for quick loading. Render the original 1080p scenes from the repository with these commands.

```sh
npm ci
node bin/framejet.js render examples/orbit.js -o out/orbit.mp4
node bin/framejet.js render examples/ripple.js -o out/ripple.mp4
node bin/framejet.js render examples/cut.js -o out/cut.mp4
```

## Setup and preview

Use Node 22.12 or newer, an installed Chrome or Chromium, and FFmpeg with ffprobe on your PATH. For the fallback encoder, FFmpeg needs libx264. Set `CHROME_PATH` if browser discovery fails.

From the source directory run

```sh
npm ci
npm run demo
node bin/framejet.js preview examples/cut.js
```

The demo writes `out/orbit.mp4`. Open the local URL printed by preview to play or scrub the two-scene example. Ctrl+C stops the server. Restart preview after changing source files. Preview is silent.

## Use the package in another project

Run `npm pack` in this directory. In a separate npm project, install the resulting archive with its actual path.

```sh
npm install /path/to/framejet-0.1.0.tgz
npx framejet init hello.js
npx framejet preview hello.js
npx framejet still hello.js --at 1.25 -o poster.png
npx framejet render hello.js --props '{"title":"Hello"}' -o hello.mp4
npx framejet init sculpture.js --template orbit
npx framejet bench sculpture.js --runs 3 -o benchmark.mp4 --json
```

Use `--force` to replace a previous export. The CLI refuses to replace scene source during init. The example npm scripts overwrite their own demo and benchmark output. No registry installation by package name is required.

## Write a scene

Save this as `dot.js`. It also works as plain JavaScript without a build step in your project. Framejet bundles the browser entry with esbuild.

```js
import { defineScene, ease } from 'framejet/scene';

export default defineScene({
  width: 1920, height: 1080, fps: 30, duration: 6,
  setup({ canvas, width, height, props }) {
    const c = canvas.getContext('2d');
    return ({ time }) => {
      c.fillStyle = '#0b172c';
      c.fillRect(0, 0, width, height);
      c.fillStyle = props.color ?? '#ffb843';
      c.beginPath();
      c.arc(width * (.2 + .6 * ease(.3, 5.7, time)), height / 2,
        .08 * Math.min(width, height), 0, Math.PI * 2);
      c.fill();
    };
  }
});
```

- `setup` runs once per export attempt. It receives the canvas, width, height, fps, duration in seconds, frame count (`frames`), props and a seeded `random()`. Allocate geometry and sample random starting positions here. A fallback retry starts a new page.
- Return a draw function. `frame` starts at zero, `time = frame / fps`, and `progress` goes from 0 to 1 inclusive or stays 0 for a one-frame scene. Both setup and draw may be async. Compute poses from absolute time so stills and seeking match the movie.
- Draw to the provided canvas or return another matching HTMLCanvasElement or OffscreenCanvas. For WebGL use `preserveDrawingBuffer: true` for reliable capture across async calls. Keep the drawing buffer at the requested size. MP4 output is opaque.
- Import assets by relative path, for example `import logo from './logo.png'`. PNG, JPEG, WebP, SVG, WOFF, WOFF2, TTF and GLB are bundled as data URLs. Decode images in setup with `await image.decode()`. Use trusted local scene code and assets. The preview and capture servers bind to loopback and block external resource fetches. The bundler can read local imports, so this is not a sandbox for untrusted submissions.
- Use `sequence([a,b], {fade: 0.5, fps: 30})` for a half-second overlap, or leave out fade for a cut. Each child has local time and its own canvas. The parent sets the resolution and fps. Total duration is the sum of child durations minus overlaps. All children initialize together, so large timelines with many WebGL contexts should share a renderer inside a single scene.
- Use `--width 1080 --height 1920` for vertical video. Both dimensions must be even. The frame count rounds to the nearest integer. Stills select the frame containing the requested time. The end time is exclusive.
- `--props @settings.json` loads JSON. `--seed 42` sets the random stream. `--audio track.wav` selects one premixed audio track. FFmpeg encodes AAC, trims long audio and pads short audio with silence. `--bitrate 12000000` sets the target video rate in bits per second.

## Node API

```js
import { render } from 'framejet';

const result = await render('./dot.js', {
  output: 'out/portrait.mp4', width: 1080, height: 1920,
  props: { color: '#55e3bc' }, encoder: 'auto', overwrite: true
});
console.log(result.seconds, result.realtime);
```

Use `at: 1.25` and an output ending in .png for a still. The optional `timeout` is the Chromium protocol timeout in milliseconds. `preview(entry, options)` returns a promise for an object with `url` and `close()`. Type declarations are included. Use `framejet/scene` for browser code and `framejet` for Node.

## Where time goes

The scene runs inside Chromium. A fixed frame clock drives drawing independently of playback. WebCodecs takes VideoFrames directly from the canvas, requests H.264 with a hardware preference and emits ordered Annex B chunks. A bounded queue and batched binary writes keep the encoder and disk from accumulating an entire film in memory. FFmpeg packages the stream without another video encode. The fallback streams JPEG frames into libx264. Neither path writes an image sequence.

Use `--encoder webcodecs` to require that path or `--encoder ffmpeg` to force the fallback. Auto mode selects FFmpeg when WebCodecs H.264 is unavailable and retries on detected WebCodecs encoding or frame-count failures. A hardware preference does not prove a particular physical encoder was selected. ffprobe checks the exported dimensions, frame count and duration before the output is installed.

## Local benchmark

Measured on Apple M4 Pro with Node 22.24, Chrome 158 and FFmpeg 9.1, 1920 × 1080, WebCodecs. The included examples report the median of three independent runs. Hardware, GPU contention, encoder availability and scene complexity affect throughput.

| Scene | Video | FPS | Elapsed | Playback duration / elapsed |
| --- | ---: | ---: | ---: | ---: |
| Orbit, Three.js | 12 s | 30 | 3.09 s | 3.88× |
| Ripple, Canvas 2D | 10 s | 30 | 2.65 s | 3.77× |

`npm run benchmark` repeats Orbit. For Ripple use `node bin/framejet.js bench examples/ripple.js --runs 3 --json --force`. Each measured render includes input bundling, browser startup, setup, drawing, encoding, muxing, verification and cleanup. It excludes installation, Node process launch and creation of source assets or music. `drawSeconds` isolates drawing through encoder completion. Values above 1× mean faster than playback. Browser startup alone can dominate very short clips.

Run `npm test` for clock, seeking, export, audio, transition and failure-path tests.
