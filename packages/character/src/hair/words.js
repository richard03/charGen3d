// Česká slova pro účes, vousy a obočí. Podstatné jméno určuje tvar (cop, dredy, plnovous), přídavné jméno míru vlastnosti.
// Každé slovo znamená konkrétní hodnotu: „delší“ je půl cesty mezi obyčejnou délkou a „dlouhým“.
// Nové slovo = nový kmen v některé z tabulek. Pravidla se zkouší shora dolů, delší spojení proto patří výš.
import { wordTable } from '../text/grades.js';
import { BEARD, BROWS, HAIR, NO_BEARD, NO_HAIR, beardSizes, emptyGroom, hasBeard, hasHair, resizeBeard } from './styles.js';

export const GROOM_NOUNS = {
  eyebrow: 'oboc\\w*',
  beard: 'vous(?:y|u|um|ech|em|ama|isky|iska|iskama|ky|iky|ika)?|fous\\w*|porost\\w*|brad(?:iska|isko|iskem)',
  hair: 'vlas(?:y|u|um|ech|ama|ky|ku|kama|ata|isky)?|uces\\w*|strih\\w*|kstic\\w*|hriv\\w*|pramen\\w*|had(?:ra|er)|kadere|kader[ei]m\\w*|porost hlavy|spank\\w*|skran(?:e|i|ich)',
};

// Celá spojení a podstatná jména, která znamenají tvar. Zkouší se na celém textu ještě před přídavnými jmény.
const MADE = '(?:splet|zaplet|uplet|plet|sveza|svaza|stazen|stah|sepn|sepj|sepnut|vyces|uces|zces|sces|zatoc|smota|stoc|uprav)\\w*';
const INTO = `(?:${MADE} )?(?:(?:dozadu|nahoru|vzadu|pevne|volne) )?(?:do|v|ve) (?:(?:jednoho|dlouheho|silneho|tlusteho|tesneho|volneho|maleho|jednom|uhledneho) )?`;
const TWO = '(?:dva|dve|dvou|dvema|dvojit\\w*|par)';
const BEARDED = '(?:vous\\w*|fous\\w*|brad(?:a|y|e|u|ou)|plnovous\\w*)';
/** @type {any[]} */
const STYLES = [
  ['hair', '(?:strih )?pixie(?: cut)?', 'pixie'],
  ['hair', '(?:strih )?shag(?: cut)?', 'shag'],
  // vousy, které by jinak zachytil účes
  ['beard', `(?:${MADE}) ${BEARDED}|${BEARDED} (?:ma )?(?:${MADE})(?: (?:do|v) (?:${TWO} )?(?:cop\\w*|copank\\w*))?|${BEARDED} (?:do|v) (?:cop\\w*|copank\\w*)|vikinsk\\w* (?:vous\\w*|brad\\w*)`, 'braided'],
  ['beard', '(?:zakroucen\\w*|nakroucen\\w*|natocen\\w*|kroucen\\w*|stacen\\w*|stoceny\\w*|navoskovan\\w*|husarsk\\w*) (?:knir\\w*|vous\\w*|fous\\w*)|knir\\w* (?:do spicky|do spicek|nahoru)|riditk\\w*', 'handlebar'],
  ['beard', '(?:mroz\\w*|morzov\\w*|hust\\w* sedlack\\w*|husty\\w* visic\\w*|povisl\\w*|svesen\\w*|visic\\w*) (?:knir\\w*|vous\\w*|fous\\w*)|mrozi(?:ho|m)?', 'walrus'],
  ['beard', 'brad(?:ka|ku|kou) s knir\\w*|(?:kruhov\\w*|spanelsk\\w*|musketyrsk\\w*) (?:brad\\w*|plnovous\\w*|vous\\w*|fous\\w*)', 'circle'],
  ['beard', 'podkov\\w* (?:knir\\w*|vous\\w*)|knir\\w* (?:do podkovy|az na bradu)|motorkarsk\\w* knir\\w*', 'horseshoe'],
  ['beard', 'tenk\\w* knir\\w*|tenounk\\w* knir\\w*', 'thin'],
  ['beard', '(?:vous\\w*|fous\\w*) (?:po|podel|kolem) celist\\w*', 'strap'],
  ['beard', 'knir\\w*|(?:vous\\w*|fous\\w*|chmyri) pod nos\\w*', 'mustache'],
  ['beard', '(?:kozi(?:m|ho)? )?brad(?:ka|ku|kou|ky|ce|icka|icku|ickou)|kozi brad\\w*|kozich\\w*|kozl\\w* brad\\w*', 'goatee'],
  ['beard', 'licous\\w*|(?:vous\\w*|fous\\w*) na (?:tvar\\w*|lic\\w*)', 'chops'],
  ['beard', 'kotlet\\w*|pejz\\w*', 'burns'],
  ['beard', '(?:vous\\w*|fous\\w*|brad\\w*|chomacek) (?:pod|mezi) rt\\w*|flicek|pod rtem', 'soul'],
  ['beard', '(?:(?:ne)?kolika|troj|tri|dvou|par|ctyr|peti)?denni\\w* (?:strnist\\w*|vous\\w*|fous\\w*|porost\\w*)|strnist\\w*|neoholen\\w*|zarostl\\w*', 'stubble'],
  ['beard', '(?:krakonos\\w*|carodejnick\\w*|kouzelnick\\w*|mikulassk\\w*|stareck\\w*|trpaslic\\w*|patriarchalni\\w*) (?:vous\\w*|fous\\w*|brad(?:a|y|e|u|ou))', 'long'],
  ['beard', 'plnovous\\w*', 'full'],
  ['beard', '(?:hladce |ciste |cerstve )?(?:o|vy)holen\\w*(?: (?:tvar\\w*|brad\\w*|oblicej\\w*|vous\\w*))|(?:hladce|ciste|cerstve) (?:o|vy)holen\\w*|hladk\\w* (?:tvar(?:e|i|ich|emi)?|brad(?:a|y|u|ou)|oblicej\\w*)|holobrad\\w*|bezvous\\w*|holobradek', 'none'],
  // účesy
  ['hair', '(?:sestrih\\w* |strih\\w* )?do ztracena|fade(?: sestrih\\w*)?', 'fade'],
  ['hair', 'kratce dopredu|cesar\\w* (?:strih\\w*|sestrih\\w*|uces\\w*)|kratk\\w* strih\\w* dopredu', 'crop'],
  ['hair', '(?:vlas\\w* )?(?:scesan\\w*|ucesan\\w*) (?:na stranu|na bok|do strany)', 'sidepart'],
  ['hair', 'vikinsk\\w* (?:uces\\w*|vlas\\w*|strih\\w*)|vikingsk\\w* (?:uces\\w*|vlas\\w*|strih\\w*)', 'viking'],
  ['hair', '(?:cop\\w*|spleten\\w*) (?:kolem|okolo) hlavy|korunk\\w* z copu|venec z copu', 'crownbraid'],
  ['hair', '(?:zapleten\\w* )?copank\\w* (?:u|na|po) hlav\\w*|cornrows', 'cornrows'],
  ['hair', '(?:drd(?:ol|u)\\w*|uzel) (?:na temeni|navrchu|na vrchu hlavy)|(?:samurajsk\\w*|muzsk\\w*) (?:drd(?:ol|u)\\w*|uzel)', 'topknot'],
  ['hair', '(?:na ?pul|zpola|z poloviny|castecne) (?:stazen\\w*|sepnut\\w*|svazan\\w*)(?: vlas\\w*)?', 'half'],
  ['hair', 'zacinajic\\w* (?:ples\\w*|lysin\\w*)|zacin\\w* plesatet', 'receding'],
  ['hair', 'holohlav\\w*|lys(?:y|a|e|ou|eho|ym|ohlav\\w*)|(?:hol|lys|ples)\\w* (?:hlav\\w*|lebk\\w*|temen\\w*)|ples(?:i|e)?|skinhead\\w*|holo hlav\\w*|jako koleno', 'bald'],
  ['hair', '(?:mnissk\\w* )?tonzur\\w*', 'tonsure'],
  ['hair', 'kout(?:y|ama|u)|vysoke kouty|(?:ustupujic\\w*|ustoupl\\w*) (?:vlas\\w*|lini\\w* vlas\\w*)', 'receding'],
  ['hair', 'plesat\\w*|plesk\\w*|plesin\\w*|olysal\\w*|lysin\\w*|prolysin\\w*|venec(?:ek)?|venc\\w*|ridnouc\\w* vlas\\w*|lysiv\\w*|prorid\\w* vlas\\w*', 'balding'],
  ['hair', '(?:ostrihan\\w* )?na jez(?:ka|cka|ecka)|jez(?:ek|ka|kem|ecek)|vojensk\\w* (?:strih\\w*|sestrih\\w*|uces\\w*)|brancsk\\w* \\w+', 'buzz'],
  ['hair', '(?:vy|o)holen\\w* (?:hlav\\w*|vlas\\w*|lebk\\w*)|(?:ostrihan\\w* |vyholen\\w* )?(?<!stranach |bocich )dohola|(?:ostrihan\\w* )?(?:na strojek|strojkem)', 'shaved'],
  ['hair', 'afro(?: uces\\w*)?|afra|afrem', 'afro'],
  ['hair', 'dred\\w*|rasta\\w*', 'dreads'],
  ['hair', 'cop(?:em|u)? (?:pres|na) (?:(?:lev|prav)\\w* )?ramen\\w*', 'sidebraid'],
  ['hair', `(?:${MADE} )?(?:(?:do|v) )?${TWO} (?:\\w+ )?(?:cop\\w*|pletenc\\w*)|(?:${INTO})?copank\\w*|copy|copan\\w*`, 'braids'],
  ['hair', `(?:${INTO})cop\\w*|cop(?:em|u)?|spleten\\w* (?:vlas\\w*|cop\\w*)|pleten(?:ec|ce|cem)`, 'braid'],
  ['hair', `(?:${MADE} )?(?:(?:do|v) )?${TWO} (?:\\w+ )?(?:culi[kc]\\w*|ohon\\w*)|culiky|culicky|(?:${INTO})culiku po stranach`, 'twintails'],
  ['hair', `(?:(?:${INTO})?(?:nizk\\w*|volny?m?|volneho) (?:culi[kc]\\w*|ohon\\w*))`, 'lowtail'],
  ['hair', `(?:${INTO})(?:vysok\\w* |konsk\\w* )?(?:culi[kc]\\w*|ohon\\w*)|(?:vysok\\w* |konsk\\w* )?(?:culi[kc]\\w*|ohon\\w*)|(?:stazen\\w*|sepnut\\w*|svazan\\w*|sveza?n\\w*) (?:vlas\\w*|dozadu|vzadu)`, 'ponytail'],
  ['hair', `(?:${INTO})?(?:[a-z]+(?:eho|iho|ych|ich|em|im|ym) )?(?:drd(?:ol|u)\\w*|uzl(?:u|em|iku|icku)|uzel|bambul\\w* na hlav\\w*)|vycesan\\w*(?: uces\\w*| vlas\\w*| nahoru)?`, 'bun'],
  ['hair', 'mikad\\w*|bob(?:em|a|u)?|kare(?:m)?|(?:vlas\\w* )?po (?:bradu|celist)|na paze|pazeci strih\\w*', 'bob'],
  ['hair', 'cir(?:o|a|em|u)|irok(?:ez\\w*|y)|mohaw?k\\w*|pankac\\w*|punk\\w*|kohout(?:a|em)', 'mohawk'],
  ['hair', 'undercut\\w*|podhol(?:a|u|em|y)?|podholen\\w*(?: vlas\\w*)?|vyholen\\w* (?:stran\\w*|bok\\w*|spank\\w*|po stranach|na bocich|na stranach)', 'undercut'],
  ['hair', '(?:vlas\\w* )?(?:ulizan\\w*|uhlazen\\w*|nagelovan\\w*) dozadu|patk\\w* dozadu|(?:ulizan\\w*|uhlazen\\w*|nagelovan\\w*) dozadu|(?:vlas\\w*|uces\\w*) (?:ulizan\\w*|uhlazen\\w*|nagelovan\\w*) dozadu', 'slick'],
  ['hair', 'patk(?:a|u|ou|y)|elvis\\w*|quiff\\w*|lokn\\w* nad celem|kohoutk\\w*', 'quiff'],
  ['hair', 'mulet\\w*|mullet\\w*|na nemce|na ceko|deka', 'mullet'],
  ['hair', 'vlas\\w* s (?:(?:rovn|hust)\\w* )?ofin\\w*|ofinov\\w*(?: vlas\\w*| uces\\w*)?', 'fringe'],
  ['hair', '(?:vlas\\w* )?rozpusten\\w*(?: vlas\\w*| uces\\w*)?|splyvaj\\w*(?: vlas\\w*)?|volne (?:spust|splyv|vlaj)\\w*|vlajic\\w*(?: vlas\\w*)?', 'loose'],
  ['hair', 'sestrih\\w*|pansk\\w* strih\\w*', 'short'],
  // doplňky účesu, které se skládají se střihem
  ['detail', '(?:vlas\\w* )?(?:zastrcen\\w* |sces\\w* |ucesan\\w* )?za (?:usi|ucho|usima|uchem)', { behind: 1 }],
  ['detail', '(?:s |se )?(?:voln|uvolnen)\\w* pramin\\w*(?: (?:u|kolem|podel) (?:oblicej|tvar|spank)\\w*)?|(?:voln|uvolnen)\\w* pramen\\w*', { wisps: 0.7 }],
  ['detail', 'kudrlin(?:y|ami|ama|k\\w*)|kudr(?:y|ami|ama)|lokn(?:y|ami|ama)|prstynk(?:y|ama)', { curl: 0.75 }],
  ['detail', 'pesink\\w*(?: \\w+)? (?:uprostred|prostredkem|stred\\w*)|(?:rozdelen\\w*|rozcesan\\w*) (?:uprostred|prostredkem|stred\\w*|na pul\\w*)|na pul\\w*', { part: 'center', comb: 'side', fringe: 0 }],
  ['detail', '(?:pesink\\w*|rozcesan\\w*|uces\\w*)(?: na)? (?:vpravo|prav\\w*|doprava)(?: stran\\w*)?', { part: 'right', comb: 'side', fringe: 0 }],
  ['detail', 'pesink\\w*(?: na)?(?: (?:vlevo|lev\\w*|doleva|stran\\w*))?(?: stran\\w*)?|(?:rozcesan\\w*|uces\\w*)(?: na)? (?:vlevo|lev\\w*|doleva|stranu|bok)(?: stran\\w*)?', { part: 'left', comb: 'side', fringe: 0 }],
  ['detail', '(?:dlouh|hust|rovn)\\w* ofin\\w*', { fringe: 1, comb: 'forward' }],
  ['detail', 'kratk\\w* ofin\\w*', { fringe: 0.4, comb: 'forward' }],
  ['detail', '(?:(?:vlas|pada|spada|sces|uces)\\w* )?do (?:cela|oci|obliceje)|ofin\\w*', { fringe: 0.75, comb: 'forward' }],
  ['detail', '(?:kratsi|sestrihan\\w*) (?:po stranach|na (?:stranach|bocich)|boky|strany)', { sides: 0.5 }],
  ['detail', 'kratk\\w* (?:po stranach|na (?:stranach|bocich)|boky|strany)|(?:po stranach|na (?:stranach|bocich)) (?:na)?kratk\\w*', { sides: 0.3 }],
  ['detail', '(?:po stranach|na (?:stranach|bocich)) (?:dohola|vyholen\\w*)', { sides: 0 }],
].map(([kind, words, value]) => ({ re: new RegExp(`(?<![a-z])(?:${words})(?![a-z])`, 'g'), kind, value }));

// Kmeny s volným koncem, aby překlep nenašel smysl ve slově, které jen stejně začíná.
export const STYLE_WORDS = STYLES.map(({ re }) => re.source);
const isStyled = new RegExp(STYLES.map(({ re }) => re.source).join('|'));

// Knír, kotlety a bradka se sčítají: „knír a kozí bradka“. Celé tvary vousů nahradí, co bylo předtím.
const PARTIAL = new Set(['mustache', 'walrus', 'handlebar', 'horseshoe', 'thin', 'goatee', 'burns', 'soul']);
function combine(beard, name, together) {
  if (together && PARTIAL.has(name) && beard.jaw > 0 && beard.chin > 0) {
    // K plnovousu se přidá jen knír, zbytek už v něm je.
    return BEARD[name].mustache ? { ...beard, mustache: Math.max(beard.mustache, BEARD[name].mustache), tip: BEARD[name].tip ?? beard.tip } : beard;
  }
  if (!PARTIAL.has(name)) return { ...NO_BEARD, ...BEARD[name] };
  const alone = beard.jaw > 0 && beard.chin > 0 ? NO_BEARD : beard;
  // Knír přidaný ke kruhové bradce ji smí jen zesílit, stejně jako u plnovousu.
  const mustache = together && alone.join && BEARD[name].mustache ? { mustache: Math.max(alone.mustache, BEARD[name].mustache) } : {};
  return { ...alone, ...BEARD[name], ...mustache };
}
const grow = (hair) => (hasHair(hair) ? hair : { ...NO_HAIR, ...HAIR.short });
const growBeard = (beard) => (hasBeard(beard) ? beard : { ...NO_BEARD, ...BEARD.short });
const patchHair = (patch) => (g) => ({ ...g, hair: { ...grow(g.hair), ...patch } });

// Pořadí, ve kterém se slova použijí, ať stojí v textu kdekoli: tvar, doplněk, míra, barva.
// alone = co udělá kliknutí na značku: knír plnovous nahradí, v textu se k němu přidá.
const hairStyle = (name) => ({ rank: 1, groom: (g) => ({ ...g, hair: { ...NO_HAIR, ...HAIR[name] } }) });
const beardStyle = (name) => ({
  rank: PARTIAL.has(name) ? 1.2 : 1, groom: (g) => ({ ...g, beard: combine(g.beard, name, true) }), alone: (g) => ({ ...g, beard: combine(g.beard, name, false) }),
});
const browStyle = (name) => ({ rank: 1, groom: (g) => ({ ...g, brow: { ...BROWS[name] } }) });
const detail = (patch) => ({ rank: 1.5, groom: patchHair(patch) });

// Nahradí v textu spojení popisující tvar: put(téma, operace, operace při záporu).
export function takeStyles(text, put) {
  if (!isStyled.test(text)) return text;
  let out = text;
  for (const { re, kind, value } of STYLES) {
    out = out.replace(re, () => {
      if (kind === 'hair') return put('hair', [hairStyle(value)], []);
      if (kind === 'detail') return put('hair', [detail(value)], 'fringe' in value && value.fringe ? [detail({ fringe: 0, comb: 'side' })] : []);
      const without = { mustache: { mustache: 0, tip: 'none' }, goatee: { chin: 0, soul: 0 }, burns: { burns: 0 }, soul: { soul: 0 } }[{ walrus: 'mustache', handlebar: 'mustache', horseshoe: 'mustache', thin: 'mustache' }[value] ?? value];
      return put('beard', [beardStyle(value)], without ? [{ rank: 1.3, groom: (g) => ({ ...g, beard: { ...g.beard, ...without } }) }] : value === 'none' ? [] : [beardStyle('none')]);
    });
  }
  return out;
}

// Samotné podstatné jméno a jeho zápor: „s vousy“, „bez vousů“.
export const BARE_GROOM = {
  hair: [{ rank: 1.4, groom: patchHair({}) }], beard: [{ rank: 1.4, groom: (g) => ({ ...g, beard: growBeard(g.beard) }) }], eyebrow: [],
};
export const NO_GROOM = { hair: [hairStyle('bald')], beard: [beardStyle('none')], eyebrow: [browStyle('none')] };

// Přídavná jména, která sama znamenají tvar.
const SHAPED = {
  hair: wordTable([
    ['ulizan|uhlazen|nagelovan|mastn|umasten', '', [detail({ volume: 0.08, messy: 0 })]],
    ['dozadu', '', [detail({ comb: 'back', part: 'none', fringe: 0 })]],
    ['dopredu', '', [detail({ comb: 'forward', part: 'none' })]],
    ['nahoru|jezat|najezen|trcic|trci|zjezen|naspulen|natuzen|jezkovit', '', [detail({ comb: 'up', part: 'none', fringe: 0 })]],
    ['stazen|sepnut|svazan', '', [hairStyle('ponytail')]],
    ['zapleten|spleten|pleten', '', [hairStyle('braid')]],
    ['vojensk|klucick|pansk', '', [hairStyle('buzz')]],
    ['ustupujic|ustoupl', '', [hairStyle('receding')]],
    ['prirozen|normaln|obycejn|puvodn|bezn|prumern|vychoz', '', [{ rank: 1, groom: (g) => ({ ...g, hair: emptyGroom().hair }) }]],
  ]),
  beard: wordTable([['mal|prirozen|normaln|obycejn|bezn', '', [beardStyle('short')]], ['velk|poradn|plne|pln|majestatn|obrovsk|bujn', 'vetsi', [beardStyle('full')]]]),
  eyebrow: wordTable([
    ['srostl|spojen|sbihajic', '', [browStyle('joined')]], ['rovn|vodorovn|ploch', '', [browStyle('straight')]],
    ['zalomen|lomen|spicat|ostr|zlovestn|nastvan|prisn|sikm', '', [browStyle('angled')]], ['obloukov|obloucek|oblouckov|kulat|obl|polokruhov', '', [browStyle('arched')]],
    ['prirozen|normaln|obycejn|puvodn|bezn|prumern|vychoz', '', [browStyle('natural')]], ['vytrhan|oholen|vyholen|chybejic', '', [browStyle('none')]],
  ]),
};

// [kmeny, nepravidelný druhý stupeň, [vlastnost, hodnota, směr]]. Platí pro vlasy, vousy i obočí podle toho, o čem je řeč.
const MEASURES = wordTable([
  ['polodlouh|stredn', '', ['length', 0.7, 1]], // konečky na ramenou
  ['dlouh|dlouhansk|dlouhatansk|nekonecn', 'delsi', ['length', 0.8, 1]],
  ['kratk|kratouck|nakratk|zastrizen|zastrihnut|pristrizen|kratick', 'kratsi', ['length', 0.28, -1]],
  ['kudrnat|kucerav|kudrlinat|kudrnack|kudrliny|lokn|prstynk|kader|zkadere|krepat|krepovat|zkudrnacen|trvalen|natocen|beranc', '', ['curl', 0.75, 1]],
  ['vlnit|zvlnen|vln|vlnk', '', ['curl', 0.35, 1]],
  ['rovn|rovnouck|narovnan|vyzehlen', '', ['curl', 0, -1]],
  ['nadychan|objemn|bohat|hust|bujn|plnych|pln|velk|nacechran|natupirovan|neproniknuteln|hustouck|mohutn', 'bohatsi|hustsi|vetsi', ['volume', 0.85, 1]],
  ['splihl|zplihl|ridk|prilehl|ridnouc|prorid|prosvitajic|chab|nerostouc|ochmyren', 'ridsi', ['volume', 0.1, -1]],
  ['tlust|siln|sirok|vyrazn|masivn', 'tlustsi|sirsi', ['thick', 0.85, 1]],
  ['uzk|jemn|slab|tenk|tenouck|nitkov|vytrhavan|upraven|nevyrazn|mal', 'uzsi|tensi|tenci|mensi', ['thick', 0.15, -1]],
  ['klenut|zvednut|vyklenut|pozvednut|zdvizen', '', ['arch', 0.9, 1]],
  ['rozcuchan|neucesan|strapat|divok|rozevlat|neupraven|rozcepyren|nepoddajn|rozjezen|nedbal|neposlusn|zacuchan|spinav|neudrzovan', 'divocejsi', ['messy', 0.9, 1]],
  ['ucesan|upraven|pecliv|uhledn|usporadan|pestovan|udrzovan|pesten|zastrihovan|nacesan|sladen', '', ['messy', 0.05, -1]],
]);
const ORDINARY = { length: 0.5, curl: 0.3, volume: 0.4, thick: 0.4, arch: 0.45, messy: 0.3 }; // mezi „krátké“ a „dlouhé“
const clamp = (v) => Math.min(1, Math.max(0, v));

// Vrátí operace pro přídavné jméno, nebo null, když ho téma nezná.
export function groomWord(topic, word, grade) {
  const shaped = SHAPED[topic](word);
  if (shaped) return shaped.value;
  const found = MEASURES(word);
  if (!found) return null;
  const [measure, value, sign] = found.value;
  let key = measure;
  if (topic !== 'eyebrow' && key === 'arch') return null;
  if (topic === 'eyebrow' && (key === 'curl' || (key === 'messy' && sign > 0))) key = 'volume';
  // Krajní míra je doraz, „velmi“ kus za slovem, „trochu“ a druhý stupeň půl cesty od obyčejného.
  const target = word.startsWith('nej') || grade === Infinity ? (sign > 0 ? 1 : 0) : grade < 0 ? clamp((3 * ORDINARY[measure] - value) / 2)
    : grade > 1 ? clamp(sign > 0 ? value * 1.25 : value * 0.6) : found.step || grade < 1 ? (ORDINARY[measure] + value) / 2 : value;
  const change = {
    hair: (g) => {
      const hair = grow(g.hair);
      return { ...g, hair: key === 'length' ? resizeHair(hair, Math.max(0.04, target)) : { ...hair, [key === 'thick' ? 'volume' : key]: target } };
    },
    beard: (g) => ({ ...g, beard: adjustBeard(hasBeard(g.beard) ? g.beard : { ...NO_BEARD, ...BEARD.full }, key, target) }),
    eyebrow: (g) => ({ ...g, brow: adjustBrow(g.brow, key, target) }),
  }[topic];
  return [{ rank: 2, groom: change }];
}

// Barva je společná pro vlasy i vousy. Co je pojmenované a chybí, to naroste, aby barvu bylo na čem vidět.
// Kdyby text dal vlasům a vousům různou barvu, rozhodnou vlasy.
export const paintGroom = (topic, color) => [{
  rank: { eyebrow: 2.5, beard: 2.6, hair: 2.7 }[topic],
  groom: (g) => ({ ...g, color, ...(topic === 'hair' && { hair: grow(g.hair) }), ...(topic === 'beard' && { beard: growBeard(g.beard) }) }),
}];

// Střih s krátkými boky se při prodloužení na dlouhé vlasy srovná.
function resizeHair(hair, length) {
  const long = length >= 0.5 && hair.tie === 'none' && hair.crown === 'full' && hair.sides > 0.02;
  return { ...hair, length, sides: long ? 1 : hair.sides, part: long && hair.part === 'none' && hair.comb === 'side' ? 'center' : hair.part };
}

function adjustBrow(brow, key, value) {
  const on = brow.thick > 0.01 ? brow : { ...BROWS.natural };
  if (key === 'length') return { ...on, length: value };
  if (key === 'volume') return { ...on, density: value, thick: 0.25 + value * 0.35 };
  if (key === 'thick') return { ...on, thick: Math.max(0.06, value) };
  if (key === 'arch') return { ...on, arch: value };
  return on;
}

function adjustBeard(beard, key, value) {
  if (key === 'length') {
    const [short, long] = beardSizes(beard);
    return resizeBeard(beard, value === 0.28 ? short : value === 0.8 ? long : Math.max(0.04, value));
  }
  if (key === 'curl') return { ...beard, curl: value };
  if (key === 'messy') return { ...beard, curl: value * 0.5 };
  if (key === 'volume' || key === 'thick') return { ...beard, density: value };
  return beard;
}
