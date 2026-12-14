import { build } from 'esbuild';
import puppeteer from 'puppeteer-core';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { existsSync, createWriteStream } from 'node:fs';
import { mkdir, rename, rm, link } from 'node:fs/promises';
import { finished } from 'node:stream/promises';
import path from 'node:path';
export { defineScene, sequence, random, ease, clock, timing } from './scene.js';
const exec = promisify(execFile);
const here = import.meta.dirname;

export function chromePath(explicit) {
  const locations = [
    explicit || process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    ...[process.env.PROGRAMFILES, process.env.LOCALAPPDATA]
      .filter(Boolean)
      .map((d) => path.join(d, 'Google/Chrome/Application/chrome.exe')),
  ];
  const result = explicit || process.env.CHROME_PATH || locations.find((f) => f && existsSync(f));
  if (!result) throw Error('Chrome not found. Set CHROME_PATH to a Chrome or Chromium executable.');
  return result;
}

async function host(entry, receive, previewOptions) {
  const source = path.resolve(entry);
  const bundle = await build({
    entryPoints: [path.join(here, 'browser.js')],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    logLevel: 'silent',
    nodePaths: [path.resolve(here, '../node_modules'), path.resolve(here, '../..')],
    loader: Object.fromEntries(
      ['png', 'jpg', 'jpeg', 'webp', 'svg', 'woff', 'woff2', 'ttf', 'glb'].map((k) => [
        '.' + k,
        'dataurl',
      ]),
    ),
    alias: { 'framejet:entry': source, 'framejet/scene': path.join(here, 'scene.js') },
  });
  const route = '/' + randomUUID() + '/';
  const html = `<!doctype html><meta charset="utf-8"><title>Framejet</title><style>
 body{background:#101218;color:white;text-align:center;font:16px system-ui;margin:0}
 canvas{display:block;margin:1em auto;max-width:96vw;max-height:86vh}input{width:60vw;vertical-align:middle;margin:1em}
 </style><body><script type="module" src="./scene.js"></script></body>`;
  const js =
    bundle.outputFiles[0].text +
    (previewOptions
      ? '\nwindow.prepare(' +
        JSON.stringify(previewOptions) +
        ').then(window.preview).catch(e=>document.body.textContent=e.stack);'
      : '');
  let origin;
  const server = http.createServer(async (req, res) => {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; script-src 'self'; connect-src 'self' data: blob:; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:",
    );
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (req.headers.host !== origin?.host) return res.writeHead(403).end();
    if (req.url === route && req.method === 'GET')
      return res.writeHead(200, { 'Content-Type': 'text/html' }).end(html);
    if (req.url === route + 'scene.js' && req.method === 'GET')
      return res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(js);
    if (
      req.url === route + 'stream' &&
      req.method === 'POST' &&
      req.headers.origin === origin.origin &&
      receive
    ) {
      try {
        await receive(req);
        res.writeHead(204).end();
      } catch (err) {
        res.writeHead(500).end(err.message);
      }
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise((ok, no) => server.once('error', no).listen(0, '127.0.0.1', ok));
  origin = new URL('http://127.0.0.1:' + server.address().port + route);
  return {
    url: origin.href,
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}

export function preview(entry, options = {}) {
  return host(entry, null, { ...options, encoder: 'ffmpeg', still: false });
}

function sink(file, spec, opts) {
  let stream,
    child,
    stderr = '',
    error;
  if (spec.encoder === 'png') stream = createWriteStream(file);
  else {
    const copy = spec.encoder === 'webcodecs';
    const args = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      ...(copy
        ? ['-fflags', '+genpts', '-r', String(spec.fps), '-f', 'h264']
        : ['-framerate', String(spec.fps), '-f', 'image2pipe', '-vcodec', 'mjpeg']),
      '-i',
      'pipe:0',
      ...(opts.audio ? ['-i', path.resolve(opts.audio)] : []),
      '-map',
      '0:v:0',
      ...(copy
        ? ['-c:v', 'copy']
        : [
            '-vf',
            'scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p',
            '-colorspace',
            'bt709',
            '-color_trc',
            'bt709',
            '-color_primaries',
            'bt709',
            '-c:v',
            'libx264',
            '-preset',
            'veryfast',
            ...(opts.bitrate ? ['-b:v', String(opts.bitrate)] : ['-crf', '17']),
          ]),
      ...(opts.audio
        ? ['-map', '1:a:0', '-af', 'apad', '-t', String(spec.duration), '-c:a', 'aac', '-b:a', '192k']
        : []),
      '-movflags',
      '+faststart',
      file,
    ];
    child = spawn('ffmpeg', args, { stdio: ['pipe', 'ignore', 'pipe'] });
    stream = child.stdin;
    child.stderr.on('data', (b) => {
      stderr = (stderr + b).slice(-3000);
    });
  }
  const done = child
    ? new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('close', (code) =>
          code === 0 ? resolve() : reject(Error('FFmpeg: ' + (stderr || code))),
        );
      })
    : finished(stream);
  done.catch((e) => {
    error = e;
  });
  stream.on('error', (e) => {
    error = e;
  });
  return {
    async write(req) {
      for await (const data of req) {
        if (error) throw error;
        await new Promise((ok, no) => stream.write(data, (e) => (e ? no(e) : ok())));
      }
    },
    get error() {
      return stderr || error?.message;
    },
    async end() {
      stream.end();
      await done;
    },
    async abort() {
      stream.destroy();
      if (child && child.exitCode === null) child.kill('SIGKILL');
      await done.catch(() => {});
    },
  };
}

async function verify(file, spec, audio) {
  const { stdout } = await exec('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'stream=codec_type,width,height,nb_frames,duration',
    '-of',
    'json',
    file,
  ]);
  const streams = JSON.parse(stdout).streams;
  const v = streams.find((s) => s.codec_type === 'video');
  if (
    !v ||
    v.width !== spec.width ||
    v.height !== spec.height ||
    +v.nb_frames !== spec.frames ||
    !(Math.abs(+v.duration - spec.duration) < 0.5 / spec.fps)
  )
    throw Error('Output video failed verification: ' + stdout);
  if (
    audio &&
    !streams.some((s) => s.codec_type === 'audio' && Math.abs(+s.duration - spec.duration) < 0.06)
  )
    throw Error('Output audio failed verification');
}

export async function render(entry, options = {}) {
  const start = performance.now();
  const { at, output, encoder = 'auto', bitrate, audio, overwrite = false, timeout = 600000 } = options;
  const still = at !== undefined,
    ext = still ? '.png' : '.mp4';
  if (!Number.isSafeInteger(timeout) || timeout <= 0)
    throw Error('Timeout must be positive milliseconds');
  if (!output || path.extname(output).toLowerCase() !== ext)
    throw Error('Expected output path ending in ' + ext);
  if (!['webcodecs', 'auto', 'ffmpeg'].includes(encoder)) throw Error('Invalid encoder');
  if (bitrate !== undefined && (!Number.isSafeInteger(bitrate) || bitrate <= 0))
    throw Error('Bitrate must be positive bits per second');
  if (still && (!Number.isFinite(at) || at < 0)) throw Error('Invalid still time');
  const dest = path.resolve(output);
  if (!overwrite && existsSync(dest))
    throw Error('Output already exists. Use --force to replace ' + dest);
  if (audio && !existsSync(audio)) throw Error('Missing audio: ' + audio);
  if (still && audio) throw Error('A still does not take audio');
  if (!still) await Promise.all(['ffmpeg', 'ffprobe'].map((cmd) => exec(cmd, ['-version'])));
  const executablePath = chromePath(options.chrome);
  await mkdir(path.dirname(dest), { recursive: true });
  const temp = path.join(path.dirname(dest), '.' + randomUUID() + ext);
  let browser, target, server, spec, drawSeconds;
  try {
    server = await host(entry, (req) => target.write(req));
    browser = await puppeteer.launch({
      executablePath,
      headless: true,
      protocolTimeout: timeout,
      args: ['--enable-gpu', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])],
    });
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    await page.goto(server.url, { waitUntil: 'load' });
    const config = {
      width: options.width,
      height: options.height,
      fps: options.fps,
      duration: options.duration,
      props: options.props,
      seed: options.seed,
      encoder,
      bitrate,
      still,
      at,
    };
    if (errors.length) throw Error(errors.join('\n'));
    for (;;) {
      spec = await page.evaluate((o) => window.prepare(o), config);
      target = sink(temp, spec, options);
      const before = performance.now();
      try {
        await page.evaluate(() => window.run());
        if (errors.length) throw Error(errors.join('\n'));
        await target.end();
        drawSeconds = (performance.now() - before) / 1000;
        if (!still) await verify(temp, spec, audio);
        break;
      } catch (e) {
        const detail = target.error;
        await target.abort();
        if (
          encoder === 'auto' &&
          spec.encoder === 'webcodecs' &&
          /VideoEncoder|EncodingError|Encoder reordered|Encoded \d+ of|Encoding failed|codec initialization/i.test(
            e.message,
          )
        ) {
          config.encoder = 'ffmpeg';
          await page.reload();
          continue;
        }
        throw detail ? Error(detail, { cause: e }) : e;
      }
    }
    if (overwrite) await rename(temp, dest);
    else await link(temp, dest);
  } finally {
    await browser?.close().catch(() => {});
    server?.close();
    await target?.abort();
    await rm(temp, { force: true });
  }
  const seconds = (performance.now() - start) / 1000;
  return {
    ...spec,
    output: dest,
    seconds,
    drawSeconds,
    ...(still ? { at } : { realtime: spec.duration / seconds }),
  };
}
