import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

// (KM19) prövar vilka moduler src/core/category.js faktiskt laddar, inte hur
// importerna är stavade. Filen importerar inget ur src/ statiskt: kroken
// registreras först, och category.js laddas därefter med en dynamisk import,
// så att varje upplöst adress som kroken ser kommer från category.js och dess
// beroenden.
const resolved = [];
registerHooks({
  resolve(specifier, context, nextResolve) {
    const result = nextResolve(specifier, context);
    resolved.push(result.url);
    return result;
  }
});

await import('../src/core/category.js');

test('(KM19) category.js laddar exakt category.js, dates.js, entry.js och money.js i src/core/', () => {
  const expected = ['category.js', 'dates.js', 'entry.js', 'money.js']
    .map((file) => new URL(`../src/core/${file}`, import.meta.url).href)
    .sort();
  assert.deepEqual([...new Set(resolved)].sort(), expected);
});

// Kroken ser bara det som laddas vid importen. Det som laddas först när en
// funktion körs (en dynamisk import, require eller en inbyggd modul) prövas
// i den råa källtexten, utan något borttagningssteg: ett steg som tar bort
// kommentarer läser // i ett reguljärt uttryck som en kommentar. Kod,
// strängar, reguljära uttryck och kommentarer prövas alltså alla. Kravet är
// förankrat i rollen: ordet import står bara i en statisk importrad, vad som än
// står mellan ordet och en parentes. Vilka filer raderna laddar prövar kroken.
const IMPORT_WORD = /\bimport\b/g;
const STATIC_IMPORT_LINE = /^import \{[^}]*\} from '\.\/[a-z-]+\.js';\r?$/gm;
const FORBIDDEN = [/\brequire\b/, /\bprocess\b/, /getBuiltinModule/, /node:/];

test('(KM19) ordet import står bara i statiska importrader, och require, process och node: står ingenstans', () => {
  const source = readFileSync(new URL('../src/core/category.js', import.meta.url), 'utf8');
  const words = (source.match(IMPORT_WORD) ?? []).length;
  const lines = (source.match(STATIC_IMPORT_LINE) ?? []).length;
  assert.equal(words, lines, `category.js har ordet import ${words} gånger men ${lines} statiska importrader`);
  for (const pattern of FORBIDDEN) {
    assert.equal(pattern.test(source), false, `category.js matchar ${pattern}`);
  }
});
