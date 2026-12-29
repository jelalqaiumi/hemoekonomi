import { todayIso } from '/core/dates.js';
import { yearlyValues } from '/core/yearly-values.js';
import {
  createCarCalculator,
  createCurrencyCalculator,
  createElectricityCalculator,
  createGrowthCalculator,
  createLoanCalculator
} from '/rakna.js';
import {
  MORTGAGE_KEYS,
  ROTRUT_KEYS,
  STUDENT_KEYS,
  WAGE_KEYS,
  createMortgageCalculator,
  createRotRutCalculator,
  createStudentLoanCalculator,
  createWageCalculator
} from '/rakneregler.js';

// Startar räknaren på en öppen sida (ARKITEKTUR.md, "Etapp 3"). Servern skickar rutan dold,
// och den visas först när lyssnarna finns. Servern väljer också året för värdena.
const BOX = document.querySelector('#rakna-ruta');

const withRules = (create, keys) => () => {
  const year = Number(BOX.getAttribute('data-ar'));
  return create(yearlyValues(keys, year), year);
};

const CREATORS = Object.freeze({
  growth: createGrowthCalculator,
  loan: createLoanCalculator,
  currency: () => createCurrencyCalculator({ today: todayIso }),
  electricity: createElectricityCalculator,
  car: createCarCalculator,
  wage: withRules(createWageCalculator, WAGE_KEYS),
  mortgage: withRules(createMortgageCalculator, MORTGAGE_KEYS),
  rotrut: withRules(createRotRutCalculator, ROTRUT_KEYS),
  student: withRules(createStudentLoanCalculator, STUDENT_KEYS)
});

const calculator = CREATORS[BOX.getAttribute('data-rakna')]();
BOX.hidden = false;
// Bara valutan har något att hämta: kurserna.
void calculator?.load?.();
