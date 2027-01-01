// Česká slova pro tvar postavy. Každé znamená konkrétní hodnotu (viz grades.js), text čte text/read.js.
// Téma: [podstatná jména, [[kmeny přídavných jmen, nepravidelný druhý stupeň, parametry, { whole }?], …]]. Nové slovo = kmen do správného řádku.
import { PARAMS } from './shape.js';

const V = 0.7;
const limb = (key) => [
  ['dlouh|velk|nekonecn|obrovsk|lopat', 'delsi|vetsi', { [key]: V }], ['kratk|kratick|mal|kratouck', 'kratsi|mensi', { [key]: -V }],
  ['siln|mohutn|vypracovan|svalnat|pevn|osvalen|slachovit|vyrysovan|namakan', '', { muscle: V }], ['slab|ochabl|chab', '', { muscle: -V }],
  ['tlust|baculat|kypr|buclat|spekat|sirok|oplacan|pln', 'tlustsi|sirsi', { fat: V }], ['tenk|huben|stihl|utl|uzk|kostnat|vychrtl', 'tensi|tenci|uzsi', { fat: -V }],
  // Přirovnání platí vždy celá (whole): „trochu sloní nohy“ se neříká.
  ['sloni', '', { fat: V }, { whole: true }], ['parat|hulkov', '', { fat: -V }, { whole: true }],
];

export const SHAPE_TOPICS = {
  // Postava jako celek. Sem patří i člověk sám: „vysoký muž“, „je štíhlá“.
  body: ['postav(?:a|y|u|ou|e|ami)?|postavick\\w*|tel(?:o|a|e|em|u)|telesn\\w*|teles\\w*|figur\\w*|vzrust\\w*|vzhled\\w*|zjev\\w*|konstituc\\w*|stavb\\w*|muz(?:e|i|em|ovi|u|u?m)?|zen(?:a|y|u|ou|e|o|am|ach|ami|stin\\w*)|chlap(?:a|i|em|ovi|ik\\w*)?|clovek\\w*|clovic\\w*|osob\\w*|tvor\\w*|hrdin\\w*|dam(?:a|y|u|ou|e)|pan(?:a|i|em|ovi)?|tip(?:ek|ka)|chlapik\\w*|bytost\\w*|jedin(?:ec|ce|cem|ci)|samec|samice|fesak\\w*', [
    ['mal|malick|malink|malilink|mrnav|titern|miniaturn|mensin', 'mensi', { height: -0.6 }],
    ['drobn|drobounk|drobouck|subtiln|krehk|gracil|gracilni|utlouck', '', { height: -0.6, fat: -0.3, shoulders: -0.3 }],
    ['nizk|nizouck|kratk|prck|zakrsl|prtav', 'nizsi|kratsi', { height: -0.7 }],
    ['velk|velik', 'vetsi', { height: 0.6 }],
    ['vysok|vysokansk|vzrostl', 'vyssi', { height: 0.7 }],
    ['obrovsk|obrovit|gigantick|kolosaln|obrisk|monstrozn|ohromn|obri', '', { height: 1, muscle: 0.7, shoulders: 0.7, chest: 0.6 }],
    ['tlust|tucn|telnat|vypasen|tlustouck|spekat|korpulentn|obtloustl|vykrmen|sadelnat|bachrat|objemn', 'tlustsi', { fat: 0.75, belly: 0.4 }],
    ['obezn|otyl|presobezn', '', { fat: 1, belly: 0.8 }],
    ['baculat|boubelat|oplacan|kulat|kypr|zaoblen|macat|buclat|prikulat|kulatouck', '', { fat: 0.45, belly: 0.15, hips: 0.3 }],
    ['plnostihl', '', { fat: 0.25, hips: 0.3, chest: 0.2 }],
    ['siln|silack|krepk|bytel|pevn|tuh', '', { muscle: 0.6, shoulders: 0.2 }],
    ['tezk|tezkopadn|hmotn', 'tezsi', { fat: 0.5, muscle: 0.2 }],
    ['lehk|lehouck|vzdusn', 'lehci', { fat: -0.5, muscle: -0.2 }],
    ['huben|asketick|hubenouck|pohubl|vyhubl|zhubl', '', { fat: -0.85, muscle: -0.45, belly: -0.3 }],
    ['vychrtl|vyzabl|kostnat|vychudl|podvyziven|anorektick|vyhladovel|zubozen|vycouhl|vysusen|seschl', '', { fat: -1, muscle: -1, belly: -0.6, shoulders: -0.2 }],
    ['stihl|stihlouck|tenk|slank|utl|elegantn|ladn|prout(?:en)?|stepil|soumern', 'tensi|tenci', { fat: -0.5, belly: -0.5, hips: -0.1 }],
    ['slachovit|slachat|vyzil|zilnat|houzevnat', '', { fat: -0.6, muscle: 0.3, belly: -0.4 }],
    ['svalnat|namakan|vypracovan|osvalen|muskulozn|nabusen|napumpovan|vyrysovan|nabouchan|nadupan|vymakan', '', { muscle: 0.8, shoulders: 0.35, chest: 0.3, belly: -0.2 }],
    ['kulturistick', '', { muscle: 0.8, shoulders: 0.35, chest: 0.3, belly: -0.2 }, { whole: true }],
    ['atletick|sportovn|vysportovan|trenovan|mrstn|zdatn|gymnastick|pruzn|hbit|cil', '', { muscle: 0.4, fat: -0.2, shoulders: 0.2, belly: -0.4, legs: 0.15 }],
    ['slab|chabl|slabouck|ochabl|netrenovan|neduziv|slabosk', '', { muscle: -0.7, shoulders: -0.2 }],
    ['zavalit', '', { height: -0.45, fat: 0.6, belly: 0.4, shoulders: 0.3, chest: 0.3, legs: -0.4 }],
    ['sudovit|soudkovit', '', { height: -0.45, fat: 0.6, belly: 0.4, shoulders: 0.3, chest: 0.3, legs: -0.4 }, { whole: true }],
    ['podsadit|rozpleskl|hranat|ctverhrann|skrcen|pokrcen', '', { height: -0.4, muscle: 0.5, fat: 0.25, shoulders: 0.5, chest: 0.5, legs: -0.4 }],
    ['mohutn|masivn|mocn|hrmotn', '', { height: 0.8, muscle: 0.95, fat: 0.35, shoulders: 0.9, chest: 0.9 }],
    ['hromotluck|medvedi', '', { height: 0.8, muscle: 0.95, fat: 0.35, shoulders: 0.9, chest: 0.9 }, { whole: true }],
    ['statn|robustn|rozlozit|impozantn', '', { height: 0.35, muscle: 0.5, fat: 0.25, shoulders: 0.5, chest: 0.5 }],
    ['urostl', '', { height: 0.5, muscle: 0.4, shoulders: 0.4, legs: 0.2 }],
    ['vytahl|cahounsk|dlouhansk|protahl', '', { height: 0.8, fat: -0.6, legs: 0.4, arms: 0.2 }],
    ['ramenat|plecit', '', { shoulders: 0.8 }],
    ['bricha?t|pupkat|panderat|tlustobrich', '', { belly: 0.9 }],
    ['bokat|zadkat|prdelat|zadnat', '', { hips: 0.8 }],
    ['prsat|prsnat|hrudnat|poprsnat', '', { chest: 0.8 }],
    ['nohat|dlouhonoh', '', { legs: V }],
    ['hlavat', '', { head: 0.8 }],
    ['sirok', 'sirsi', { shoulders: 0.5, hips: 0.3, chest: 0.4 }],
    ['uzk|uzouck', 'uzsi', { shoulders: -0.5, hips: -0.4, chest: -0.3 }],
    ['dlouh', 'delsi', { height: 0.5, legs: 0.4 }],
    ['zensk|zenstejsi|smysln|svudn|krivk', '', { hips: 0.5, chest: 0.4, belly: -0.4 }],
    ['muzn|chlapsk|muzsk', '', { shoulders: 0.45, muscle: 0.3, chest: 0.2 }],
  ]],
  legs: ['noh(?:y|a|u|ou|ama|ami|am|ach)|noz(?:e|ky|icky|kama|kami|icka)|nohou|stehn(?:a|y|o|em)|stehen|lytk(?:a|y|o)|lytek|koncetin\\w*|dolni\\w* koncetin\\w*', limb('legs')],
  arms: ['ruk(?:a|y|u|ou|ama|am|ach)|ruce|rukou|ruc(?:icky|kami|e)|paz(?:e|i|emi|ich|ema|im)|pazour\\w*', limb('arms')],
  shoulders: ['ramen(?:a|o|y|em|ech|ama|um|ou)?|rameny|plec(?:e|i|emi|ich|ema)|zad(?:a|y|ama|ech)', [
    ['sirok|velk|mohutn|siln|hranat|statn|svalnat|ohromn|obrovsk|vypracovan|pevn', 'sirsi|vetsi', { shoulders: V }], ['medvedi', '', { shoulders: V }, { whole: true }], ['uzk|mal|svesen|drobn|slab|spadl|huben|stihl|poklesl|jemn', 'uzsi|mensi', { shoulders: -V }],
  ]],
  belly: ['brich(?:o|a|em|u)|brich|brisk\\w*|bris(?:e|ni\\w*)|pas(?:u|em|e)?|pupek|pupk\\w*|pandero|panderem|panderk\\w*|panderek|teric\\w*|bachor\\w*|mozol\\w*|pneumatik\\w*', [
    ['velk|tlust|kulat|vypoukl|vystoupl|objemn|mohutn|sirok|povisl|previsl|vypasen|obrovsk|poradn|siln|tucn|visic|vydut|mekk|tezk', 'vetsi|tlustsi|sirsi', { belly: V }],
    ['ploch|mal|pevn|vypracovan|uzk|stihl|huben|tenk|vyrysovan|svalnat|propadl|vtazen|utl|hubenouck', 'plossi|mensi|uzsi|tensi|tenci', { belly: -V }],
    ['pivn', '', { belly: V }, { whole: true }], ['vosi', '', { belly: -V }, { whole: true }],
  ]],
  hips: ['bok(?:y|u|em|ama|ech|um)?|zad(?:ek|ku|kem|nice|nici)|zadecek|prdel\\w*|panev|panv\\w*|hyzd\\w*|pozadi\\w*', [
    ['sirok|velk|kulat|plodn|mohutn|pln|kypr|obl|zaoblen|siln|vyrazn|tlust|bujn|obrovsk|pevn|vystoupl|zensk', 'sirsi|vetsi|tlustsi', { hips: V }], ['uzk|mal|ploch|stihl|huben|drobn|utl|chlapeck|tenk', 'uzsi|mensi|plossi', { hips: -V }],
  ]],
  chest: ['hrud(?:nik\\w*|i|e|ni\\w*)?|hrudnick\\w*|prs(?:a|ou|ama|y|u|ech)|prsnat\\w* svaly|nadr\\w*|nader|poprs\\w*|vnad\\w*|dekolt\\w*|koz(?:y|icky|ama)|trup\\w*', [
    ['mohutn|velk|sirok|siln|objemn|pln|bujn|kypr|vypracovan|klenut|vyklenut|vyrazn|vypnut|svalnat|obrovsk|bohat|statn|pevn', 'vetsi|sirsi', { chest: V }],
    ['sudovit|medvedi', '', { chest: V }, { whole: true }],
    ['uzk|mal|ploch|drobn|propadl|vpadl|slab|huben|zadn', 'uzsi|mensi|plossi', { chest: -V }],
  ]],
  muscle: ['sval(?:y|u|ech|ama|stvo\\w*|ovin\\w*)?|svalnatost|muskl\\w*|muskulatur\\w*|biceps\\w*|triceps\\w*', [
    ['velk|mohutn|vyrazn|vyrysovan|siln|objemn|pevn|vypracovan|obrovsk|poradn|ocelov|bohat|tvrd|zelezn', 'vetsi', { muscle: V }], ['slab|mal|ochabl|zadn|chab|povol', 'mensi', { muscle: -V }],
  ]],
};
export const BODY_KEYS = PARAMS.map(([k]) => k);
// Slovo jen o jednom z těchto rozměrů je modifikátor: přičte se k tomu, co určuje stavba těla. „Dlouhé ruce“ jsou
// u vytáhlé postavy delší než u zavalité, „široká ramena“ širší u svalnaté než u hubené.
export const MODIFIED = new Set(['height', 'legs', 'arms', 'shoulders', 'chest', 'belly', 'hips']);

/**
 * Nabídka v panelu. Slova se shodují s podstatným jménem v rodě, aby z nich šla složit věta.
 * more = další tvary, které umí použít popis postavy, ale v panelu by zabíraly místo.
 * @type {{ title: string, noun?: string, words: string[], more?: string[] }[]}
 */
export const SHAPE_MENU = [
  { title: 'Postava', noun: 'postava', words: ['průměrná', 'malá', 'vysoká', 'obrovská', 'hubená', 'štíhlá', 'atletická', 'svalnatá', 'statná', 'mohutná', 'podsaditá', 'zavalitá', 'baculatá', 'tlustá', 'obézní', 'vychrtlá'],
    more: ['drobná', 'nízká', 'velká', 'silná', 'těžká', 'slabá', 'urostlá', 'šlachovitá', 'plnoštíhlá', 'vytáhlá', 'ramenatá', 'břichatá', 'bokatá', 'prsatá', 'hlavatá', 'široká', 'úzká', 'dlouhá'] },
  { title: 'Části těla', words: ['dlouhé nohy', 'krátké nohy', 'dlouhé ruce', 'krátké ruce', 'široká ramena', 'úzká ramena', 'velké břicho', 'ploché břicho', 'široké boky', 'úzké boky', 'mohutný hrudník', 'úzký hrudník', 'velká hlava', 'malá hlava', 'dlouhý krk', 'krátký krk', 'silný krk', 'tenký krk', 'labutí krk', 'býčí krk'],
    more: ['velké svaly', 'slabé svaly'] },
];
