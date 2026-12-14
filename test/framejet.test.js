import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import puppeteer from 'puppeteer-core';
import { render, chromePath, preview, timing, clock, random, sequence } from '../src/index.js';

test('fixed sample clock and seeded random numbers', () => {
  const spec = timing(1280, 720, 24, 1.51);
  assert.equal(spec.frames, 36);
  assert.deepEqual(clock(35, spec), { frame: 35, time: 35 / 24, progress: 1 });
  assert.equal(clock(0, timing(2, 2, 1, 1)).progress, 0);
  assert.throws(() => clock(36, spec));
  assert.throws(() => timing(641, 480, 30, 2));
  assert.throws(() => timing(640, 480, 0, 1));
  assert.throws(() => sequence([{ duration: 1 }, { duration: 1 }], { fade: 2 }));
  const a = random(11),
    b = random(11);
  for (let i = 0; i < 100; i++) assert.equal(a(), b());
});

const dir = await mkdtemp(path.join(tmpdir(), 'framejet-'));
test.after(() => rm(dir, { recursive: true, force: true }));
const entry = path.join(dir, 'clip.ts'),
  output = path.join(dir, 'test.mp4');
await writeFile(
  entry,
  `
import { defineScene } from 'framejet/scene';
const duration:number=1;
export default defineScene({duration,width:160,height:90,fps:12,
 async setup({canvas,props}) {
  const c=canvas.getContext('2d');
  return ({frame})=>{
   if(props.fail&&frame===4)throw Error('intentional scene error');
   c.fillStyle=frame<6?'red':'blue';c.fillRect(0,0,160,90);
  }
 }
});
`,
);
function decode(file) {
  return execFileSync('ffmpeg', [
    '-v',
    'error',
    '-xerror',
    '-i',
    file,
    '-vf',
    'scale=1:1',
    '-pix_fmt',
    'rgb24',
    '-f',
    'rawvideo',
    '-',
  ]);
}
test('auto and fallback retain all frames, order, colors and soundtrack length', async () => {
  for (const encoder of ['auto', 'ffmpeg']) {
    const audio = path.join(dir, 'tone.wav');
    execFileSync('ffmpeg', [
      '-loglevel',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=330:duration=' + (encoder === 'auto' ? '0.27' : '2.25'),
      audio,
    ]);
    const result = await render(entry, { output, encoder, audio, overwrite: true });
    assert.equal(result.frames, 12);
    const rgb = decode(output);
    assert.equal(rgb.length, 36);
    for (let i = 0; i < 12; i++) assert.ok(rgb[i * 3 + (i < 6 ? 0 : 2)] > 200);
  }
});
test('still resolves the frame at the requested time and is reproducible', async () => {
  const file = path.join(dir, 'still.png');
  await render(entry, { output: file, at: 0.5 });
  const bytes = await readFile(file);
  assert.ok(decode(file)[2] > 200);
  await render(entry, { output: file, at: 0.5, overwrite: true });
  assert.deepEqual(await readFile(file), bytes);
});
test('errors leave prior files intact and clean up partial output', async () => {
  const safe = path.join(dir, 'protected.mp4');
  await writeFile(safe, 'keep me');
  await assert.rejects(render(entry, { output: safe }), /already exists/);
  await assert.rejects(
    render(entry, { output: safe, props: { fail: true }, overwrite: true }),
    /intentional scene error/,
  );
  assert.equal(await readFile(safe, 'utf8'), 'keep me');
  assert.equal((await readdir(dir)).filter((x) => x.startsWith('.')).length, 0);
});
test('preview serves only the bundled scene and supports seeking', async () => {
  const s = await preview(entry);
  try {
    assert.equal((await fetch(s.url + 'package.json')).status, 404);
    const executablePath = chromePath();
    const b = await puppeteer.launch({ executablePath });
    try {
      const p = await b.newPage();
      await p.goto(s.url);
      await p.waitForSelector('input', { timeout: 5000 });
      await p.$eval('input', (e) => {
        e.value = 8;
        e.dispatchEvent(new Event('input'));
      });
      await p.waitForFunction(() => document.querySelector('output').textContent === '0.67 s', {
        timeout: 3000,
      });
      assert.equal(
        await p.$eval('canvas', (e) => e.getContext('2d').getImageData(0, 0, 1, 1).data[2]),
        255,
      );
    } finally {
      await b.close();
    }
  } finally {
    s.close();
  }
});
test('crossfade mixes two isolated contexts at the midpoint', async () => {
  const file = path.join(dir, 'cut.js');
  await writeFile(
    file,
    `
 import {sequence} from 'framejet/scene';
 const solid = color => ({ duration:1, setup({canvas}) {
  const ctx=canvas.getContext('2d');
  return ()=>{ctx.fillStyle=color;ctx.fillRect(0,0,160,90)};
 }});
 export default sequence([solid('red'),solid('blue')],{width:160,height:90,fps:12,fade:.5});`,
  );
  const png = path.join(dir, 'mix.png');
  const info = await render(file, { output: png, at: 0.75 });
  assert.equal(info.duration, 1.5);
  const rgb = decode(png);
  assert.ok(Math.abs(rgb[0] - 128) < 4 && Math.abs(rgb[2] - 128) < 4);
});
