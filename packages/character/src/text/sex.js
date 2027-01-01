// Muž, nebo žena? Rozhodují slova, která to říkají přímo („stařenka“, „rytíř“), a slovesa v minulém čase („měla“).
// Text je tu bez diakritiky a malými písmeny. Rod přídavných jmen („vysoká“) a účes zváží až describe.js.
import { normalize } from '@chargen/common';

const words = (list) => new RegExp(`(?<![a-z])(?:${list.join('|')})(?![a-z])`, 'g');

const MALE = words([
  'muz(?:e|i|em|ovi|um|ich)?', 'muzik\\w*', 'muzn(?:y|eho|emu|ym)', 'muzsk(?:y|eho|emu|ym)', 'chlap(?:a|i|em|ovi|u|um)?', 'chlapik\\w*', 'chlapsk(?:y|eho|ym)',
  'chlap(?:ec|ce|cem|ci|cek|cik)\\w*', 'kluk\\w*', 'klucin\\w*', 'jinoch\\w*', 'mladik\\w*', 'mladen(?:ec|ce|cem|ci)', 'pan(?:a|em|ovi|ove)?', 'gentleman\\w*', 'fesak\\w*', 'samec\\w*',
  'ded(?:a|ou|ovi|ek|ka|kem|kovi|ecek|ula)', 'star(?:ec|ce|cem|ci|ik|ika|ikem|ousek|ouskem)', 'staric(?:ek|kem)', 'kmet\\w*', 'duchodc(?:e|i|em)|duchodce',
  'otec|otce|otcem|tat(?:a|ka|ou|inek|ink\\w*)', 'syn(?:a|em|ovi)?', 'bratr\\w*', 'stry(?:c|ce|cem|cek|ck\\w*)', 'manzel(?:a|em|ovi)?', 'vdovec\\w*',
  'kral(?:e|em|i|ovi)?', 'princ(?:e|em|i|ovi)?', 'rytir\\w*', 'mnich\\w*', 'knez(?:e|em|i)?', 'kaplan\\w*', 'opat(?:a|em)?', 'vevod(?:a|ou)', 'hrab(?:e|ete|etem)', 'baron(?:a|em)?', 'slechtic(?:e|em)?',
  'bojovnik\\w*', 'valecnik\\w*', 'kouzelnik\\w*', 'carodej(?:e|em|i)?', 'mag(?:a|em)?', 'druid(?:a|em)?', 'zoldak\\w*', 'zoldner\\w*', 'vojak\\w*', 'gladiator\\w*', 'drevorub(?:ec|ce|cem)',
  'kovar\\w*', 'mlynar\\w*', 'kuchar(?:e|em)?', 'hostinsk(?:y|eho|ym)', 'lekar(?:e|em)?', 'ucitel(?:e|em)?', 'lovec|lovce|lovcem', 'rybar(?:e|em)?', 'pirat(?:a|em)?', 'zebrak\\w*', 'tulak\\w*', 'poustevnik\\w*',
  'elf(?:a|em|ovi)?', 'trpaslik\\w*', 'skritek|skritk(?:a|em)', 'hobit(?:a|em)?', 'ork(?:a|em)?', 'skret(?:a|em)?', 'goblin(?:a|em)?', 'trol(?:a|em)?', 'obr(?:a|em)?', 'upir(?:a|em)?', 'vampyr(?:a|em)?',
  'cert(?:a|em)?', 'dabel|dabla|dablem', 'vlkodlak\\w*', 'barbar(?:a|em)?', 'viking(?:a|em)?',
  'blondak\\w*', 'blondyn(?:ec|ce|cem)', 'zrzek|zrzk(?:a|em)|zrzoun\\w*', 'cernovlas(?:y|ek)', 'vousac\\w*', 'fousac\\w*', 'vousat(?:y|eho|ym|ec)', 'holohlav(?:y|eho|ec)', 'plesat(?:y|eho|ec)',
  // minulý čas: „měl dlouhé vlasy“
  'mel', 'nosil', 'vypadal',
]);

const FEMALE = words([
  'zen(?:a|y|e|u|o|ou|am|ach|ami|sk(?:a|e|ou|y))?', 'zensk(?:a|e|ou)', 'zenstin\\w*', 'dam(?:a|y|e|u|ou)', 'pan(?:i|icka|icku|ny)', 'slecn\\w*', 'samic\\w*',
  'divk\\w*', 'divc(?:e|ina|inu|inou|ini)', 'divenk\\w*', 'hol(?:ka|ku|ky|kou|cick\\w*|cin\\w*)', 'devc(?:e|atk\\w*)', 'mladic(?:e|i)?|mladenk\\w*', 'panna|panny|pannou',
  'bab(?:a|y|u|ou|k\\w*|ick\\w*|izn\\w*)', 'star(?:en|enk|ous|ick)(?:a|y|u|ou)', 'duchodkyn\\w*', 'matk\\w*', 'mam(?:a|y|u|ou|ink\\w*)', 'dcer\\w*', 'sestr\\w*', 'tet(?:a|y|u|ou|ick\\w*)', 'manzelk\\w*', 'vdov(?:a|y|u|ou)',
  'kralovn\\w*', 'princezn\\w*', 'vevodkyn\\w*', 'hrabenk\\w*', 'baronk\\w*', 'slechticn\\w*', 'jeptis\\w*', 'knezk\\w*', 'abatyse\\w*',
  'bojovnic\\w*', 'valecnic\\w*', 'kouzelnic\\w*', 'carodejk\\w*', 'carodejnic\\w*', 'jezibab\\w*', 'bosork\\w*', 'vedm\\w*', 'druidk\\w*',
  'valkyr\\w*', 'amazonk\\w*', 'kuchark\\w*', 'hostinsk(?:a|e|ou)', 'lekark\\w*', 'ucitelk\\w*', 'lovkyn\\w*', 'rybark\\w*', 'piratk\\w*', 'zebrack\\w*', 'tanecnic\\w*', 'baletk\\w*', 'modelk\\w*', 'hereck(?:a|u|ou)',
  'elfk\\w*', 'trpaslic\\w*', 'hobitk\\w*', 'orkyn\\w*', 'skretk\\w*', 'goblink\\w*', 'trolk\\w*', 'obryn\\w*', 'upirk\\w*', 'vampyrk\\w*', 'certic\\w*', 'dablic\\w*', 'vil(?:a|y|u|ou|i)', 'rusalk\\w*', 'nymf\\w*', 'driad\\w*', 'siren(?:a|y|u|ou)',
  'blondyn(?:a|y|u|ou|k\\w*)', 'brunetk\\w*', 'zrzk(?:y|u|ou)|zrzka', 'cernovlask\\w*', 'hnedovlask\\w*', 'plavovlask\\w*', 'zlatovlask\\w*', 'ryzovlask\\w*', 'kraska|krasky|krasku|kraskou',
  'mela', 'nosila', 'vypadala',
]);

/**
 * Pohlaví, které text jmenuje. Platí slovo, které v něm stojí první: „žena, která vypadá jako muž“.
 * @param {string} text
 * @returns {?import('../types.js').Sex}
 */
export function sexIn(text) {
  const plain = normalize(text);
  const first = (re) => {
    re.lastIndex = 0;
    return re.exec(plain)?.index ?? Infinity;
  };
  const [male, female] = [first(MALE), first(FEMALE)];
  if (male === female) return null;
  return male < female ? 'male' : 'female';
}
