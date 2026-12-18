// Míra vlastnosti a tvary přídavných jmen, společné pro celou postavu. Všechna slova znamenají konkrétní hodnotu,
// nikdy změnu té současné: „trochu velký“ i „větší“ je polovina „velkého“, „největší“ a „extrémně velký“ je doraz.
export const normalize = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const LITTLE = 0.5;
const GRADES = [
  [/^nepatrne$/, 0.25],
  [/^(trochu|trosicku|trosku|trosinku|mirne|lehce|lehounce|malinko|ponekud|drobet|spise?|vic|vice|snad|priblizne)$/, LITTLE],
  [/^(dost|dosti|celkem|docela|pomerne|relativne|vcelku|slusne|taky?ze)$/, 1.15],
  [/^(velmi|velice|hodne|moc|mnohem|opravdu|fakt|vazne|znacne|poradne|neobycejne|nezvykle|neuveritelne|priserne|pekelne|vyjimecne|mimoradne|zvlast|obzvlast|nadmiru|nadprumerne|prilis|notne|hrozne|tuze|prevelice|enormne|napadne|vyslovene|skutecne)$/, 1.35],
  [/^(extremne|maximalne|uplne|strasne|naprosto|zcela|nesmirne|absolutne|obludne|totalne|krajne|brutalne|desne)$/, Infinity],
  [/^(mene|min|malo)$/, -LITTLE],
];
// „silně“ a „silné“ se liší jen háčkem, proto tahle slova znamenají míru jen s ním.
const MARKED = /^(silně|výrazně|mohutně|šíleně|krásně|jemně)$/i;
export const gradeOf = (word, raw = word) => (MARKED.test(raw) ? (/^jemně$/i.test(raw) ? LITTLE : 1.35) : GRADES.find(([re]) => re.test(word))?.[1]);
export const wordGrade = (word, comparative, amount) => (word.startsWith('nej') ? Math.sign(amount) * Infinity : comparative && amount === 1 ? LITTLE : amount);

// Vynásobí hodnoty mírou tak, aby nejsilnější z nich nepřekročila doraz a poměr mezi nimi zůstal.
export function graded(values, amount) {
  const peak = Math.max(...Object.values(values).map(Math.abs));
  const factor = peak ? Math.sign(amount) * Math.min(Math.abs(amount), 1 / peak) : 1;
  return Object.fromEntries(Object.entries(values).map(([k, v]) => [k, Math.round(v * factor * 1e4) / 1e4]));
}

// Všechny pádové koncovky bez diakritiky, tvrdé i měkké.
const END = '(?:y|a|e|ej|i|o|u|ou|eho|iho|emu|imu|em|im|ym|ych|ich|ymi|imi|yma|ima|ama|mi)?';
const COMPARED = '(?:ejsi|eji|si)(?:ho|mu|m|ch|mi|ma)?';

// Tabulka řádků [kmeny, nepravidelné druhé stupně, význam] → funkce slovo → { value, step } nebo null.
export function wordTable(rows) {
  const rules = rows.map(([stems, comparative, value]) => ({
    base: new RegExp(`^(?:${stems})${END}$`), value,
    step: new RegExp(`^(?:(?:${stems})${COMPARED}${comparative ? `|(?:${comparative})(?:ho|mu|m|ch|mi|ma)?` : ''})$`),
  }));
  const known = new Map();
  return (word) => {
    if (known.has(word)) return known.get(word);
    const bare = word.replace(/^nej/, '');
    let found = null;
    for (const { base, step, value } of rules) {
      if (base.test(word)) found = { value, step: false };
      else if (step.test(bare)) found = { value, step: true };
      if (found) break;
    }
    if (known.size < 5000) known.set(word, found);
    return found;
  };
}
