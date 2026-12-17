// Překlad českých slov na rysy obličeje. Čistá funkce bez závislosti na scéně.
// Podstatné jméno vybere část obličeje, přídavné jméno v její tabulce změnu.
// „velký“ nastaví hodnotu, „větší“ ji posune od současné, „největší“ jde na doraz. Nové slovo = nový řádek.
import { FACE, FACE_KEYS } from './face.js';
import { colorOf, shade } from '../color/colors.js';

const normalize = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const END = '(y|a|e|ej|i|ou|eho|iho|emu|imu|em|im|ym|ych|ich|ymi|imi|yma|ima|mi)?';
const STEP = 0.35;

// Část obličeje: [podstatné jméno, [[kmen, druhý stupeň, změna], …], skupiny parametrů pro „normální“]
const TOPICS = {
  head: ['hlav\\w*|lebk\\w*|oblicej\\w*|tvar(?:i|em|u)?|ksicht\\w*|vizaz\\w*', [
    ['kulat|okrouhl|mesickovit', 'kulatejsi', { headWidth: 0.6, faceLength: -0.6, cheeks: 0.6, chinWidth: 0.3, jawWidth: 0.2 }],
    ['protahl|podlouhl|dlouh|konsk', 'protahlejsi|podlouhlejsi|delsi', { faceLength: 0.9, headWidth: -0.35 }],
    ['kratk', 'kratsi', { faceLength: -0.8 }],
    ['sirok', 'sirsi', { headWidth: 0.8 }],
    ['uzk|uzouck', 'uzsi', { headWidth: -0.8 }],
    ['hranat', 'hranatejsi', { jawWidth: 0.9, chinWidth: 0.7, cheeks: -0.1 }],
    ['ovaln', 'ovalnejsi', { faceLength: 0.25, jawWidth: -0.3, chinWidth: -0.2 }],
    ['srdcit|srdcov|trojuhelnikov', 'srdcitejsi', { jawWidth: -0.8, chinWidth: -0.6, cheekbones: 0.5, headWidth: 0.2 }],
    ['huben|vyhubl|propadl|strhan|vpadl', 'hubenejsi|vyhublejsi', { cheeks: -0.9, cheekbones: 0.5, jawWidth: -0.2 }],
    ['baculat|boubelat|buclat|pln|tlust|opuchl', 'baculatejsi|boubelatejsi|buclatejsi|plnejsi|tlustsi', { cheeks: 0.9, jawWidth: 0.3, neckWidth: 0.2 }],
    ['ostr|vyrazn|ostre rezan', 'ostrejsi|vyraznejsi', { cheekbones: 0.8, cheeks: -0.5, jawWidth: 0.4, brow: 0.3 }],
    ['jemn|nezn', 'jemnejsi|neznejsi', { brow: -0.8, jawWidth: -0.5, cheekbones: -0.2, noseSize: -0.3, noseWidth: -0.4 }],
    ['detsk', 'detstejsi', { eyeSize: 0.8, faceLength: -0.5, cheeks: 0.6, noseSize: -0.6, noseLength: -0.5, foreheadHeight: 0.4, brow: -0.6, jawWidth: -0.5 }],
    ['drsn|hrub|tvrd', 'drsnejsi|hrubsi|tvrdsi', { brow: 0.9, jawWidth: 0.7, chinWidth: 0.5, noseWidth: 0.4, eyeDepth: -0.4 }],
    ['velk', 'vetsi', { head: 0.7 }],
    ['mal|drobn', 'mensi|drobnejsi', { head: -0.7 }],
  ]],
  forehead: ['cel(?:o|a|e|em|u)', [
    ['vysok|velk', 'vyssi|vetsi', { foreheadHeight: 0.8 }],
    ['nizk|mal', 'nizsi|mensi', { foreheadHeight: -0.8 }],
    ['vyklenut|klenut|vypoukl|vystoupl|kulat', 'vyklenutejsi|klenutejsi|vypouklejsi|vystouplejsi|kulatejsi', { foreheadSlope: 0.9 }],
    ['ustupujic|zkosen|sikm|ustoupl', 'sikmejsi|zkosenejsi', { foreheadSlope: -0.9 }],
    ['rovn|ploch', 'rovnejsi|plossi', { foreheadSlope: 0.25 }],
    ['sirok', 'sirsi', { headWidth: 0.4, foreheadHeight: 0.2 }],
    ['uzk', 'uzsi', { headWidth: -0.4, foreheadHeight: -0.2 }],
  ]],
  brow: ['nadocnicov\\w*(?: oblouk\\w*)?|oblouk\\w*', [
    ['vyrazn|vystoupl|mohutn|siln|velk|husty?', 'vyraznejsi|vystouplejsi|mohutnejsi|silnejsi|vetsi', { brow: 0.9 }],
    ['jemn|nevyrazn|mal|slab|ploch|tenk', 'jemnejsi|mensi|slabsi|plossi|tensi', { brow: -0.9 }],
  ]],
  eyes: ['oci|ocim|ocich|ocima|oko|oka|okem|ocka|ocka?ma|vick\\w*', [
    ['velk|obrovsk', 'vetsi', { eyeSize: 0.8, eyeOpen: 0.25 }],
    ['mal|drobn|prasec', 'mensi|drobnejsi', { eyeSize: -0.8 }],
    ['kulat', 'kulatejsi', { eyeOpen: 0.9, eyeSize: 0.2 }],
    ['vykulen|otevren|vytrestenen|vyvalen', 'vykulenejsi|otevrenejsi', { eyeOpen: 1, eyeDepth: 0.4 }],
    ['privren|prizmouren|prihmouren|uzk|ospal|unaven', 'privrenejsi|uzsi|ospalejsi|unavenejsi', { eyeOpen: -0.8 }],
    ['mandlov', 'mandlovejsi', { eyeTilt: 0.5, eyeOpen: -0.4, eyeSize: 0.2 }],
    ['sikm|zesikmen|kocic|lisc', 'sikmejsi|zesikmenejsi', { eyeTilt: 0.9, eyeOpen: -0.25 }],
    ['smutn|svesen|povisl|psi', 'smutnejsi|svesenejsi|povislejsi', { eyeTilt: -0.9 }],
    ['zapadl|hlubok|vpadl|hluboko posazen|hluboko', 'zapadlejsi|hlubsi', { eyeDepth: -0.9 }],
    ['vypoukl|vystoupl|vypoulen|zabi', 'vypouklejsi|vystouplejsi', { eyeDepth: 0.9, eyeOpen: 0.3 }],
    ['vzdalen|siroce posazen|sirok', 'vzdalenejsi|sirsi', { eyeSpacing: 0.9 }],
    ['blizk', 'blizsi', { eyeSpacing: -0.9 }],
  ]],
  nose: ['(?:spick\\w*|hrbet\\w*|hrbit\\w*|koren\\w*) nos\\w*|nos(?:u|em|e|y)?|nosik\\w*|nosan\\w*|fracek|frnak\\w*', [
    ['velk|obrovsk', 'vetsi', { noseSize: 0.8, noseLength: 0.6, noseWidth: 0.4 }],
    ['mal|drobn|malick', 'mensi|drobnejsi', { noseSize: -0.6, noseLength: -0.7, noseWidth: -0.4 }],
    ['dlouh', 'delsi', { noseLength: 0.9, noseSize: 0.4 }],
    ['kratk', 'kratsi', { noseLength: -0.9 }],
    ['sirok|tlust|masit|rozplacl', 'sirsi|tlustsi|masitejsi', { noseWidth: 0.9 }],
    ['uzk|tenk|stihl', 'uzsi|tensi|stihlejsi', { noseWidth: -0.9 }],
    ['orl|orlic|jestrab|hrbat|hrbolat|zahnut|skobovit|rimsk', 'zahnutejsi|hrbatejsi', { noseHump: 0.9, noseTip: -0.5, noseSize: 0.4 }],
    ['rovn|reck', 'rovnejsi', { noseHump: 0.15, noseTip: 0 }],
    ['prohnut|sedlovit', 'prohnutejsi', { noseHump: -0.9 }],
    ['zdvizen|zvednut|nahoru|ohrnut|prsat', 'zdvizenejsi|zvednutejsi|ohrnutejsi', { noseTip: 0.9, noseHump: -0.5, noseLength: -0.3 }],
    ['svesen|dolu|povisl', 'svesenejsi|povislejsi', { noseTip: -0.9 }],
    ['bambulat|bambulovit|cibulovit|kulat|bramborovit', 'bambulatejsi|kulatejsi', { noseBulb: 1, noseWidth: 0.4 }],
    ['spicat|ostr', 'spicatejsi|ostrejsi', { noseBulb: -1, noseWidth: -0.5, noseSize: 0.4 }],
    ['ploch|placat|boxersk', 'plossi|placatejsi', { noseSize: -0.9, noseWidth: 0.3 }],
    ['vyrazn|vystoupl', 'vyraznejsi|vystouplejsi', { noseSize: 0.9 }],
  ]],
  corners: ['koutk\\w*(?: ust| rtu)?', [
    ['nahoru|zdvizen|zvednut|usmevav|vesel', 'zvednutejsi|veselejsi|vys|vyse', { mouthCorners: 0.9 }],
    ['dolu|svesen|povisl|smutn|spusten', 'svesenejsi|povislejsi|smutnejsi|niz|nize', { mouthCorners: -0.9 }],
  ]],
  lips: ['rty|rtu|rtum|rtech|ret|rt\\w*', [
    ['pln|tlust|masit|siln|velk|smysln|naspulen|kypr', 'plnejsi|tlustsi|masitejsi|silnejsi|vetsi|smyslnejsi', { lips: 0.9 }],
    ['uzk|tenk|mal|uzouck', 'uzsi|tensi|mensi', { lips: -0.9 }],
    ['sirok', 'sirsi', { mouthWidth: 0.8 }],
  ]],
  mouth: ['usta|ustech|usty|ustum|pus(?:a|u|e|ou|y|inka|inku)|hub(?:a|u|e|ou|y)', [
    ['velk|sirok', 'vetsi|sirsi', { mouthWidth: 0.9 }],
    ['mal|uzk|drobn', 'mensi|uzsi|drobnejsi', { mouthWidth: -0.9 }],
    ['pln|smysln', 'plnejsi|smyslnejsi', { lips: 0.9 }],
    ['tenk', 'tensi', { lips: -0.9 }],
    ['usmevav|usmat|vesel', 'usmevavejsi|veselejsi', { mouthCorners: 0.9, mouthWidth: 0.2 }],
    ['smutn|svesen|mrzut|zamracen|prisn', 'smutnejsi|mrzutejsi|prisnejsi', { mouthCorners: -0.9 }],
  ]],
  cheekbones: ['(?:licn\\w*|jarmov\\w*) kost\\w*|lic(?:e|i|ich|emi|ni)|kosti', [
    ['vyrazn|vysok|vystoupl|ostr|siln|velk|sirok', 'vyraznejsi|vyssi|vystouplejsi|ostrejsi|silnejsi|vetsi|sirsi', { cheekbones: 0.9 }],
    ['nevyrazn|ploch|jemn|mal|nizk|uzk', 'plossi|jemnejsi|mensi|nizsi|uzsi', { cheekbones: -0.9 }],
    ['propadl|vpadl', 'propadlejsi', { cheeks: -0.9 }],
    ['pln|baculat', 'plnejsi|baculatejsi', { cheeks: 0.9 }],
  ]],
  cheeks: ['tvare|tvarich|tvaremi|tvaricky|tvarick\\w*', [
    ['pln|baculat|buclat|boubelat|kulat|velk|tlust', 'plnejsi|baculatejsi|buclatejsi|kulatejsi|vetsi|tlustsi', { cheeks: 0.9 }],
    ['propadl|vpadl|huben|mal|uzk|vyhubl', 'propadlejsi|hubenejsi|mensi|uzsi', { cheeks: -0.9 }],
  ]],
  jaw: ['celist\\w*|sanic\\w*', [
    ['sirok|siln|mohutn|hranat|vyrazn|velk|ostr', 'sirsi|silnejsi|mohutnejsi|hranatejsi|vyraznejsi|vetsi|ostrejsi', { jawWidth: 0.9 }],
    ['uzk|jemn|mal|slab', 'uzsi|jemnejsi|mensi|slabsi', { jawWidth: -0.9 }],
  ]],
  chin: ['brad(?:a|y|e|u|ou)', [
    ['velk|vyrazn|siln|mohutn', 'vetsi|vyraznejsi|silnejsi|mohutnejsi', { chinLength: 0.7, chinForward: 0.7, chinWidth: 0.4 }],
    ['mal|slab|drobn|nevyrazn', 'mensi|slabsi|drobnejsi', { chinLength: -0.7, chinForward: -0.5, chinWidth: -0.2 }],
    ['dlouh', 'delsi', { chinLength: 0.9 }],
    ['kratk', 'kratsi', { chinLength: -0.9 }],
    ['spicat|uzk|ostr', 'spicatejsi|uzsi|ostrejsi', { chinWidth: -1, chinLength: 0.25 }],
    ['sirok|hranat', 'sirsi|hranatejsi', { chinWidth: 0.9 }],
    ['kulat|obl', 'kulatejsi', { chinWidth: 0.3, chinForward: -0.1 }],
    ['vystoupl|vystrcen|predsunut|vysunut', 'vystouplejsi|vystrcenejsi', { chinForward: 1 }],
    ['ustupujic|zapadl|ustoupl', 'zapadlejsi', { chinForward: -1 }],
  ]],
  ears: ['us(?:i|ima|im|ich)|uch(?:o|a|em|u)|boltc\\w*|usisk\\w*', [
    ['velk|obrovsk|sloni', 'vetsi', { earSize: 0.9 }],
    ['mal|drobn', 'mensi|drobnejsi', { earSize: -0.9 }],
    ['odstavajic|odstal|plachtovit|netopyr', 'odstavajicnejsi|odstalejsi', { earOut: 0.9 }],
    ['prilehl|pritiskl|pritisknut', 'prilehlejsi', { earOut: -0.9 }],
    ['spicat|elf|elfsk|elfi', 'spicatejsi', { earPoint: 1 }],
    ['kulat', 'kulatejsi', { earPoint: -1 }],
  ]],
  neck: ['krk(?:u|em|y)?|sij\\w*|hrdl\\w*', [
    ['dlouh', 'delsi', { neckLength: 0.9 }],
    ['labut', '', { neckLength: 0.9, neckWidth: -0.5 }],
    ['kratk', 'kratsi', { neckLength: -0.9 }],
    ['siln|tlust|sirok|mohutn|velk', 'silnejsi|tlustsi|sirsi|mohutnejsi|vetsi', { neckWidth: 0.9 }],
    ['byc', '', { neckWidth: 1, neckLength: -0.5 }],
    ['tenk|uzk|huben|stihl|slab|mal', 'tensi|uzsi|hubenejsi|stihlejsi|slabsi|mensi', { neckWidth: -0.9 }],
  ]],
};
const RULES = Object.fromEntries(Object.entries(TOPICS).map(([name, [nouns, rows]]) => [name, {
  noun: new RegExp(`(?<![a-z])(?:${nouns})(?![a-z])`),
  rows: rows.map(([stem, comparative, change]) => ({
    base: new RegExp(`^(?:${stem})${END}$`), comparative: comparative && new RegExp(`^(?:${comparative})(ho|mu|m|ch|mi|ma)?$`), change,
  })),
  // „normální nos“ vrátí všechny parametry, o kterých tabulka mluví.
  keys: [...new Set(rows.flatMap((r) => Object.keys(r[2])))],
}]));
RULES.head.keys = [...FACE[0].params.map(([key]) => key), 'head'];

// Ustálená spojení a slova, která skrývají i podstatné jméno.
const PHRASES = [
  [/(?:hodne |moc )?daleko od sebe|siroko od sebe/g, 'vzdalene'], [/dal(?:e)? od sebe/g, 'vzdalenejsi'],
  [/bliz(?:e|s)?(?: k| u)? sebe/g, 'blizsi'], [/(?:blizko |tesne )?(?:u|k) sebe|blizko sebe/g, 'blizke'],
  [/hluboko posazen\w*|hluboko/g, 'zapadle'], [/siroce posazen\w*/g, 'vzdalene'], [/ostre rezan\w*/g, 'ostre'],
  [/\bprsa(?:k|cek)\w*/g, 'zdvizeny nos'], [/\bskob(?:a|u|ou|y)\b/g, 'orli nos'], [/\bnosat\w*/g, 'velky nos'], [/\busat\w*/g, 'velke usi'],
  [/\b(\w+)ook(?:y|a|e|ou|eho|em|ym)\b/g, '$1e oci'], [/\b(svetle|tmave) (?=modr|hned|zelen|sed|fialov|cerven|jantar|oris|tyrkys|zlat|ruzov|rud)/g, '$1'],
  [/\bokat\w*/g, 'velke oci'], [/\belf(?:sky|ska|ske)?$/g, 'spicate usi'], [/\b(?:usmevav|usmat)(\w*)$/g, 'usmevava usta'],
];
// Barva řečená spolu s tvarem: „velké zelené oči“, „plné červené rty“. Ostatní barvy má na starosti karta Barvy.
const COLORED = { eyes: 'eyes', lips: 'lips', mouth: 'lips' };
function colorChange(part, word) {
  const hex = part && colorOf(part, word);
  if (hex) return () => hex;
  if (part && /^svetl(y|e|ejsi\w*)$/.test(word)) return (old) => shade(old, 0.15);
  if (part && /^tmav(y|e|(ej)?si\w*)$/.test(word)) return (old) => shade(old, -0.22);
  return null;
}
const AMOUNTS = [[/^(trochu|mirne|lehce|trosku|malinko)$/, 0.5], [/^(dost|celkem|docela)$/, 1.1], [/^(velmi|velice|hodne|moc|mnohem)$/, 1.25], [/^(extremne|maximalne|uplne|strasne)$/, 3]];
const FILLER = /^(je|bude|byt|bud|at|ma|maji|mit|dej|udelej|s|se|z|na|do|v|k|jako|clovek|jeho|jeji|chci|aby|byl\w?|o|i|a|tvar\w*|rys\w*|posazen\w*|bych)$/;
const NEUTRAL = /^(normaln\w*|prumern\w*|puvodn\w*|obycejn\w*|reset|vychoz\w*)$/;
const PEOPLE = /^(muz|zen|oba$|obema$|vsichni)/;

// Vrátí [{ who, set: {parametr: hodnota}, add: {parametr: posun}, color?: { part, change } }] v pořadí, jak se mají použít, a neznámá slova.
export function parseFace(input) {
  const orders = [];
  const unknown = [];
  let who = null; // bez oslovení rozhodne panel
  let topic = null;
  let waiting = []; // „široký, dlouhý nos“: přídavná jména čekající na podstatné
  let last = []; // „velké oči a uši“: podstatné jméno převezme předchozí přídavná
  const use = (name, words) => {
    const { rows, keys } = RULES[name];
    for (const { raw, word, amount, sign, relative } of words) {
      if (NEUTRAL.test(word)) {
        orders.push({ who, set: Object.fromEntries(keys.map((k) => [k, 0])), add: {} });
        continue;
      }
      const bare = word.replace(/^nej/, '');
      const rule = rows.find((r) => r.base.test(bare) || r.comparative?.test?.(bare));
      const change = !rule && colorChange(COLORED[name], bare);
      if (change) { orders.push({ who, set: {}, add: {}, color: { part: COLORED[name], change } }); continue; }
      if (!rule) { unknown.push(raw); continue; }
      const order = { who, set: {}, add: {} };
      const peak = Math.max(...Object.values(rule.change).map(Math.abs));
      for (const [k, v] of Object.entries(rule.change)) {
        if (word !== bare) order.set[k] = v / peak;
        else if (relative || !rule.base.test(bare)) order.add[k] = (v / peak) * sign * STEP * amount;
        else order.set[k] = v * amount;
      }
      orders.push(order);
    }
  };

  const text = input.replace(/mu[žz]\S*\s+a\s+[žz]en\S*/gi, 'oba');
  for (const group of text.split(/[,;.:!?\n]+/)) {
    const clauses = group.trim().split(/\s(?:a|ale|pak|s|se)(?=\s)(?! sebe)/i).map((clause) => {
      let plain = normalize(clause).replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
      for (const [re, to] of PHRASES) plain = plain.replace(re, to);
      let noun = null;
      for (const [name, { noun: re }] of Object.entries(RULES)) {
        const m = re.exec(plain);
        // „tvar nosu“: obecné slovo ustoupí konkrétnímu.
        if (m && (!noun || noun === 'head')) noun = name;
      }
      if (noun) plain = plain.replace(new RegExp(RULES[noun].noun, 'g'), ' ');
      const original = new Map(clause.split(/\s+/).map((raw) => [normalize(raw).replace(/[^a-z]/g, ''), raw]));
      const words = [];
      let amount = 1;
      let sign = 1;
      let relative = false;
      let person = null;
      for (const word of plain.split(' ').filter(Boolean)) {
        const bare = word;
        if (PEOPLE.test(bare)) person = bare.startsWith('muz') ? 'male' : bare.startsWith('zen') ? 'female' : 'all';
        else if (word === 'mene' || word === 'min') { sign = -1; relative = true; }
        else if (word === 'vic' || word === 'vice') relative = true;
        else if (AMOUNTS.some(([re]) => re.test(word))) amount = AMOUNTS.find(([re]) => re.test(word))[1];
        else if (!FILLER.test(word)) words.push({ raw: original.get(word) ?? word, word });
      }
      return { noun, person, words: words.map((w) => ({ ...w, amount, sign, relative })) };
    });
    clauses.forEach(({ noun, person, words }, i) => {
      if (person) {
        // „velký nos má muž“: oslovení na konci platí i pro to, co zaznělo před ním.
        if (!who) for (const o of orders) o.who ??= person;
        who = person;
        topic = null;
      }
      if (noun) {
        const all = [...waiting, ...words];
        waiting = [];
        topic = noun;
        if (all.length) last = all;
        use(noun, all.length ? all : last);
        if (!all.length && !last.length) unknown.push(group.trim());
      } else if (words.length) {
        // „velký a široký nos“ patří k nosu, „nos velký a široký“ taky.
        const ahead = clauses.slice(i + 1).some((c) => c.noun);
        const started = clauses.slice(0, i).some((c) => c.noun);
        if ((ahead && !started) || !topic) waiting.push(...words);
        else { use(topic, words); last = words; }
      }
    });
  }
  // Bez podstatného jména je řeč o celém obličeji; samotné „normální“ vrátí všechno.
  for (const w of waiting) {
    if (NEUTRAL.test(w.word)) orders.push({ who, set: Object.fromEntries(FACE_KEYS.map((k) => [k, 0])), add: {} });
    else use('head', [w]);
  }
  return { orders, unknown };
}
