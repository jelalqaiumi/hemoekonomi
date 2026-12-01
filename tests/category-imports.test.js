import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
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

test('(KM19) category.js laddar exakt category.js, dates.js, entry.js, money.js och names.js i src/core/', () => {
  const expected = ['category.js', 'dates.js', 'entry.js', 'money.js', 'names.js']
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

// Från paket 8 läses varje .js-fil i src/core/, vald med en katalogläsning och
// inte med namn (ARKITEKTUR.md (KV23)), så att en ny modul omfattas utan att
// någon lägger till den här.
test('(KM19) i varje fil i src/core/ står ordet import bara i statiska importrader, och require, process, getBuiltinModule och node: står ingenstans', () => {
  const directory = new URL('../src/core/', import.meta.url);
  const files = readdirSync(directory).filter((file) => file.endsWith('.js'));
  assert.ok(files.includes('category.js'), 'category.js lästes inte');
  assert.ok(files.includes('names.js'), 'names.js lästes inte');
  for (const file of files) {
    const source = readFileSync(new URL(file, directory), 'utf8');
    const words = (source.match(IMPORT_WORD) ?? []).length;
    const lines = (source.match(STATIC_IMPORT_LINE) ?? []).length;
    assert.equal(words, lines, `${file} har ordet import ${words} gånger men ${lines} statiska importrader`);
    for (const pattern of FORBIDDEN) {
      assert.equal(pattern.test(source), false, `${file} matchar ${pattern}`);
    }
  }
});
