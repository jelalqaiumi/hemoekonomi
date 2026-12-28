import { todayIso } from '/core/dates.js';
import { RATE_OLD_TEXT, exampleTexts, isOldRate, rateText } from '/core/exchange.js';
import { createCurrencyCalculator, createGrowthCalculator } from '/rakna.js';

// Räknarna på en artikelsida (ARKITEKTUR.md del 16 B). Servern skickar dem dolda, och de
// visas först när lyssnarna finns: utan skript syns ingen räknare som inte fungerar.
const RATE_BOX = document.querySelector('#artikel-kurs');
const CURRENCY_BOX = document.querySelector('#artikel-valuta');
const GROWTH_BOX = document.querySelector('#artikel-ranta');

// Skriver dagens kurs i rutan som servern fyllde ur sin cache.
function showRate(rates) {
  const rate = rates.find(({ currency }) => currency === RATE_BOX?.getAttribute('data-currency'));
  if (rate === undefined) {
    return;
  }
  document.querySelector('#artikel-kurs-text').textContent = rateText(rate);
  document.querySelector('#artikel-kurs-lista').replaceChildren(...exampleTexts(rate).map((text) => {
    const item = document.createElement('li');
    item.textContent = text;
    return item;
  }));
  document.querySelector('#artikel-kurs-not').textContent = isOldRate(rate.date, todayIso()) ? RATE_OLD_TEXT : '';
}

if (GROWTH_BOX !== null) {
  createGrowthCalculator();
  GROWTH_BOX.hidden = false;
}

if (CURRENCY_BOX !== null) {
  const calculator = createCurrencyCalculator({ today: todayIso, onRates: showRate });
  CURRENCY_BOX.hidden = false;
  void calculator.load();
}
