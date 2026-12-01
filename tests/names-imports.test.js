import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

// (KV23) src/core/names.js importerar ingenting (ARKITEKTUR.md del 13, spec
// delsteg 1). Byggd som tests/category-imports.test.js: filen importerar inget
// ur src/ statiskt, kroken registreras först och names.js laddas därefter med
// en dynamisk import, så att varje upplöst adress kommer från names.js.
const resolved = [];
registerHooks({
  resolve(specifier, context, nextResolve) {
    const result = nextResolve(specifier, context);
    resolved.push(result.url);
    return result;
  }
});

await import('../src/core/names.js');

test('(KV23) names.js laddar ingen annan modul', () => {
  assert.deepEqual([...new Set(resolved)].sort(), [new URL('../src/core/names.js', import.meta.url).href]);
});

// Den råa källtexten, utan borttagningssteg: ordet import får inte stå alls,
// och inte heller require, process, getBuiltinModule eller node:.
test('(KV23) names.js har inte ordet import, och inte require, process, getBuiltinModule eller node:', () => {
  const source = readFileSync(new URL('../src/core/names.js', import.meta.url), 'utf8');
  assert.equal((source.match(/\bimport\b/g) ?? []).length, 0, 'names.js har ordet import');
  for (const pattern of [/\brequire\b/, /\bprocess\b/, /getBuiltinModule/, /node:/]) {
    assert.equal(pattern.test(source), false, `names.js matchar ${pattern}`);
  }
});
