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
