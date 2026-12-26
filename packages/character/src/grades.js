import { SHAPE_RANGES } from './shape/shape.js';

// Míra vlastnosti a tvary přídavných jmen, společné pro celou postavu. Všechna slova znamenají konkrétní hodnotu,
// nikdy změnu té současné. Stupně dělí rozsah rovnoměrně: od nuly k hodnotě slova po třetinách
// („nepatrně velký“ je třetina „velkého“, „trochu velký“ i „větší“ dvě třetiny) a od ní k dorazu
// zase po třetinách („dost“, „velmi“, „extrémně“ = doraz). „Velký“ tak nikdy není menší než „trochu velký“.
export const normalize = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export const LITTLE = 2 / 3;
export const QUITE = 4 / 3; // třetina cesty od hodnoty slova k dorazu
export const VERY = 5 / 3; // dvě třetiny
const GRADES = [
  [/^(nepatrne|lehce|lehounce)$/, 1 / 3],
  [/^(trochu|trosicku|trosku|trosinku|mirne|malinko|ponekud|drobet|spise?|vic|vice|snad|priblizne)$/, LITTLE],
  [/^(dost|dosti|celkem|docela|pomerne|relativne|vcelku|slusne|taky?ze)$/, QUITE],
  [/^(velmi|velice|hodne|moc|mnohem|opravdu|fakt|vazne|znacne|poradne|neobycejne|nezvykle|neuveritelne|priserne|pekelne|vyjimecne|mimoradne|zvlast|obzvlast|nadmiru|nadprumerne|prilis|notne|hrozne|tuze|prevelice|enormne|napadne|vyslovene|skutecne)$/, VERY],
  [/^(extremne|maximalne|uplne|strasne|naprosto|zcela|nesmirne|absolutne|obludne|totalne|krajne|brutalne|desne)$/, Infinity],
  [/^(mene|min|malo)$/, -LITTLE],
];
// „silně“ a „silné“ se liší jen háčkem, proto tahle slova znamenají míru jen s ním.
const MARKED = /^(silně|výrazně|mohutně|šíleně|krásně|jemně)$/i;
export const gradeOf = (word, raw = word) => (MARKED.test(raw) ? (/^jemně$/i.test(raw) ? LITTLE : VERY) : GRADES.find(([re]) => re.test(word))?.[1]);
export const wordGrade = (word, comparative, amount) => (word.startsWith('nej') ? Math.sign(amount) * Infinity : comparative && amount === 1 ? LITTLE : amount);

// Vynásobí hodnoty mírou tak, aby nejsilnější z nich nepřekročila doraz a poměr mezi nimi zůstal.
// Míra nad 1 posouvá nejsilnější hodnotu k dorazu: 1 + t je podíl t cesty od hodnoty slova k dorazu.
export function graded(values, amount) {
  const peak = Math.max(...Object.values(values).map(Math.abs));
  const size = Math.abs(amount), stretch = Number.isFinite(size) ? Math.min(size - 1, 1) : 1;
  const factor = peak ? Math.sign(amount) * (size <= 1 ? size : 1 + stretch * (Math.max(1 / peak, 1) - 1)) : 1;
  return Object.fromEntries(Object.entries(values).map(([k, v]) => {
    const { min, max } = SHAPE_RANGES.get(k) ?? { min: -1, max: 1 };
    return [k, Math.max(min, Math.min(max, Math.round(v * factor * 1e4) / 1e4))];
  }));
}

// Všechny pádové koncovky bez diakritiky, tvrdé i měkké.
const END = '(?:y|a|e|ej|i|o|u|ou|eho|iho|emu|imu|em|im|ym|ych|ich|ymi|imi|yma|ima|ama|mi)?';
const COMPARED = '(?:ejsi|eji|si)(?:ho|mu|m|ch|mi|ma)?';

// Tabulka řádků [kmeny, nepravidelné druhé stupně, význam, oblast?] → funkce slovo → { value, region, step } nebo null.
export function wordTable(rows) {
  const rules = rows.map(([stems, comparative, value, region]) => ({
    base: new RegExp(`^(?:${stems})${END}$`), value, region,
    step: new RegExp(`^(?:(?:${stems})${COMPARED}${comparative ? `|(?:${comparative})(?:ho|mu|m|ch|mi|ma)?` : ''})$`),
  }));
  const known = new Map();
  return (word) => {
    if (known.has(word)) return known.get(word);
    const bare = word.replace(/^nej/, '');
    let found = null;
    for (const { base, step, value, region } of rules) {
      if (base.test(word)) found = { value, region, step: false };
      else if (step.test(bare)) found = { value, region, step: true };
      if (found) break;
    }
    if (known.size < 5000) known.set(word, found);
    return found;
  };
}
