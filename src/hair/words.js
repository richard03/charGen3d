// Překlad českých slov a slovních spojení na účes, vousy a barvu. Čistá funkce bez závislosti na scéně.
// Podstatné jméno určuje tvar (cop, dredy, plnovous), přídavné jméno míru vlastnosti (dlouhý, hustší, vlnitý).
// Nové slovo = nový řádek v některé z tabulek. Pravidla se zkouší shora dolů, delší spojení proto patří výš.
import { BEARD, BROWS, HAIR, NO_BEARD, NO_HAIR, beardSize, emptyGroom, hasBeard, hasHair, resizeBeard } from './styles.js';

const normalize = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const w = (s) => new RegExp(`(?<![a-z])(?:${s})(?![a-z])`, 'g');
const HAIRS = 'vlas\\w*|uces\\w*|strih\\w*|sestrih\\w*|hlav\\w*|kstic\\w*|hriv\\w*';
const BEARDS = 'vous\\w*|fous\\w*|plnovous\\w*|brad\\w*|knir\\w*';
const EYEBROWS = 'oboc\\w*';

const HAIR_STYLES = [
  [`bez vlas\\w*|zadn\\w* vlas\\w*|ples|ples\\w+ hlav\\w*|holohlav\\w*|hol\\w* hlav\\w*|uplne ples\\w*`, 'bald'],
  [`(?:mnissk\\w* )?tonzur\\w*|jako mnich|mnissk\\w*`, 'tonsure'],
  [`ustupujic\\w*(?: vlas\\w*)?|kout(?:y|u|ama)|s kouty`, 'receding'],
  [`plesat\\w*|plesin\\w*|plesk\\w*|venec\\w*|vence\\w*|ridnouc\\w*`, 'balding'],
  [`na jezka|jezek|jezk\\w*|na jezecka|vojensk\\w*`, 'buzz'],
  [`vyholen\\w* (?:hlav\\w*|vlas\\w*)|oholen\\w* (?:hlav\\w*|vlas\\w*)|dohola|na strojek|strojkem`, 'shaved'],
  [`afro|afra`, 'afro'],
  [`afro uces\\w*`, 'afro'],
  [`dred\\w*|rasta\\w*`, 'dreads'],
  [`(?:dva|dve|dvema) (?:cop\\w*|pletenc\\w*)|copank\\w*|copy`, 'braids'],
  [`cop(?:em|u)?|spleten\\w* (?:vlas\\w*|cop\\w*)|pleten(?:ec|ce|cem)`, 'braid'],
  [`(?:dva|dve|dvema) (?:culik\\w*|ohon\\w*)|culiky|culicky`, 'twintails'],
  [`(?:nizk\\w*|volny?m?) (?:culik\\w*|ohon\\w*)`, 'lowtail'],
  [`(?:vysok\\w* )?(?:culi[kc]\\w*|ohon\\w*)|konsk\\w* ohon\\w*|culi[kc]\\w*|ohon\\w*|stazen\\w*(?: vlas\\w*)?|sepnut\\w*(?: vlas\\w*)?`, 'ponytail'],
  [`drd(?:ol|u)\\w*|vycesan\\w*`, 'bun'],
  [`mikad\\w*|bob(?:em|a|u)?|kare`, 'bob'],
  [`ciro|cira|cirem|irokez\\w*|mohawk\\w*|punk\\w*|kohout\\w*`, 'mohawk'],
  [`ofinov\\w*`, 'fringe'],
  [`undercut\\w*|podholen\\w*|vyholen\\w* (?:stran\\w*|bok\\w*|po stranach|na bocich)`, 'undercut'],
  [`patk\\w* dozadu`, 'slick'],
  [`patk(?:a|u|ou|y)|elvis\\w*|quiff\\w*|lokn\\w* nad celem|kohoutk\\w*`, 'quiff'],
  [`rozpusten\\w* (?:vlas\\w*|uces\\w*)|rozpusten\\w*`, 'loose'],
  [`sestrih\\w*|panskem? strih\\w*`, 'short'],
  [`mulet\\w*|mullet\\w*|na nemce|na ceko`, 'mullet'],
];

const BEARD_STYLES = [
  [`bez (?:vous\\w*|fous\\w*)|zadn\\w* (?:vous\\w*|fous\\w*)|hladce oholen\\w*|(?:o|vy)holen\\w*(?: tvar\\w*| brad\\w*| oblicej\\w*| vous\\w*)?|hladk\\w* (?:tvar\\w*|oblicej\\w*)`, 'none'],
  [`(?:tri|dvou|par)denni\\w* (?:strnist\\w*|vous\\w*)|tridenni\\w*|strnist\\w*|neoholen\\w*`, 'stubble'],
  [`(?:spleten\\w*|zapleten\\w*|pleten\\w*) (?:vous\\w*|fous\\w*|brad\\w*|plnovous\\w*)|vikin\\w*(?: vous\\w*)?|(?:vous\\w*|fous\\w*|brad\\w*) do copu`, 'braided'],
  [`(?:zakroucen\\w*|nakroucen\\w*|natocen\\w*|kroucen\\w*|stacen\\w*) (?:knir\\w*|vous\\w*)|riditk\\w*|jako dali|husarsk\\w*(?: knir\\w*)?|knir\\w* do spicky`, 'handlebar'],
  [`mroz\\w*(?: knir\\w*)?`, 'walrus'],
  [`knirek|knirk\\w*|knir\\w*`, 'mustache'],
  [`kruhov\\w*(?: brad\\w*| vous\\w*)?|(?:bradka|bradku|bradkou) s knir\\w*|spanelsk\\w*(?: brad\\w*)?`, 'circle'],
  [`(?:kozi )?brad(?:ka|ku|kou|ky|ce)|kozich\\w*|kozi brad\\w*`, 'goatee'],
  [`licous\\w*`, 'chops'],
  [`kotlet\\w*`, 'burns'],
  [`(?:pod|mezi) rt\\w*(?: brad\\w*)?|flicek`, 'soul'],
  [`jako (?:carodej\\w*|krakonos\\w*|mikulas\\w*)|krakonos\\w*`, 'long'],
  [`plnovous\\w*`, 'full'],
];

const BROW_STYLES = [
  [`bez oboc\\w*|(?:vytrhan\\w*|oholen\\w*) oboc\\w*`, 'none'],
  [`(?:srostl\\w*|spojen\\w*) oboc\\w*`, 'joined'],
  [`(?:rovn\\w*|vodorovn\\w*) oboc\\w*`, 'straight'],
  [`(?:zalomen\\w*|lomen\\w*|spicat\\w*|ostr\\w*) oboc\\w*`, 'angled'],
  [`(?:obloukov\\w*|oblouck\\w*|kulat\\w*) oboc\\w*`, 'arched'],
  [`(?:prirozen\\w*|normaln\\w*|obycejn\\w*) oboc\\w*`, 'natural'],
];
const TABLES = { hair: [HAIR_STYLES, HAIR], beard: [BEARD_STYLES, BEARD], brow: [BROW_STYLES, BROWS] };

// Doplňky účesu, které se skládají se střihem.
const HAIR_DETAILS = [
  [`(?:pesink\\w*|rozdelen\\w*)(?: \\w+)? (?:uprostred|prostredkem|stred\\w*)|na pul\\w*`, { part: 'center', comb: 'side', fringe: 0 }],
  [`(?:pesink\\w*)(?: na)? (?:vpravo|prav\\w*)(?: stran\\w*)?`, { part: 'right', comb: 'side', fringe: 0 }],
  [`(?:pesink\\w*)(?: na)?(?: (?:vlevo|lev\\w*))?(?: stran\\w*)?`, { part: 'left', comb: 'side', fringe: 0 }],
  [`ulizan\\w*|uhlazen\\w*|nagelovan\\w*`, { volume: 0.08, messy: 0 }],
  [`bez ofin\\w*`, { fringe: 0, comb: 'side' }],
  [`(?:dlouh\\w*|hust\\w*) ofin\\w*`, { fringe: 1, comb: 'forward' }],
  [`(?:kratk\\w*) ofin\\w*`, { fringe: 0.4, comb: 'forward' }],
  [`ofin\\w*|do cela`, { fringe: 0.75, comb: 'forward' }],
  [`dozadu|(?:s|z)cesan\\w* dozadu`, { comb: 'back', part: 'none', fringe: 0 }],
  [`dopredu`, { comb: 'forward', part: 'none' }],
  [`nahoru|jezat\\w*|najezen\\w*`, { comb: 'up', part: 'none', fringe: 0 }],
  [`rozpusten\\w*|volne`, { tie: 'none', comb: 'side' }],
  [`kratk\\w* (?:po stranach|na (?:stranach|bocich)|boky|strany)|(?:po stranach|na (?:stranach|bocich)) (?:na)?kratk\\w*`, { sides: 0.3 }],
  [`(?:kratsi|sestrihan\\w*) (?:po stranach|na (?:stranach|bocich)|boky|strany)`, { sides: 0.5 }],
  [`(?:po stranach|na (?:stranach|bocich)) (?:dohola|vyholen\\w*)`, { sides: 0 }],
];

// [základ, druhý stupeň, parametr, hodnota základu, směr změny]. Platí pro vlasy i vousy podle toho, o čem je řeč.
const ADJECTIVES = [
  ['polodlouh\\w*|stredne dlouh\\w*|po ramena|k ramenum|na ramena', '', 'length', 0.6, 1],
  ['po pas|do pasu|k pasu', '', 'length', 1, 1],
  ['dlouh\\w*|dlouze', 'delsi\\w*', 'length', 0.8, 1],
  ['kratk\\w*|kratce|nakratko', 'kratsi\\w*', 'length', 0.28, -1],
  ['kudrnat\\w*|kucerav\\w*|kudrlinat\\w*|kudrn\\w*|lokn\\w*', 'kudrnatejsi\\w*|kuceravejsi\\w*', 'curl', 0.75, 1],
  ['vlnit\\w*|zvlnen\\w*|vln\\w*', 'vlnitejsi\\w*', 'curl', 0.35, 1],
  ['rovn\\w*', 'rovnejsi\\w*', 'curl', 0, -1],
  ['nadychan\\w*|objemn\\w*|bohat\\w*|hust\\w*', 'nadychanejsi\\w*|objemnejsi\\w*|bohatsi\\w*|hustsi\\w*', 'volume', 0.85, 1],
  ['splihl\\w*|zplihl\\w*|ridk\\w*|tenk\\w*|prilehl\\w*', 'ridsi\\w*|tensi\\w*|splihlejsi\\w*', 'volume', 0.1, -1],
  ['tlust\\w*|siln\\w*|sirok\\w*|mohutn\\w*|vyrazn\\w*', 'tlustsi\\w*|silnejsi\\w*|sirsi\\w*|vyraznejsi\\w*', 'thick', 0.85, 1],
  ['uzk\\w*|jemn\\w*|slab\\w*|tenounk\\w*', 'uzsi\\w*|jemnejsi\\w*|tenci\\w*|slabsi\\w*', 'thick', 0.15, -1],
  ['klenut\\w*|zvednut\\w*', 'klenutejsi\\w*|zvednutejsi\\w*', 'arch', 0.9, 1],
  ['rozcuchan\\w*|neucesan\\w*|strapat\\w*|divok\\w*|rozevlat\\w*|neupraven\\w*', 'rozcuchanejsi\\w*|divocejsi\\w*|strapatejsi\\w*', 'messy', 0.9, 1],
  ['ucesan\\w*|upraven\\w*|pecliv\\w*', 'ucesanejsi\\w*|upravenejsi\\w*', 'messy', 0.05, -1],
].map(([base, more, key, value, sign]) => ({ base: w(base), more: more ? w(`(?:nej)?(?:${more})`) : null, key, value, sign }));

const COLORS = [
  ['(?:svetle|tmave) blond\\w*|blond\\w*|plav\\w*|zlat\\w*', '#bf9c68', { svetle: '#d9bd85', tmave: '#8c6b41' }],
  ['(?:svetle|tmave) hned\\w*|hned\\w*|brunet\\w*|bruneta', '#4a3020', { svetle: '#78543a', tmave: '#2c1c13' }],
  ['kastanov\\w*|kastan\\w*', '#5c2f1e'],
  ['(?:svetle|tmave) (?:zrzav\\w*|rezav\\w*)|zrzav\\w*|zrzk\\w*|rezav\\w*|rysav\\w*', '#87451f', { svetle: '#b56a38', tmave: '#5f2a15' }],
  ['uhlove cern\\w*|havran\\w*|cern\\w*|cernovlas\\w*', '#120f0e'],
  ['prosediv\\w*|melirovan\\w*', '#6d6761'],
  ['stribrn\\w*|platinov\\w*', '#c9c8c6'],
  ['(?:svetle|tmave) (?:sediv\\w*|sed\\w*)|sediv\\w*|sed(?:y|e|a|ou|ej|ym|ymi|ych)', '#8d8a86', { svetle: '#b3b1ad', tmave: '#5a5855' }],
  ['bil\\w*|snehobil\\w*', '#e9e6e0'],
  ['(?:svetle|tmave) modr\\w*|modr\\w*', '#2456a8', { svetle: '#5f9ed8', tmave: '#152f63' }],
  ['(?:svetle|tmave) zelen\\w*|zelen\\w*', '#2f7d3a', { svetle: '#74b95a', tmave: '#1b4a25' }],
  ['ruzov\\w*', '#d4608f'],
  ['fialov\\w*', '#6b3a94'],
  ['cerven\\w*', '#a01f22'],
  ['oranzov\\w*', '#cf6420'],
].map(([words, hex, shades]) => ({ re: w(words), hex, shades }));

const AMOUNTS = [[w('trochu|mirne|lehce|trosku|malinko'), 0.5], [w('velmi|velice|hodne|moc|mnohem|extremne|uplne|strasne'), 1.5]];
const PEOPLE = w('muz\\w*|zen\\w*|oba|obe|obema|vsichni');
const FILLER = w(`${HAIRS}|${BEARDS}|${EYEBROWS}|je|bude|at|ma|maji|mit|dej|udelej|uces|s|se|z|v|na|do|k|o|i|a|jeho|jeji|chci|aby|byl\\w?|barv\\w*|obarv\\w*|nahore|vepredu|vzadu|trochu|styl\\w*|typ\\w*`);
const STEP = 0.14;

// Vrátí [{ who, beard, change(groom) → groom }] v pořadí, jak se mají použít, a slova, kterým nerozumí.
// beard = příkaz mluví jen o vousech.
export function parseGroom(input) {
  // „vlasy s ofinou“ je jeden střih, ne dvě věci spojené předložkou.
  const text = input.replace(/mu[žz]\S*\s+a\s+[žz]en\S*/gi, 'oba').replace(/vlas(\S*)\s+s\s+ofin\S*/gi, 'ofinové vlas$1');
  const clauses = text.split(/[,;.!?\n]+|\s(?:a|ale|pak|s|se)(?=\s)/i).map((s) => s.trim().replace(/^(a|ale|pak|s|se)\s+/i, '')).filter(Boolean);
  const orders = [];
  const unknown = [];
  let who = null; // bez oslovení rozhodne panel
  let topic = null;
  let bearded = false;
  let waiting = []; // „vlasy a vousy černé“: podstatná jména čekající na přídavné jméno
  for (const clause of clauses) {
    let rest = normalize(clause).replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
    const take = (re) => {
      re.lastIndex = 0;
      const m = re.exec(rest);
      if (m) rest = `${rest.slice(0, m.index)} | ${rest.slice(m.index + m[0].length)}`;
      return m?.[0];
    };
    const person = take(PEOPLE);
    if (person) {
      who = person.startsWith('muz') ? 'male' : person.startsWith('zen') ? 'female' : 'all';
      bearded = false;
      for (const o of orders) if (o.open) o.who = who; // „zrzavé vlasy má žena“
      topic = null;
    }
    const full = rest;
    const mentioned = [w(HAIRS).test(full) && 'hair', w(BEARDS).test(full) && 'beard', w(EYEBROWS).test(full) && 'brow'].filter(Boolean);
    const edits = [];

    const reset = take(w('puvodni\\w*|reset|vychozi\\w*'));
    if (reset) edits.push(() => emptyGroom());

    // „dlouhý culík“, „krátká bradka“: střih najdeme první, přídavné jméno ho pak upraví.
    let style = null;
    const together = bearded; // „plnovous a řídítka“ v jedné větě se skládají
    let restyled = false;
    const order = mentioned[0] === 'brow' ? ['brow'] : mentioned[0] === 'beard' ? ['beard', 'hair'] : ['hair', 'beard'];
    for (const kind of order) {
      const [table, presets] = TABLES[kind];
      for (const [words, name] of table) {
        if (!take(w(words))) continue;
        style = kind;
        restyled ||= kind === 'hair';
        bearded ||= kind === 'beard';
        edits.push((g) => ({ ...g, [kind]: kind === 'hair' ? { ...NO_HAIR, ...presets[name] } : kind === 'beard' ? combine(g.beard, name, together) : { ...presets[name] } }));
        break;
      }
    }
    const topics = style ? [style] : mentioned.length ? [...new Set([...waiting, ...mentioned])] : waiting.length ? waiting : [topic ?? 'hair'];

    const details = HAIR_DETAILS.filter(([words]) => take(w(words)));
    for (const [, patch] of details) edits.push((g) => ({ ...g, hair: { ...grow(g.hair), ...patch } }));

    let amount = 1;
    for (const [re, value] of AMOUNTS) if (take(re)) amount = value;
    const less = take(w('mene|min'));
    const more = take(w('vic|vice'));

    for (const { re, hex, shades } of COLORS) {
      const found = take(re);
      if (!found) continue;
      const color = shades?.[found.split(' ')[0]] ?? hex;
      edits.push((g) => paint(g, topics, () => color, mentioned.includes('hair')));
      break;
    }
    const tone = take(w('svetlejsi\\w*')) ? 1 : take(w('tmavsi\\w*')) ? -1 : 0;
    if (tone) edits.push((g) => paint(g, topics, (c) => shade(c, tone * 0.22 * amount), mentioned.includes('hair')));

    for (const { base, more: comparative, key, value, sign } of ADJECTIVES) {
      const step = comparative && take(comparative);
      if (!step && !take(base)) continue;
      const relative = step || less || more;
      const direction = sign * (less ? -1 : 1);
      const most = step && step.startsWith('nej');
      const set = (old) => clamp(most ? (direction > 0 ? 1 : 0) : relative ? old + direction * STEP * amount
        : direction > 0 ? value * (amount > 1 ? 1.25 : 1) : value * (amount > 1 ? 0.6 : 1));
      for (const t of topics) {
        if (t === 'brow') edits.push((g) => ({ ...g, brow: adjustBrow(g.brow, key, set) }));
        else edits.push(t === 'hair' ? (g) => {
          const hair = grow(g.hair);
          return { ...g, hair: key === 'length' ? resizeHair(hair, Math.max(0.04, set(hair.length))) : { ...hair, [HAIR_KEY[key] ?? key]: set(hair[HAIR_KEY[key] ?? key]) } };
        } : (g) => ({ ...g, beard: adjustBeard(hasBeard(g.beard) ? g.beard : { ...NO_BEARD, ...BEARD.full }, key, set) }));
      }
    }

    const left = rest.replace(FILLER, ' ').split('|').map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
    if (left.length) unknown.push(...left.map((s) => original(clause, s)));
    if (!edits.length && !left.length && mentioned.length) {
      waiting = [...new Set([...waiting, ...mentioned])];
      topic = mentioned.at(-1);
      // Samotné „vousy“ nebo „vlasy“ je nechají narůst.
      const grown = [...mentioned];
      edits.push((g) => ({ ...g, hair: grown.includes('hair') ? grow(g.hair) : g.hair, beard: grown.includes('beard') && !hasBeard(g.beard) ? { ...NO_BEARD, ...BEARD.short } : g.beard }));
    } else if (edits.length) {
      topic = topics.at(-1);
      waiting = [];
    }
    const beard = !reset && !restyled && !details.length && topics.every((t) => t === 'beard');
    if (edits.length) orders.push({ who, beard, open: !who, change: (g) => edits.reduce((acc, f) => f(acc), g) });
  }
  return { orders: orders.map(({ who: target, beard, change }) => ({ who: target, beard, change })), unknown };
}

const clamp = (v) => Math.min(1, Math.max(0, v));
const grow = (hair) => (hasHair(hair) ? hair : { ...NO_HAIR, ...HAIR.short });

// Knír, kotlety a bradka se sčítají: „knír a kozí bradka“. Celé tvary vousů nahradí, co bylo předtím.
const PARTIAL = new Set(['mustache', 'walrus', 'handlebar', 'goatee', 'burns', 'soul']);
function combine(beard, name, together) {
  if (together && PARTIAL.has(name) && beard.jaw > 0 && beard.chin > 0) {
    // K plnovousu se přidá jen knír, zbytek už v něm je.
    return BEARD[name].mustache ? { ...beard, mustache: Math.max(beard.mustache, BEARD[name].mustache), tip: BEARD[name].tip ?? beard.tip } : beard;
  }
  if (!PARTIAL.has(name)) return { ...NO_BEARD, ...BEARD[name] };
  const alone = beard.jaw > 0 && beard.chin > 0 ? NO_BEARD : beard;
  return { ...alone, ...BEARD[name] };
}

// Střih s krátkými boky se při prodloužení na dlouhé vlasy srovná.
function resizeHair(hair, length) {
  const long = length >= 0.5 && hair.tie === 'none' && hair.crown === 'full' && hair.sides > 0.02;
  return { ...hair, length, sides: long ? 1 : hair.sides, part: long && hair.part === 'none' && hair.comb === 'side' ? 'center' : hair.part };
}

// U vlasů „silnější“ znamená objem; klenout se dá jen obočí.
const HAIR_KEY = { thick: 'volume', arch: 'volume' };

function adjustBrow(brow, key, set) {
  const on = brow.thick > 0.01 ? brow : { ...BROWS.natural };
  if (key === 'length') return { ...on, length: set(on.length) };
  if (key === 'volume') return { ...on, density: set(on.density), thick: (on.thick + set(on.thick)) / 2 };
  if (key === 'thick') return { ...on, thick: Math.max(0.06, set(on.thick)) };
  if (key === 'arch') return { ...on, arch: set(on.arch) };
  if (key === 'curl') return { ...on, arch: 0.05 }; // „rovnější“
  return on;
}

function adjustBeard(beard, key, set) {
  if (key === 'thick') key = 'volume';
  if (key === 'length') return resizeBeard(beard, Math.max(0.04, set(beardSize(beard))));
  if (key === 'curl') return { ...beard, curl: set(beard.curl) };
  if (key === 'messy') return { ...beard, curl: set(beard.curl) * 0.5 };
  if (key === 'volume') return { ...beard, density: set(beard.density) };
  return beard;
}

// Barva je společná pro vlasy i vousy. Co je pojmenované a chybí, to naroste, aby barvu bylo na čem vidět.
function paint(g, topics, change, named) {
  const beard = topics.includes('beard') && !hasBeard(g.beard) ? { ...NO_BEARD, ...BEARD.short } : g.beard;
  const hair = topics.includes('hair') && (named || !hasBeard(beard)) ? grow(g.hair) : g.hair;
  return { ...g, hair, beard, color: change(g.color) };
}

function shade(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const parts = [n >> 16, (n >> 8) & 255, n & 255].map((c) => Math.round(amount > 0 ? c + (255 - c) * amount : c * (1 + amount)));
  return `#${parts.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

// Najde v původním textu slova i s diakritikou.
function original(clause, plain) {
  const words = plain.split(' ');
  return clause.split(/\s+/).filter((s) => words.includes(normalize(s).replace(/[^a-z]/g, ''))).join(' ') || plain;
}
