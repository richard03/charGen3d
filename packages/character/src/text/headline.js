// Úvodní věta popisu: stavba postavy, muž nebo žena a nejvýš dva nejnápadnější rysy.
// „Statný muž s holou hlavou a plnovousem.“ Ostatní rysy zůstanou v podrobnostech.
// Tady se jen skládají kandidáti; zda věta znamená totéž co podrobnosti, ověří describe.js.

// 7. pád podstatných jmen z popisu a jejich rod: m, f, n, pl (množné číslo), du (oči, uši, ruce, nohy).
const NOUNS = {
  hlava: ['hlavou', 'f'], vlasy: ['vlasy', 'pl'], vousy: ['vousy', 'pl'], krk: ['krkem', 'm'], nos: ['nosem', 'm'],
  oči: ['očima', 'du'], uši: ['ušima', 'du'], rty: ['rty', 'pl'], ústa: ['ústy', 'pl'], brada: ['bradou', 'f'],
  obličej: ['obličejem', 'm'], tváře: ['tvářemi', 'pl'], čelist: ['čelistí', 'f'], obočí: ['obočím', 'n'],
  břicho: ['břichem', 'n'], ramena: ['rameny', 'pl'], boky: ['boky', 'pl'], hrudník: ['hrudníkem', 'm'],
  nohy: ['nohama', 'du'], ruce: ['rukama', 'du'],
};
// Účesy a vousy, které jsou celým výrazem.
const WHOLE = {
  'holá hlava': 'holou hlavou', 'vyholená hlava': 'vyholenou hlavou', plnovous: 'plnovousem', knír: 'knírem', 'mroží knír': 'mrožím knírem',
  'řídítka': 'řídítky', 'kozí bradka': 'kozí bradkou', 'kruhová bradka': 'kruhovou bradkou', licousy: 'licousy', kotlety: 'kotletami',
  'vousy do copu': 'vousy do copu', 'krakonošovy vousy': 'krakonošovými vousy', ježek: 'ježkem', mikádo: 'mikádem', culík: 'culíkem',
  'dva culíky': 'dvěma culíky', cop: 'copem', 'dva copy': 'dvěma copy', drdol: 'drdolem', afro: 'afrem', dredy: 'dredy', 'číro': 'čírem',
  mulet: 'muletem', kouty: 'kouty', 'vlasy po pas': 'vlasy po pas',
};
// Jak moc rys bije do očí, když je vyslovený naplno. Do úvodní věty se dostane, co přesáhne MIN.
const STRIKING = {
  'holá hlava': 3, 'vyholená hlava': 2.5, plnovous: 2.5, 'krakonošovy vousy': 2.5, 'vousy do copu': 2, 'mroží knír': 2, 'řídítka': 2,
  knír: 1.6, 'kozí bradka': 1.6, licousy: 1.6, 'kruhová bradka': 1.4, kotlety: 1.4,
  'číro': 2.5, afro: 2, dredy: 2, mulet: 1.6, 'dva culíky': 1.6, 'dva copy': 1.6, 'vlasy po pas': 1.8, cop: 1.3, culík: 1.3, drdol: 1.3, mikádo: 1.3, ježek: 1.3,
};
const NOUN_WEIGHT = {
  krk: 1.3, nos: 1.3, břicho: 1.4, hlava: 1.2, uši: 1.1, ramena: 1.1, oči: 1, brada: 1, obličej: 1, hrudník: 1,
  čelist: 0.9, rty: 0.8, ústa: 0.8, tváře: 0.8, nohy: 0.8, ruce: 0.8, obočí: 0.6,
};
// U vlasů je nápadná jen délka nebo neobvyklý tvar; dlouhé vlasy u ženy jsou obyčejné.
const HAIR = { dlouhé: [1.6, 0.7], kudrnaté: [1.3, 1.3], rozcuchané: [1.2, 1.2] };
const MIN = 1.25;
// Co je menší nebo plošší než obvykle, tolik nebije do očí: „ploché břicho“ do úvodní věty nepatří, „velké“ ano.
const SMALL = /^(mal|ploch|úzk|krátk|tenk|jemn|propadl|ustupující)/;
const HEIGHT = /^(\S+ )?(mal|vysok|nízk|obrovsk|velk|drobn)/;
const DEGREE = /^(dost|velmi|výrazně|extrémně|hodně|docela) /;
const STRENGTH = (factor = 1) => (factor === Infinity ? 1.6 : factor);

// Přídavné jméno v 7. pádu: „holý“ → „holou“ (f), „holým“ (m, n), „holými“ (pl), „holýma“ (du). Příslovce zůstanou.
function instrumental(words, gender) {
  return words.split(' ').map((word) => {
    const hard = /[ýáé]$/.test(word);
    if (!hard && !/í$/.test(word)) return word;
    const stem = word.slice(0, -1);
    const ending = hard ? { m: 'ým', n: 'ým', f: 'ou', pl: 'ými', du: 'ýma' } : { m: 'ím', n: 'ím', f: 'í', pl: 'ími', du: 'íma' };
    return stem + ending[gender];
  }).join(' ');
}
// Přídavné jméno postavy („statná postava“) k muži: „statný“. Měkká („obézní“) zůstanou.
const masculine = (adjective) => adjective.split(' ').map((w) => w.replace(/á$/, 'ý')).join(' ');

// Kandidáti úvodní věty od nejbohatší po nejprostší: { text, used } (used = výrazy, které věta přebírá).
// lists = [postava, obličej, účes, barvy] jako v describe.js.
export function headlines(lists, sex) {
  const [body, face, groom, colors] = lists;
  const male = sex === 'male';
  const noun = male ? 'muž' : 'žena';
  // Výška před stavbou („vysoký hubený muž“). Stupeň jen u jediného přídavného jména („velmi vysoký muž“).
  const all = body.filter((p) => p.noun === 'postava' && p.adjective && (p.factor ?? 1) >= 1)
    .toSorted((a, b) => Number(HEIGHT.test(b.adjective)) - Number(HEIGHT.test(a.adjective)));
  const bare = all.filter((p) => !DEGREE.test(p.adjective));
  const builds = bare.length ? bare.slice(0, 2) : all.slice(0, 1);
  const features = [];
  for (const p of [...body, ...face, ...groom]) {
    if ((p.factor ?? 1) < 1 || p.noun === 'postava') continue;
    let score = STRIKING[p.text] ?? 0;
    let text = WHOLE[p.text];
    if (!text && p.adjective && !p.tail && NOUNS[p.noun]) {
      const plain = p.adjective.replace(DEGREE, '');
      score = p.noun === 'vlasy' ? (HAIR[plain]?.[male ? 0 : 1] ?? 0) : (NOUN_WEIGHT[p.noun] ?? 0) * (SMALL.test(plain) ? 0.7 : 1);
      score *= STRENGTH(p.factor) * (p.ops.some((op) => op.whole) ? 1.3 : 1);
      const [ins, gender] = NOUNS[p.noun];
      // Barva vlasů se přidá k délce: „s dlouhými rezavými vlasy“.
      const color = p.noun === 'vlasy' ? colors.find((c) => c.text?.endsWith(' vlasy')) : null;
      const adjective = color ? `${p.adjective} ${color.text.slice(0, -' vlasy'.length)}` : p.adjective;
      text = `${instrumental(adjective, gender)} ${ins}`;
      if (score >= MIN) features.push({ text, score, used: color ? [p, color] : [p] });
      continue;
    }
    if (text && score >= MIN) features.push({ text, score, used: [p] });
  }
  features.sort((a, b) => b.score - a.score);
  // Nanejvýš jeden rys z vlasů a jeden z vousů, ať věta neříká „s culíkem a dlouhými vlasy“.
  const picked = [];
  for (const f of features) {
    if (picked.length === 2) break;
    if (picked.some((g) => g.used[0].noun === f.used[0].noun && f.used[0].noun) || picked.some((g) => groom.includes(g.used[0]) && groom.includes(f.used[0])
      && GROUP(g.used[0]) === GROUP(f.used[0]))) continue;
    picked.push(f);
  }
  const out = [];
  const subject = (n) => {
    const adjectives = builds.slice(0, n).map((p) => (male ? masculine(p.adjective) : p.adjective));
    return [...adjectives, noun].join(' ');
  };
  for (let n = builds.length; n >= 0; n--) {
    for (let k = picked.length; k >= 0; k--) {
      if (!n && !k) continue;
      const withs = picked.slice(0, k);
      const list = withs.map((f) => f.text).join(' a ');
      const tail = withs.length ? ` ${/^[szšž]/i.test(list) ? 'se' : 's'} ${list}` : ''; // „se silným krkem“
      const text = subject(n) + tail;
      out.push({ text: `${text[0].toUpperCase()}${text.slice(1)}.`, used: new Set([...builds.slice(0, n), ...withs.flatMap((f) => f.used)]) });
    }
  }
  return out;
}
// Vousy, nebo účes: dva rysy z jedné skupiny by zněly jako výčet.
const BEARD = /vous|knír|bradk|licous|kotlet|řídítk|strniště/;
const GROUP = (p) => (BEARD.test(p.text) ? 'beard' : 'hair');
