import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** Règles de `public/_headers` : chemin → lignes d'en-têtes. */
function readRules(): Map<string, string[]> {
  const rules = new Map<string, string[]>();
  let current: string[] = [];
  for (const line of readFileSync(new URL('../public/_headers', import.meta.url), 'utf8').split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('#')) continue;
    if (/^\s/.test(line)) {
      current.push(line.trim());
      continue;
    }
    current = [];
    rules.set(line.trim(), current);
  }
  return rules;
}

describe('public/_headers', () => {
  // Cloudflare pose aussi ces en-têtes sur les réponses 404 : gardé un an, un fichier demandé pendant
  // qu'un déploiement se propage resterait « introuvable », et l'app ne s'ouvrirait plus.
  it('never lets the browser keep a file of /assets/ without checking it again', () => {
    expect(readRules().get('/assets/*')).toEqual(['Cache-Control: no-cache']);
  });

  it('always checks the page and the service worker again', () => {
    for (const path of ['/', '/index.html', '/sw.js']) expect(readRules().get(path)).toContain('Cache-Control: no-cache');
  });
});
