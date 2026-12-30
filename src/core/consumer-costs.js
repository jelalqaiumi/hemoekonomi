// Konsumentverkets beräknade hushållskostnader, i öre per månad (ARKITEKTUR.md,
// "Etapp 6.5"). Talen är de i utkast/varden/konsumentverket.json. Ingen människa har
// jämfört dem med källans PDF än, och därför är jämförelsen avstängd.

// Ändras bara i ett eget paket, efter användarens skriftliga besked om att varje tal är
// jämfört. README räknar upp dem.
export const COMPARISON_VISIBLE = false;

const PEOPLE = [
  { key: 'age0', label: '0 år' },
  { key: 'age1to3', label: '1\u20133 år' },
  { key: 'age4to6', label: '4\u20136 år' },
  { key: 'age7to10', label: '7\u201310 år' },
  { key: 'age11to14', label: '11\u201314 år' },
  { key: 'age15to17', label: '15\u201317 år' },
  { key: 'age18to24', label: '18\u201324 år' },
  { key: 'age25to50', label: '25\u201350 år' },
  { key: 'age51to70', label: '51\u201370 år' },
  { key: 'age71plus', label: '71+ år' }
];

// Ett belopp per åldersgrupp, i samma ordning som PEOPLE. 0 betyder ingen kostnad i åldern.
function perPerson(...amounts) {
  return Object.fromEntries(PEOPLE.map(({ key }, index) => [key, amounts[index]]));
}

function deepFreeze(value) {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

export const CONSUMER_COSTS = deepFreeze({
  year: 2027,
  source: 'Konsumentverket',
  page: 'Hushållskostnader 2027',
  url: 'https://publikationer.konsumentverket.se/downloads/beraknade-hushallskostnader/2989/view',
  checked: '2026-12-29',
  people: PEOPLE,
  maxHousehold: 7,
  posts: [
    { key: 'foodAllMeals', label: 'Livsmedel, all mat lagas hemma', perPerson: perPerson(105000, 112000, 173000, 216000, 268000, 309000, 287000, 276000, 253000, 248000) },
    { key: 'foodWithoutWeekdayLunch', label: 'Livsmedel, utom lunch på vardagar', perPerson: perPerson(72000, 84000, 134000, 167000, 207000, 239000, 222000, 213000, 195000, 192000) },
    { key: 'clothing', label: 'Kläder och skor', perPerson: perPerson(109000, 107000, 117000, 115000, 102000, 97000, 88000, 84000, 80000, 73000) },
    { key: 'leisure', label: 'Fritid och lek', perPerson: perPerson(13000, 24000, 42000, 47000, 41000, 53000, 64000, 62000, 61000, 57000) },
    { key: 'mobilePhone', label: 'Mobiltelefon', perPerson: perPerson(0, 0, 0, 8000, 8000, 14000, 14000, 14000, 11000, 11000) },
    { key: 'hygiene', label: 'Personlig hygien', perPerson: perPerson(53000, 69000, 18000, 18000, 40000, 61000, 63000, 65000, 63000, 57000) },
    { key: 'childInsurance', label: 'Barn- och ungdomsförsäkring', perPerson: perPerson(24000, 24000, 24000, 24000, 24000, 24000, 0, 0, 0, 0) },
    { key: 'childEquipment', label: 'Övrig barnutrustning', perPerson: perPerson(104000, 58000, 2000, 2000, 0, 0, 0, 0, 0, 0) },
    { key: 'consumables', label: 'Förbrukningsvaror', perHousehold: [21000, 31000, 47000, 57000, 70000, 80000, 91000] },
    { key: 'homeEquipment', label: 'Hemutrustning', perHousehold: [93000, 104000, 132000, 158000, 180000, 197000, 207000] },
    { key: 'internetMobile', label: 'Internet- och mobilabonnemang', perHousehold: [101000, 124000, 147000, 171000, 194000, 217000, 241000] },
    { key: 'otherMedia', label: 'Övriga medietjänster', perHousehold: [73000, 78000, 83000, 83000, 83000, 83000, 98000] },
    { key: 'electricity', label: 'Hushållsel', perHousehold: [50000, 66000, 88000, 109000, 127000, 144000, 161000] },
    { key: 'water', label: 'Vatten och avlopp', perHousehold: [23000, 46000, 69000, 93000, 114000, 138000, 161000] },
    { key: 'homeInsurance', label: 'Hemförsäkring', perHousehold: [15000, 17000, 21000, 26000, 30000, 35000, 39000] }
  ]
});
