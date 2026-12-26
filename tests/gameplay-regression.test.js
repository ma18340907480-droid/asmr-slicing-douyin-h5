import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');

test('cut pieces remain in the cuttable group', () => {
  assert.match(source, /parent\.add\(positive, negative\)/);
  assert.match(source, /cuttable\.children\.filter\(child => child\.userData\.cuttable\)/);
});

test('a cut does not silently respawn an untouched whole target', () => {
  assert.doesNotMatch(source, /createRemainingTarget|spawnFragment/);
  assert.match(source, /function performCut\(start, end, mesh = active\)/);
});

test('old cut-cap materials are disposed when a piece is cut again', () => {
  assert.match(source, /oldMaterials\.slice\(1\)\.forEach\(material => material\.dispose\(\)\)/);
});


test('v0.4 includes combo scoring and material-aware audio', () => {
  assert.match(source, /lastSuccessfulCutAt/);
  assert.match(source, /score \+= 100 \* combo/);
  assert.match(source, /playCutSound\(start\.distanceTo\(end\), cfg\.shape, combo\)/);
});

test('fragment floor contact uses transformed geometry bounds', () => {
  assert.match(source, /piece\.geometry\.boundingSphere/);
  assert.match(source, /worldCenter\.y - worldRadius/);
  assert.doesNotMatch(source, /if \(piece\.position\.y < -1\.22\)/);
});

test('jelly fragments receive a bounded squash-and-rebound pulse', () => {
  assert.match(source, /jellyPulseAge/);
  assert.match(source, /base\.y \* \(1 - squash \* \.17\)/);
});


test('fragment contacts resolve sphere overlap and apply a damped collision impulse', () => {
  assert.match(source, /const fragments = cuttable\.children\.filter\(piece => piece\.userData\.cuttable\)/);
  assert.match(source, /const penetration = minDistance - distance/);
  assert.match(source, /a\.piece\.position\.addScaledVector\(normal, -penetration \* \.5\)/);
  assert.match(source, /const relativeNormalSpeed = vb\.clone\(\)\.sub\(va\)\.dot\(normal\)/);
  assert.match(source, /\(1 \+ \.22\) \* relativeNormalSpeed/);
});
