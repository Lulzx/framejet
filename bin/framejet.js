#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { copyFile, readFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { render, preview } from '../src/index.js';

const help = `Framejet • render JavaScript scenes to video

  framejet init movie.js [--template ripple|orbit]
  framejet preview movie.js
  framejet still movie.js --at 1.5 -o frame.png
  framejet render movie.js -o film.mp4 [--audio track.wav]
  framejet bench movie.js -o sample.mp4 [--runs 3]

  -o, --output FILE     default: out/<scene>.mp4 or .png
  --width N --height N  even pixel dimensions
  --fps N --duration S  integer fps, seconds
  --encoder MODE        auto, webcodecs, ffmpeg
  --bitrate N           bits per second
  --props JSON          scene parameters, or @file.json
  --seed N              reproducible random stream
  --chrome FILE         browser executable, or set CHROME_PATH
  --force               allow replacement after a successful export
  --json                print machine-readable results`;

async function main() {
  const strings = [
    'width',
    'height',
    'duration',
    'fps',
    'at',
    'seed',
    'encoder',
    'audio',
    'chrome',
    'props',
    'runs',
    'template',
    'bitrate',
  ];
  const {
    values: v,
    positionals: [cmd, entry, ...extra],
  } = parseArgs({
    allowPositionals: true,
    options: {
      ...Object.fromEntries(strings.map((k) => [k, { type: 'string' }])),
      output: { type: 'string', short: 'o' },
      force: { type: 'boolean' },
      json: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (v.help || !cmd || cmd === 'help') return console.log(help);
  if (!entry || extra.length || !['init', 'preview', 'still', 'render', 'bench'].includes(cmd))
    throw Error(help);
  if (cmd === 'init') {
    const t = v.template ?? 'ripple';
    if (!['ripple', 'orbit'].includes(t)) throw Error('Use --template orbit or ripple');
    await copyFile(
      path.resolve(import.meta.dirname, '../examples/' + t + '.js'),
      entry,
      constants.COPYFILE_EXCL,
    );
    console.log('Created ' + entry);
    return;
  }
  for (const k of ['width', 'height', 'duration', 'fps', 'at', 'seed', 'runs', 'bitrate'])
    if (v[k] !== undefined) {
      v[k] = Number(v[k]);
      if (!Number.isFinite(v[k])) throw Error('Invalid --' + k);
    }
  if (v.props !== undefined)
    v.props = JSON.parse(v.props.startsWith('@') ? await readFile(v.props.slice(1), 'utf8') : v.props);
  if (cmd !== 'still' && v.at !== undefined) throw Error('--at is only for stills');
  if (cmd === 'preview') {
    const server = await preview(entry, v);
    console.log('Preview: ' + server.url);
    process.once('SIGINT', () => server.close());
    return;
  }
  const still = cmd === 'still',
    runs = cmd === 'bench' ? (v.runs ?? 3) : 1;
  if (!Number.isSafeInteger(runs) || runs < 1 || runs > 100) throw Error('Use 1 to 100 runs');
  const output = v.output ?? 'out/' + path.parse(entry).name + (still ? '.png' : '.mp4');
  const results = [];
  for (let i = 0; i < runs; i++) {
    const result = await render(entry, {
      ...v,
      output,
      overwrite: v.force || i > 0,
      at: still ? (v.at ?? 0) : undefined,
    });
    results.push(result);
    if (!v.json)
      console.log(
        result.output,
        '•',
        result.encoder,
        '•',
        result.seconds.toFixed(2) + 's',
        still ? '' : result.realtime.toFixed(2) + '× realtime',
      );
  }
  if (cmd === 'bench') {
    const times = results.map((r) => r.seconds).sort((a, b) => a - b);
    const median = (times[Math.floor(runs / 2)] + times[Math.floor((runs - 1) / 2)]) / 2;
    const speed = results[0].duration / median;
    console.log(
      v.json
        ? JSON.stringify({ results, medianSeconds: median, medianRealtime: speed })
        : 'Median ' + median.toFixed(2) + 's • ' + speed.toFixed(2) + '× realtime',
    );
  } else if (v.json) console.log(JSON.stringify(results[0]));
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
