import { AMOUNT_MAX_SEK, isPlainObject } from './entry.js';
import { assertValid, checkAmountOre, checkOptionalAmountOre, collect, isWholeWithin } from './fields.js';
import { ORE_PER_SEK, formatSek, sekToOre } from './money.js';

// Rotavdraget och rutavdraget (ARKITEKTUR.md, "Etapp 3: öppna räknare, omgång 2").
// Procenten och taken kommer som rules.

export const ROTRUT_KEYS = Object.freeze(['rot-rut', 'rot-rut-tak']);

const WHOLE = 10000;
const AMOUNT_MAX_ORE = sekToOre(AMOUNT_MAX_SEK);

export function validateRotRutDraft(draft, rules) {
  assertValid(isPlainObject(rules), 'validateRotRutDraft');
  const source = isPlainObject(draft) ? draft : {};
  const limits = rules['rot-rut-tak'];
  let usedRot = checkOptionalAmountOre(source.usedRotSek);
  let usedRut = checkOptionalAmountOre(source.usedRutSek);
  if (usedRot.value > limits.rot) {
    usedRot = { message: `Rotavdraget är högst ${formatSek(limits.rot)} per person och år.` };
  }
  if ((usedRot.value ?? 0) + usedRut.value > limits.tillsammans) {
    usedRut = { message: `Rot och rut är tillsammans högst ${formatSek(limits.tillsammans)} per person och år.` };
  }
  return collect([
    ['kind', 'kind', { value: source.kind === 'rut' ? 'rut' : 'rot' }],
    ['laborSek', 'laborOre', checkAmountOre(source.laborSek)],
    ['otherSek', 'otherOre', checkOptionalAmountOre(source.otherSek)],
    ['usedRotSek', 'usedRotOre', usedRot],
    ['usedRutSek', 'usedRutOre', usedRut]
  ]);
}

export function rotRutPlan(value, rules) {
  assertValid(
    isPlainObject(value) &&
      (value.kind === 'rot' || value.kind === 'rut') &&
      isWholeWithin(value.laborOre, 1, AMOUNT_MAX_ORE) &&
      isWholeWithin(value.otherOre, 0, AMOUNT_MAX_ORE) &&
      isWholeWithin(value.usedRotOre, 0, AMOUNT_MAX_ORE) &&
      isWholeWithin(value.usedRutOre, 0, AMOUNT_MAX_ORE) &&
      isPlainObject(rules),
    'rotRutPlan'
  );
  const { kind, laborOre, otherOre, usedRotOre, usedRutOre } = value;
  const limits = rules['rot-rut-tak'];
  // Avdraget är hela kronor, avrundat nedåt.
  const fullDeductionOre = Math.floor((laborOre * rules['rot-rut'][kind]) / (WHOLE * ORE_PER_SEK)) * ORE_PER_SEK;
  const sharedRoomOre = Math.max(0, limits.tillsammans - usedRotOre - usedRutOre);
  const roomOre = kind === 'rot' ? Math.min(sharedRoomOre, Math.max(0, limits.rot - usedRotOre)) : sharedRoomOre;
  const deductionOre = Math.min(fullDeductionOre, roomOre);
  return { deductionOre, fullDeductionOre, payOre: laborOre + otherOre - deductionOre, roomOre };
}
