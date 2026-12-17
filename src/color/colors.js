// Barvy postavy: kůže, vlasy (s vousy a obočím), oči a rty. Tabulky i překlad slov, bez závislosti na scéně.
export const DEFAULT_COLORS = { skin: '#b98a70', eyes: '#5d3a1d', lips: null }; // stejné pro obě postavy
export const DEFAULT_HAIR = '#4a3020';

// Řádek: [kmeny slova, barva, odstíny pro „světle“ a „tmavě“]. Bez odstínů se barva jen zesvětlí nebo ztmaví.
// Nová barva = nový řádek, výš patří slova, která by jinak zachytil obecnější kmen.
const TABLES = {
  skin: [
    ['porcelanov\\w*|alabastrov\\w*|mlecn\\w*', '#dcbcaa'],
    ['bled\\w*|svetl(?:a|e|ou|y|ych|ym|ymi)', '#cfa48c'],
    ['ruzov\\w*|narudl\\w*|ruzolic\\w*', '#cc9080'],
    ['opalen\\w*|bronzov\\w*', '#a06a45'],
    ['olivov\\w*', '#a17e56'],
    ['sned\\w*|karamelov\\w*', '#85573a'],
    ['cokoladov\\w*|hned\\w*', '#5e3a27', { svetle: '#7a4f36', tmave: '#402519' }],
    ['tmav(?:a|e|ou|y|ych|ym|ymi)', '#472b1f'],
    ['cern\\w*|ebenov\\w*', '#2b1a14'],
    ['sediv\\w*|sed(?:y|a|e|ou|ej|ym|ych)|popelav\\w*', '#85888a'],
    ['bil\\w*|snehobil\\w*', '#e3dad4'],
    ['zelen\\w*', '#5f7f45'], ['modr\\w*', '#5679a0'], ['fialov\\w*', '#75598f'], ['cerven\\w*|rud(?:a|e|ou|y|ych|ym|ymi)', '#9c3a2c'], ['zlat\\w*', '#b8914a'],
  ],
  hair: [
    ['blond\\w*|plav\\w*|zlat\\w*', '#bf9c68', { svetle: '#d9bd85', tmave: '#8c6b41' }],
    ['hned\\w*|brunet\\w*', '#4a3020', { svetle: '#78543a', tmave: '#2c1c13' }],
    ['kastanov\\w*|kastan\\w*', '#5c2f1e'],
    ['zrzav\\w*|zrzk\\w*|rezav\\w*|rysav\\w*', '#87451f', { svetle: '#b56a38', tmave: '#5f2a15' }],
    ['uhlove cern\\w*|havran\\w*|cern\\w*', '#120f0e'],
    ['prosediv\\w*|melirovan\\w*', '#6d6761'],
    ['stribrn\\w*|platinov\\w*', '#c9c8c6'],
    ['sediv\\w*|sed(?:y|e|a|ou|ej|ym|ymi|ych)', '#8d8a86', { svetle: '#b3b1ad', tmave: '#5a5855' }],
    ['bil\\w*|snehobil\\w*', '#e9e6e0'],
    ['modr\\w*', '#2456a8', { svetle: '#5f9ed8', tmave: '#152f63' }],
    ['zelen\\w*', '#2f7d3a', { svetle: '#74b95a', tmave: '#1b4a25' }],
    ['ruzov\\w*', '#d4608f'], ['fialov\\w*', '#6b3a94'], ['cerven\\w*', '#a01f22'], ['oranzov\\w*', '#cf6420'],
  ],
  eyes: [
    ['modr\\w*', '#56809f'], ['hned\\w*', '#5d3a1d'], ['zelen\\w*', '#5c7548'], ['sediv\\w*|sed(?:y|e|a|ou|ej|ym|yma|ymi|ych)', '#7f8c95'],
    ['oriskov\\w*', '#86642f'], ['jantarov\\w*|medov\\w*|zlat\\w*', '#b87a22'], ['cern\\w*', '#1e130d'], ['tyrkysov\\w*', '#3fa3a0'],
    ['fialov\\w*', '#7a56b0'], ['cerven\\w*|rud(?:e|y|a|ou|ych|ym|yma|ymi)', '#a8231d'], ['bil\\w*', '#d5dade'],
  ],
  lips: [
    ['ruzov\\w*', '#c0626c'], ['malinov\\w*', '#a82c4c'], ['koralov\\w*', '#cc5a45'], ['broskvov\\w*|merunkov\\w*', '#cc8468'],
    ['vinov\\w*|bordo\\w*|tresnov\\w*|rud(?:e|y|a|ou|ych|ym|ymi)', '#6b1a26'], ['cerven\\w*|rtenk\\w*', '#a81c22'],
    ['hned\\w*', '#75402f'], ['bled\\w*', '#b88d80'], ['fialov\\w*', '#66325f'], ['modr\\w*', '#4a6288'], ['cern\\w*', '#1c1214'], ['bil\\w*', '#d8cdc8'],
  ],
};
const any = (s) => new RegExp(`(?<![a-z])(?:${s})(?![a-z])`, 'g');
export const COLORS = Object.fromEntries(Object.entries(TABLES).map(([part, rows]) => [part, rows.map(([stems, hex, shades]) => ({
  re: any(`(?:(?:svetle|tmave) ?)?(?:${stems})`),
  pick: (found) => {
    const tint = /^(svetle|tmave)(?= ?[a-z]{3})/.exec(found)?.[1];
    return tint ? shades?.[tint] ?? shade(hex, tint === 'svetle' ? 0.22 : -0.45) : hex;
  },
}))]));

// Barva pro celé slovo nebo spojení („tmavě modré“), null, když ji daná část nezná.
export function colorOf(part, text) {
  for (const { re, pick } of COLORS[part]) {
    re.lastIndex = 0;
    if (re.exec(text)?.[0] === text) return pick(text);
  }
  return null;
}

export function shade(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const parts = [n >> 16, (n >> 8) & 255, n & 255].map((c) => Math.round(amount > 0 ? c + (255 - c) * amount : c * (1 + amount)));
  return `#${parts.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

// Rty bez vlastní barvy vycházejí z barvy kůže. Barva rtů se kreslí poloprůhledně, proto je tu o něco sytější.
export function naturalLips(skin) {
  const at = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const red = [0.9, 0.58, 0.56];
  return `#${at(skin).map((c, i) => Math.round(c * red[i]).toString(16).padStart(2, '0')).join('')}`;
}

// Nabídka v panelu: [nápis na tlačítku]. Význam mu dá podstatné jméno.
export const COLOR_MENU = [
  { part: 'skin', title: 'Kůže', noun: 'kůže', words: ['porcelánová', 'bledá', 'růžová', 'opálená', 'olivová', 'snědá', 'hnědá', 'tmavá', 'černá', 'šedá', 'zelená', 'modrá', 'červená', 'původní', 'světlejší', 'tmavší'] },
  { part: 'hair', title: 'Vlasy, vousy a obočí', noun: 'vlasy', words: ['blond', 'hnědé', 'kaštanové', 'rezavé', 'černé', 'prošedivělé', 'šedivé', 'bílé', 'červené', 'růžové', 'fialové', 'modré', 'zelené', 'původní', 'světlejší', 'tmavší'] },
  { part: 'eyes', title: 'Oči', noun: 'oči', words: ['modré', 'světle modré', 'hnědé', 'tmavě hnědé', 'zelené', 'šedé', 'oříškové', 'jantarové', 'černé', 'tyrkysové', 'fialové', 'červené', 'původní', 'světlejší', 'tmavší'] },
  { part: 'lips', title: 'Rty', noun: 'rty', words: ['přirozené', 'růžové', 'malinové', 'červené', 'vínové', 'korálové', 'broskvové', 'hnědé', 'bledé', 'fialové', 'černé', 'světlejší', 'tmavší'] },
];

const normalize = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const NOUNS = {
  skin: /^(kuz[eiu]\w*|plet(i)?|tel[oaeu]m?|pokozk\w*)$/, hair: /^(vlas\w*|vous\w*|oboc\w*|fous\w*|knir\w*|brad\w*|plnovous\w*|uces\w*)$/,
  eyes: /^(oci\w*|ok[oaeu]m?|duhovk\w*)$/, lips: /^(rty|rtu|rtum|rtech|ret|usta|ust|usty|ustech|rtenk\w*)$/,
};
// Slova, která část prozradí sama: „blond“, „opálený muž“.
const IMPLIED = [['hair', /^(blond|plav|zrz|rezav|rysav|brunet|kastan|platin|prosediv|melir)/], ['skin', /^(opalen|sned|bled|porcelan|alabastr|bronz|ebenov|olivov)/], ['eyes', /^orisk/], ['lips', /^(malinov|koralov|vinov)/]];
const NEUTRAL = /^(prirozen|puvodn|normaln|vychoz|obycejn)\w*$|^reset$/;
const LIGHTER = /^(svetlejsi|bledsi)\w*$/;
const DARKER = /^(tmavejsi|tmavsi|opalenejsi|snedsi)\w*$/;
const PEOPLE = /^(muz\w*|zen\w*|oba|obe|obema|vsichni)$/;
const FILLER = /^(je|jsou|bude|budou|at|ma|maji|mit|dej|udelej|obarv\w*|nabarv\w*|namaluj|barv\w*|s|se|na|do|v|k|a|i|o|jeho|jeji|chci|aby|odstin\w*)$/;
const AMOUNTS = { trochu: 0.5, mirne: 0.5, lehce: 0.5, trosku: 0.5, velmi: 1.5, hodne: 1.5, mnohem: 1.5, moc: 1.5 };

// Vrátí [{ who, part, change(dosavadní barva) → barva nebo null = původní }] a slova, kterým nerozumí.
export function parseColors(input) {
  const raws = input.replace(/mu[žz]\S*\s+a\s+[žz]en\S*/gi, 'oba').split(/[\s,;.:!?]+/).filter(Boolean);
  const items = [];
  const unknown = [];
  let amount = 1;
  for (let i = 0; i < raws.length; i++) {
    let raw = raws[i];
    let word = normalize(raw).replace(/[^a-z]/g, '');
    const part = Object.keys(NOUNS).find((p) => NOUNS[p].test(word));
    const next = raws[i + 1] && normalize(raws[i + 1]).replace(/[^a-z]/g, '');
    // „modrooká“, „černovlasý“
    const joined = /^(\w+?)o(ok|vlas|vous)(y|a|e|ou|eho|ej|em|ym)$/.exec(word);
    if (part) {
      items.push({ noun: part });
      if (word.startsWith('rtenk')) items.at(-1).strong = true;
    } else if (joined) {
      items.push({ color: { raw, word: `${joined[1]}e`, amount } }, { noun: joined[2] === 'ok' ? 'eyes' : 'hair' });
    } else if (PEOPLE.test(word)) items.push({ who: word.startsWith('muz') ? 'male' : word.startsWith('zen') ? 'female' : 'all' });
    else if (word in AMOUNTS) { amount = AMOUNTS[word]; continue; }
    else if (!FILLER.test(word)) {
      if (/^(svetle|tmave|uhlove)$/.test(word) && next && Object.keys(COLORS).some((p) => colorOf(p, next))) {
        raw = `${raw} ${raws[++i]}`;
        word = `${word} ${next}`;
      }
      const known = NEUTRAL.test(word) || LIGHTER.test(word) || DARKER.test(word) || /^(svetl|tmav)(y|a|e|ou|ych|ym|ymi|yma)$/.test(word) || Object.keys(COLORS).some((p) => colorOf(p, word));
      if (known) items.push({ color: { raw, word, amount } });
      else unknown.push(raw);
    }
    amount = 1;
  }

  const orders = [];
  let who = null; // bez oslovení rozhodne panel
  let topic = null;
  let waiting = []; // „oči a vlasy černé“: podstatná jména čekající na barvu
  let pending = []; // barvy čekající na podstatné jméno
  let last = null;
  const impliedBy = (color) => IMPLIED.find(([, re]) => re.test(color.word))?.[0];
  const apply = (noun, color) => {
    // „opálená modrooká“: opálená se očí netýká, patří ke kůži.
    const part = changeOf(noun, color) ? noun : impliedBy(color) ?? noun;
    const change = changeOf(part, color);
    if (change) orders.push({ who, part, change });
    else unknown.push(color.raw);
    topic = part;
    last = color;
  };
  const flush = () => {
    // „hnědé oči a vlasy“: zbylá podstatná jména převezmou poslední barvu.
    if (last) for (const part of waiting) apply(part, last);
    for (const color of pending) {
      const implied = impliedBy(color);
      // Samotné „původní“ vrátí všechno.
      if (implied) apply(implied, color);
      else if (NEUTRAL.test(color.word)) for (const part of Object.keys(COLORS)) orders.push({ who, part, change: () => null });
      else unknown.push(`${color.raw} (čeho?)`);
    }
    waiting = [];
    pending = [];
  };
  items.forEach((item, i) => {
    if (item.who) {
      flush();
      // „modré oči má muž“: oslovení na konci platí i pro to, co zaznělo před ním.
      if (!who && i === items.length - 1) for (const o of orders) o.who = item.who;
      who = item.who;
      last = null;
    } else if (item.noun) {
      if (pending.length) {
        for (const color of pending) apply(item.noun, color);
        pending = [];
      } else waiting.push(item.noun);
    } else if (waiting.length) {
      for (const part of waiting) apply(part, item.color);
      waiting = [];
    } else if (items[i + 1]?.noun || items[i + 1]?.color) pending.push(item.color);
    else if (topic && changeOf(topic, item.color)) {
      for (const color of [...pending, item.color]) apply(topic, color);
      pending = [];
    } else pending.push(item.color);
  });
  flush();
  return { orders, unknown };
}

function changeOf(part, { word, amount }) {
  if (NEUTRAL.test(word)) return () => null;
  const hex = colorOf(part, word);
  if (hex) return () => hex;
  if (LIGHTER.test(word) || /^svetl/.test(word)) return (old) => shade(old, 0.15 * amount);
  if (DARKER.test(word) || /^tmav/.test(word)) return (old) => shade(old, -0.22 * amount);
  return null;
}
