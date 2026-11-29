import assert from 'node:assert/strict';

export function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

export function readDeclarations(block) {
  const tokens = new Map();
  for (const match of block.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    tokens.set(match[1], match[2].trim());
  }
  return tokens;
}

export function readThemes(css) {
  const text = stripComments(css);
  const light = /:root\s*\{([^}]*)\}/.exec(text);
  assert.ok(light, 'tema.css har inget :root { … }');
  const media = text.indexOf('@media (prefers-color-scheme: dark)');
  assert.notEqual(media, -1, 'tema.css har inget @media (prefers-color-scheme: dark)');
  const dark = /:root\s*\{([^}]*)\}/.exec(text.slice(media));
  assert.ok(dark, 'det mörka läget har inget :root { … }');
  const lightTokens = readDeclarations(light[1]);
  const darkOwn = readDeclarations(dark[1]);
  const darkTokens = new Map([...lightTokens, ...darkOwn]);
  return { lightTokens, darkTokens, darkOwn };
}

export function resolveToken(tokens, name, mode) {
  let value = tokens.get(name);
  const seen = new Set([name]);
  for (;;) {
    assert.notEqual(value, undefined, `${mode}: ${name} saknas i tema.css`);
    const reference = /^var\((--[a-z0-9-]+)\)$/.exec(value);
    if (reference === null) {
      return value;
    }
    assert.ok(!seen.has(reference[1]), `${mode}: ${name} refererar till sig själv`);
    seen.add(reference[1]);
    value = tokens.get(reference[1]);
  }
}

export function parseHex(value, label) {
  const match = /^#([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/.exec(value);
  assert.ok(match, `${label} är ${value}, inte en hexkod med 6 eller 8 siffror`);
  const digits = match[1];
  return {
    r: parseInt(digits.slice(0, 2), 16),
    g: parseInt(digits.slice(2, 4), 16),
    b: parseInt(digits.slice(4, 6), 16),
    a: match[2] === undefined ? 1 : parseInt(match[2], 16) / 255,
    hex: value.toLowerCase(),
    hasAlpha: match[2] !== undefined
  };
}

export function over(top, base) {
  const mix = (s, b) => top.a * s + (1 - top.a) * b;
  return { r: mix(top.r, base.r), g: mix(top.g, base.g), b: mix(top.b, base.b), a: 1 };
}

export function shift(color, delta) {
  const clamp = (v) => Math.min(255, Math.max(0, v + delta));
  return { r: clamp(color.r), g: clamp(color.g), b: clamp(color.b), a: 1 };
}

export function luminance(color) {
  const channel = (c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
}

export function contrast(light, dark) {
  return (luminance(light) + 0.05) / (luminance(dark) + 0.05);
}

export function stripCssComments(css) {
  return css.replace(/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|\/\*[\s\S]*?\*\//g, (m, s) => s ?? '');
}

// Delar upp kommentarfri CSS i regler och vet i vilket block varje regel står
// (ARKITEKTUR.md del 13, spec delsteg 1, "Kaskadspärren för kategorifärgen
// (KG4)(b)"). Hoppar över strängar ("…" och '…') när den räknar klamrar och
// semikolon. Kastar Error('style.css har obalanserade klamrar') om klamrarna inte
// går jämnt ut, och Error('style.css har en sträng som inte stängs före radslut')
// för en sträng som når ett radslut eller filens slut innan den stängs.
export function readCssRules(css) {
  const collapse = (text) => text.trim().replace(/\s+/g, ' ');
  const rules = [];
  const stack = [];
  let last = 0;
  for (let i = 0; i < css.length; i += 1) {
    const char = css[i];
    if (char === '"' || char === "'") {
      let j = i + 1;
      while (j < css.length && css[j] !== char) {
        if (css[j] === '\\') {
          j += 2;
          continue;
        }
        if (css[j] === '\n' || css[j] === '\r') {
          throw new Error('style.css har en sträng som inte stängs före radslut');
        }
        j += 1;
      }
      if (j >= css.length) {
        throw new Error('style.css har en sträng som inte stängs före radslut');
      }
      i = j;
    } else if (char === '{') {
      const prelude = collapse(css.slice(last, i));
      const top = stack[stack.length - 1];
      if (top !== undefined && !top.isAt) {
        top.nested = true;
      }
      stack.push({ prelude, isAt: prelude.startsWith('@'), bodyStart: i + 1, nested: false });
      last = i + 1;
    } else if (char === '}') {
      const block = stack.pop();
      if (block === undefined) {
        throw new Error('style.css har obalanserade klamrar');
      }
      if (!block.isAt) {
        rules.push({
          selector: block.prelude,
          body: collapse(css.slice(block.bodyStart, i)),
          context: stack.map((open) => open.prelude),
          nested: block.nested
        });
      }
      last = i + 1;
    } else if (char === ';') {
      last = i + 1;
    }
  }
  if (stack.length !== 0) {
    throw new Error('style.css har obalanserade klamrar');
  }
  return rules;
}

export function attributeMap(tag) {
  const attributes = new Map();
  for (const match of tag.matchAll(/([^\s=\/>"']+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+))/g)) {
    const name = match[1].toLowerCase();
    if (!attributes.has(name)) {
      attributes.set(name, match[2] ?? match[3] ?? match[4]);
    }
  }
  return attributes;
}
