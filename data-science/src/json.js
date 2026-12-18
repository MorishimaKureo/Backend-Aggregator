import { readFileSync, writeFileSync } from 'node:fs';

export function readJson(path) {
  const text = readFileSync(path, 'utf8');
  return JSON.parse(text.replace(/^\uFEFF/, ''));
}

export function writeJson(path, data) {
  writeFileSync(path, JSON.stringify(data, null, 2) + '\n');
}
