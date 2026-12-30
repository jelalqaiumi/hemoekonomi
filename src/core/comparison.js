import { divideRoundHalfUp } from './money.js';

// Kontots utgifter bredvid Konsumentverkets beräkningar (ARKITEKTUR.md, "Etapp 6.5").

function row(key, label, categories, posts) {
  return Object.freeze({ key, label, categories: Object.freeze(categories), posts: Object.freeze(posts) });
}

// posts är nycklar i CONSUMER_COSTS, eller food: livsmedel enligt lunchregeln nedan.
export const COMPARISONS = Object.freeze([
  row('groceries', 'Mat & dagligvaror', ['groceries'], ['food', 'consumables']),
  row('clothing', 'Kläder', ['clothing'], ['clothing']),
  row('mobileInternet', 'Mobil och internet', ['mobile', 'internet'], ['internetMobile']),
  row('subscription', 'Streaming & prenumerationer', ['subscription'], ['otherMedia']),
  row('electricity', 'El', ['electricity'], ['electricity']),
  row('home', 'Hem', ['home'], ['homeEquipment'])
]);

// Källans eget exempel: vuxna äter alla mål hemma, barn äter lunch på annat håll på
// vardagar. De två posterna läggs aldrig ihop för samma person.
const FOOD_POSTS = Object.freeze({ child: 'foodWithoutWeekdayLunch', adult: 'foodAllMeals' });
const CHILDREN = Object.freeze(['age0', 'age1to3', 'age4to6', 'age7to10', 'age11to14', 'age15to17']);

// Källan räknar av för barn under 8 år, men det är oklart hur. Då visas ingen siffra.
const UNCLEAR_POST = 'internetMobile';
const UNCLEAR_AGES = Object.freeze(['age0', 'age1to3', 'age4to6', 'age7to10']);

export function householdSize(household) {
  return Object.values(household).reduce((sum, count) => sum + count, 0);
}

export function householdCosts(household, costs) {
  const groups = costs.people.map(({ key }) => key);
  for (const [key, count] of Object.entries(household)) {
    if (!groups.includes(key) || !Number.isInteger(count) || count < 0) {
      throw new RangeError(`householdCosts kräver ett antal från och med 0 i en känd åldersgrupp, fick "${key}".`);
    }
  }
  const size = householdSize(household);
  if (size < 1 || size > costs.maxHousehold) {
    throw new RangeError(`householdCosts kräver ett hushåll med 1 till ${costs.maxHousehold} personer, fick ${size}.`);
  }
  const forPeople = (post, ages) => ages.reduce((sum, age) => sum + (household[age] ?? 0) * post.perPerson[age], 0);
  const isFood = ({ key }) => Object.values(FOOD_POSTS).includes(key);
  const food = (key, ages) => forPeople(costs.posts.find((post) => post.key === key), ages);
  return {
    food: food(FOOD_POSTS.child, CHILDREN) + food(FOOD_POSTS.adult, groups.filter((age) => !CHILDREN.includes(age))),
    ...Object.fromEntries(costs.posts.filter((post) => !isFood(post)).map((post) => (
      [post.key, post.perPerson === undefined ? post.perHousehold[size - 1] : forPeople(post, groups)]
    )))
  };
}

// rows och months är de i GET /api/rapport. Snittet räknas över månaderna där kontot har
// någon utgift alls; finns ingen sådan månad blir svaret en tom lista.
export function compareCosts(rows, months, household, costs) {
  const expenses = rows.filter(({ kind }) => kind === 'expense');
  const monthTotal = (chosen, index) => chosen.reduce((sum, { perMonthOre }) => sum + perMonthOre[index], 0);
  const used = months.map((_, index) => index).filter((index) => monthTotal(expenses, index) > 0);
  if (used.length === 0) {
    return [];
  }
  const theirs = householdCosts(household, costs);
  const isUnclear = UNCLEAR_AGES.some((age) => (household[age] ?? 0) > 0);
  return COMPARISONS.map(({ key, label, categories, posts }) => {
    const chosen = expenses.filter(({ category }) => categories.includes(category));
    const yoursOre = divideRoundHalfUp(used.reduce((sum, index) => sum + monthTotal(chosen, index), 0), used.length);
    const theirsOre = isUnclear && posts.includes(UNCLEAR_POST) ? null : posts.reduce((sum, post) => sum + theirs[post], 0);
    return { key, label, yoursOre, theirsOre, differenceOre: theirsOre === null ? null : yoursOre - theirsOre };
  });
}
