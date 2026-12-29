import { todayIso } from '/core/dates.js';
import {
  createCarCalculator,
  createCurrencyCalculator,
  createElectricityCalculator,
  createGrowthCalculator,
  createLoanCalculator
} from '/rakna.js';

// Startar räknaren på en öppen sida (ARKITEKTUR.md, "Etapp 3"). Servern skickar rutan dold,
// och den visas först när lyssnarna finns.
const CREATORS = Object.freeze({
  growth: createGrowthCalculator,
  loan: createLoanCalculator,
  currency: () => createCurrencyCalculator({ today: todayIso }),
  electricity: createElectricityCalculator,
  car: createCarCalculator
});

const BOX = document.querySelector('#rakna-ruta');
const calculator = CREATORS[BOX.getAttribute('data-rakna')]();
BOX.hidden = false;
// Bara valutan har något att hämta: kurserna.
void calculator?.load?.();
