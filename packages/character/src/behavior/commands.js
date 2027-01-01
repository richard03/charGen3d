// Překlad českého textu na úkoly pro mozek. Čistá funkce bez závislosti na scéně.
// Nové klíčové slovo = nový řádek v RULES (a případně nový pohyb v actions.js).

import { normalize } from '@chargen/common';

const NUMBERS = { jeden: 1, jednu: 1, jedna: 1, dva: 2, dve: 2, tri: 3, ctyri: 4, pet: 5, sest: 6, sedm: 7, osm: 8, devet: 9, deset: 10,
  jednou: 1, dvakrat: 2, trikrat: 3, ctyrikrat: 4, petkrat: 5, desetkrat: 10 };
const MAX_COUNT = 50;

const gesture = (name) => (p) => [{ type: 'gesture', name, side: p.side, count: p.count ?? 1 }];
const turn = (angle) => ({ type: 'turn', angle });

function walk(p) {
  if (p.side) return [turn(p.side * 90), { type: 'walk', dir: 1, count: p.count }];
  return [{ type: 'walk', dir: p.back ? -1 : 1, count: p.count }];
}
function run(p) {
  const angle = p.side ? p.side * 90 : p.back ? 180 : 0;
  return [...(angle ? [turn(angle)] : []), { type: 'walk', dir: 1, count: p.count, run: true }];
}
function roll(p) {
  return [...(p.side ? [turn(p.side * 90)] : []), { type: 'roll', back: p.back, count: p.count ?? 1 }];
}
function step(p) {
  if (p.side) return [{ type: 'sidestep', side: p.side, count: p.count ?? 1 }];
  return [{ type: 'walk', dir: p.back ? -1 : 1, count: p.count ?? 1 }];
}
function rotate(p) {
  const dir = p.side || 1;
  if (/dokola|kolem/.test(p.text)) return [turn(dir * 360)];
  if (p.back) return [turn(dir * 180)];
  if (p.count) return [turn(dir * Math.min(p.count, 720))];
  return [turn(dir * (p.side ? 90 : 180))];
}

// Platí první pravidlo, které v textu najde shodu. Text je malými písmeny a bez diakritiky.
/** @type {[RegExp, (p: any) => import('../types.js').Task[]][]} */
const RULES = [
  [/\b(stuj|stop|zastav|dost|prestan)/, () => [{ type: 'stop' }]],
  [/\b(vrat se|domu|na misto)/, () => [{ type: 'home' }]],
  [/\b(kotoul|kotrmel|koulej|prekul|preval)/, roll],
  [/\b(drep|podrep)/, gesture('squat')],
  [/\b(vyskoc|vyskok|skoc|skok|skakej|hop)/, gesture('jump')],
  [/\b(otoc|obrat|celem vzad|toc se)/, rotate],
  [/\b((roz|po)?be[zh]|utik|utec|sprint)/, run],
  [/\bustup/, (p) => step({ ...p, back: true })],
  [/\b(krok|kroc|vykroc)/, step],
  [/\b(jdi|chod|pojd|kracej)/, walk],
  [/\b(box|rohov)/, gesture('box')],
  [/\b(mavni|mavej|zamavej|ahoj|pozdrav)/, gesture('wave')],
  [/\b(poklon|uklon)/, (p) => gesture(p.side ? 'sideBend' : 'bow')(p)],
  [/\bpredklon/, gesture('forwardBend')],
  [/\b(zavrt|ne)\b/, gesture('shakeHead')],
  [/\b(kyvni|prikyvni|ano)\b/, gesture('nod')],
  [/\b(pokrc|nevim)/, gesture('shrug')],
  [/\b(rozhledni|rozhlizej|rozhlid)/, gesture('lookAround')],
  [/\bprotahn/, gesture('stretch')],
  [/\b(vzpaz|ruce nahoru|ruce vzhuru)/, gesture('armsUp')],
  [/\b(rozpaz|upaz)/, gesture('armsOut')],
  [/\bpredpaz/, gesture('armsForward')],
  [/\bspick/, gesture('tiptoe')],
  [/^(doleva|vlevo|doprava|vpravo)$/, rotate],
  [/^(dopredu|vpred|dozadu|vzad)$/, step],
];

function parseClause(raw) {
  let who = null;
  const text = normalize(raw).replace(/\b(muz|muzi|zena|zeno|oba|vsichni)\b\s*:?/, (w) => {
    who = w.startsWith('muz') ? 'male' : w.startsWith('zen') ? 'female' : 'all';
    return '';
  }).replace(/\s+/g, ' ').trim();
  if (!text) return { who, tasks: [] };
  const digits = text.match(/\d+/);
  const count = digits ? Number(digits[0]) : NUMBERS[text.split(' ').find((w) => Object.hasOwn(NUMBERS, w))];
  const p = {
    text,
    count: count || undefined,
    side: /\b(doleva|vlevo|lev\w*)\b/.test(text) ? 1 : /\b(doprava|vpravo|prav\w*)\b/.test(text) ? -1 : 0,
    back: /\b(dozadu|vzad|zpet|zpatky)\b/.test(text),
  };
  const rule = RULES.find(([re]) => re.test(text));
  if (!rule) return { who, tasks: null };
  return { who, tasks: rule[1](p).map((t) => (t.count > MAX_COUNT ? { ...t, count: MAX_COUNT } : t)) };
}

/**
 * Přečte příkaz: „muž 3 dřepy, pak mávni; žena krok vlevo“. Oslovení platí, dokud ho nezmění další.
 * @param {string} input
 * @returns {{ orders: { who: 'male' | 'female' | 'all', tasks: import('../types.js').Task[] }[], unknown: string[] }} unknown: části, kterým nerozumí
 */
export function parseCommand(input) {
  const clauses = input.split(/[,;.!?\n]+|\s(?:a|pak|potom)(?=\s)/i)
    .map((s) => s.trim().replace(/^((a|pak|potom)\s+)+/i, '')).filter(Boolean);
  const orders = [];
  const unknown = [];
  let who = 'all';
  for (const clause of clauses) {
    const r = parseClause(clause);
    who = r.who ?? who;
    if (!r.tasks) unknown.push(clause);
    else if (r.tasks.length) orders.push({ who, tasks: r.tasks });
  }
  return { orders, unknown };
}
