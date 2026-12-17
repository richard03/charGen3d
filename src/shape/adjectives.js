// Překlad českých přídavných jmen na parametry postavy. Čistá funkce bez závislosti na scéně.
// „malý“ nastaví hodnotu, „menší“ ji posune od současné, „nejmenší“ jde na doraz.
// Nové slovo = nový řádek ve WORDS.
import { FACE_KEYS } from '../face/face.js';

const normalize = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const END = '(y|a|e|ej|i|ou|eho|emu|em|ym|ych|ymi|yma)?';
const STEP = 0.35; // o kolik posune druhý stupeň

// [kmen, druhý stupeň, parametry]
const WORDS = [
  ['mal', 'mensi', { height: -0.6 }],
  ['drobn', 'drobnejsi', { height: -0.6, fat: -0.3, shoulders: -0.3 }],
  ['nizk|kratk|prck', 'nizsi|kratsi', { height: -0.7 }],
  ['velk', 'vetsi', { height: 0.6 }],
  ['vysok', 'vyssi', { height: 0.7 }],
  ['obrovsk|obr', 'obrovitejsi', { height: 1, muscle: 0.4, shoulders: 0.4, chest: 0.3 }],
  ['tlust|tucn|vypasen', 'tlustsi|tucnejsi', { fat: 0.75, belly: 0.4 }],
  ['obezn', 'obeznejsi', { fat: 1, belly: 0.8 }],
  ['baculat|boubelat|oplacan|kulat|kypr', 'baculatejsi|boubelatejsi|oplacanejsi|kulatejsi|kyprejsi', { fat: 0.45, belly: 0.15, hips: 0.3 }],
  ['siln', 'silnejsi', { muscle: 0.6, shoulders: 0.2 }],
  ['tezk', 'tezsi', { fat: 0.5, muscle: 0.2 }],
  ['lehk', 'lehci', { fat: -0.5, muscle: -0.2 }],
  ['huben', 'hubenejsi', { fat: -0.7, muscle: -0.3, belly: -0.2 }],
  ['vychrtl|vyzabl|kostnat', 'vychrtlejsi|vyzablejsi|kostnatejsi', { fat: -1, muscle: -0.8, belly: -0.3 }],
  ['stihl|tenk|slank|utl', 'stihlejsi|tensi|slankejsi|utlejsi', { fat: -0.5, belly: -0.5, hips: -0.1 }],
  ['svalnat|namakan|vypracovan', 'svalnatejsi|namakanejsi|vypracovanejsi', { muscle: 0.8, shoulders: 0.35, chest: 0.3, belly: -0.2 }],
  ['atletick|sportovn', 'atletictejsi|sportovnejsi', { muscle: 0.4, fat: -0.2, shoulders: 0.2, belly: -0.4, legs: 0.15 }],
  ['slab|chabl', 'slabsi|chablejsi', { muscle: -0.7, shoulders: -0.2 }],
  ['zavalit', 'zavalitejsi', { height: -0.45, fat: 0.6, belly: 0.4, shoulders: 0.3, chest: 0.3, legs: -0.4 }],
  ['podsadit', 'podsaditejsi', { height: -0.4, muscle: 0.5, fat: 0.25, shoulders: 0.5, chest: 0.5, legs: -0.4 }],
  ['statn|robustn|mohutn|rozlozit', 'statnejsi|robustnejsi|mohutnejsi|rozlozitejsi', { height: 0.35, muscle: 0.5, fat: 0.25, shoulders: 0.5, chest: 0.5 }],
  ['urostl', 'urostlejsi', { height: 0.5, muscle: 0.4, shoulders: 0.4, legs: 0.2 }],
  ['vytahl|cahoun', 'vytahlejsi', { height: 0.8, fat: -0.6, legs: 0.4, arms: 0.2 }],
  ['ramenat|plecit', 'ramenatejsi|plecitejsi', { shoulders: 0.8 }],
  ['bricha?t', 'brichatejsi', { belly: 0.9 }],
  ['bokat', 'bokatejsi', { hips: 0.8 }],
  ['dlouhonoh', 'dlouhonohejsi', { legs: 0.8 }],
  ['kratkonoh', 'kratkonohejsi', { legs: -0.8 }],
  ['dlouhoruk', 'dlouhorukejsi', { arms: 0.8 }],
  ['hlavat', 'hlavatejsi', { head: 0.8 }],
  ['sirok', 'sirsi', { shoulders: 0.5, hips: 0.3, chest: 0.4 }],
  ['uzk', 'uzsi', { shoulders: -0.5, hips: -0.4, chest: -0.3 }],
  ['dlouh', 'delsi', { height: 0.5, legs: 0.4 }],
].map(([stem, comparative, change]) => ({
  base: new RegExp(`^(${stem})${END}$`), comparative: new RegExp(`^(${comparative})(ho|mu|m|ch|mi|ma|iho|imu)?$`), change,
}));

// „dlouhé nohy“, „velké břicho“: podstatné jméno určí parametr, přídavné jméno směr.
const PARTS = [
  [/^(noh|noz)/, 'legs'], [/^(ruk|ruc|paz)/, 'arms'], [/^(ramen|plec)/, 'shoulders'], [/^(brich|bris|pas(u|em)?$|pupek)/, 'belly'],
  [/^(bok|zadek|zadk|panev|panv)/, 'hips'], [/^hlav/, 'head'], [/^(hrud|prs)/, 'chest'], [/^sval/, 'muscle'],
];
const BIG = /^(velk|vetsi|sirok|sirsi|dlouh|delsi|mohutn|siln|tlust|objemn|obrovsk|vypracovan|kulat)/;
const SMALL = /^(mal|mensi|uzk|uzsi|kratk|kratsi|tenk|tensi|stihl|huben|ploch|plossi|slab|drobn)/;

const AMOUNTS = [[/^(trochu|mirne|lehce|trosku|malinko)$/, 0.5], [/^(dost|celkem|docela)$/, 1.15], [/^(velmi|velice|hodne|moc|mnohem)$/, 1.45], [/^(extremne|maximalne|uplne|strasne)$/, 3]];
const FILLER = /^(je|bude|byt|bud|at|ma|mit|udelej|postav\w*|tel\w*|s|se|z|na|jako|clovek|jeho|jeji|chci|aby|byl\w?|o|i)$/;
const NEUTRAL = /^(normaln\w*|prumern\w*|puvodn\w*|obycejn\w*|reset|vychoz\w*)$/;

const bareWord = (word) => word.replace(/^nej/, '');
const findWord = (word) => WORDS.find((w) => w.base.test(bareWord(word)) || w.comparative.test(bareWord(word)));

// Vrátí [{ who, reset, set: {param: hodnota}, add: {param: posun} }] v pořadí, jak se mají použít.
export function parseShape(input) {
  const clauses = input.replace(/mu[žz]\S*\s+a\s+[žz]en\S*/gi, 'oba').split(/[,;.!?\n]+|\s(?:a|ale|s|se|pak)(?=\s)/i).map((s) => s.trim().replace(/^(a|ale|s|se|pak)\s+/i, '')).filter(Boolean);
  const orders = [];
  const unknown = [];
  let who = null; // bez oslovení rozhodne panel
  let lastDirection = null; // „dlouhé nohy a ruce“
  for (const clause of clauses) {
    const words = clause.split(/\s+/).map((raw) => ({ raw, word: normalize(raw).replace(/[^a-z]/g, '') })).filter((w) => w.word);
    let amount = 1;
    let sign = 1;
    let relative = false;
    let part = null;
    const adjectives = [];
    let reset = false;
    for (const { raw, word } of words) {
      if (/^(muz|zen|oba$|obe$|obema$|vsichni)/.test(word)) {
        who = word.startsWith('muz') ? 'male' : word.startsWith('zen') ? 'female' : 'all';
        // „vysoká a hubená žena“: oslovení na konci platí i pro přídavná jména před ním.
        if (adjectives.length) for (const o of orders) o.who ??= who;
      }
      else if (NEUTRAL.test(word)) reset = true;
      else if (word === 'mene' || word === 'min') { sign = -1; relative = true; }
      else if (word === 'vic' || word === 'vice') relative = true;
      else if (AMOUNTS.some(([re]) => re.test(word))) amount = AMOUNTS.find(([re]) => re.test(word))[1];
      else if (!findWord(word) && PARTS.some(([re]) => re.test(word))) part = PARTS.find(([re]) => re.test(word))[1];
      else if (!FILLER.test(word)) adjectives.push({ raw, word });
    }

    const order = { who, reset, set: {}, add: {} };
    if (part) {
      const found = adjectives.filter(({ word }) => BIG.test(bareWord(word)) || SMALL.test(bareWord(word)));
      for (const a of adjectives) if (!found.includes(a)) unknown.push(a.raw);
      const word = found[0]?.word;
      // Jednotlivé končetiny mají jen délku, „silné paže“ proto znamenají víc svalů a „tenké nohy“ méně tuku.
      if ((part === 'legs' || part === 'arms') && word) {
        if (/^(siln|slab|vypracovan|mohutn)/.test(bareWord(word))) part = 'muscle';
        else if (/^(tlust|tenk|tensi|huben|stihl)/.test(bareWord(word))) part = 'fat';
      }
      const direction = word
        ? { value: BIG.test(bareWord(word)) ? 1 : -1, most: word.startsWith('nej'), comparative: /s[sc]?i(ho|mu|m|ch|mi|ma)?$/.test(word) }
        : lastDirection;
      if (reset) order.set[part] = 0;
      else if (direction) {
        lastDirection = direction;
        if (direction.most) order.set[part] = direction.value;
        else if (direction.comparative || relative) order.add[part] = direction.value * sign * STEP * amount;
        else order.set[part] = direction.value * 0.7 * amount;
      } else if (!adjectives.length) unknown.push(clause);
      order.reset = false;
    } else {
      for (const { raw, word } of adjectives) {
        const most = word.startsWith('nej');
        const bare = bareWord(word);
        const rule = findWord(word);
        if (!rule) { unknown.push(raw); continue; }
        const comparative = !rule.base.test(bare);
        const peak = Math.max(...Object.values(rule.change).map(Math.abs));
        for (const [k, v] of Object.entries(rule.change)) {
          if (most) order.set[k] = v / peak;
          else if (comparative || relative) order.add[k] = (order.add[k] ?? 0) + (v / peak) * sign * STEP * amount;
          else order.set[k] = v * amount;
        }
      }
    }
    if (order.reset || Object.keys(order.set).length || Object.keys(order.add).length) orders.push(order);
  }
  return { orders, unknown };
}

export const keepFace = (params) => Object.fromEntries(Object.entries(params).filter(([k]) => FACE_KEYS.includes(k)));

const limit = (v) => Math.min(1, Math.max(-1, v));
// reset vrátí tělo, rysy obličeje nechá být.
export function applyOrder(params, { reset, set, add }) {
  const out = reset ? keepFace(params) : { ...params };
  for (const [k, v] of Object.entries(set)) out[k] = limit(v);
  for (const [k, v] of Object.entries(add)) out[k] = limit((out[k] ?? 0) + v);
  return out;
}
