// Generátory losují stejná česká slova, jaká nabízí editor. Tady je, co slova znamenají a komu sedí.
import { ladder, readOps } from '@chargen/character';
import { column } from './random.js';

export const ORDINARY = /^průměrn/;

const meanings = new Map();
// Parametry, které slovo nastaví, a nejsilnější z nich.
export function meaning(text) {
  if (!meanings.has(text)) {
    const { ops } = readOps(text);
    const set = Object.assign({}, ...ops.map((op) => op.set ?? {}));
    // Klíče i s typickými hodnotami a mezemi oblasti, aby se náhodná slova nevyvracela („orlí“ a „zdvižený“).
    const keys = [...new Set(ops.flatMap((op) => [...Object.keys(op.set ?? {}), ...Object.keys(op.like ?? {}), ...Object.keys(op.is ?? {})]))];
    meanings.set(text, { set, keys, peak: Math.max(0, ...Object.values(set).map(Math.abs)) });
  }
  return meanings.get(text);
}

// Tvar slova (viz ladder), jehož hodnota leží nejblíž náhodné hodnotě: hodnoty tak pokryjí rozsah
// slova rovnoměrně. Extrémní tvary jen ručně.
export function degreed(text, random) {
  const steps = ladder(text).filter((s) => Number.isFinite(s.factor));
  const levels = steps.map((s) => meaning(s.text).peak);
  const target = levels[0] + random() * (levels.at(-1) - levels[0]);
  let best = 0;
  levels.forEach((v, i) => { if (Math.abs(v - target) < Math.abs(levels[best] - target)) best = i; });
  return steps[best].text;
}

// Rysy, které u jednoho pohlaví bývají častější: ten druhý je dostane jen zřídka.
const MANLY = /^(široká ramena|mohutný hrudník|hranatý obličej|drsný obličej|výrazné nadočnicové|široká čelist|hranatá brada|výrazná brada|silný krk|býčí krk|orlí nos|velký nos|široký nos|úzké rty|krátký krk|velká hlava|propadlé tváře)/;
const WOMANLY = /^(úzká ramena|široké boky|úzký hrudník|srdčitý obličej|oválný obličej|jemný obličej|dětský obličej|jemné nadočnicové|plné rty|malý nos|zdvižený nos|velké oči|mandlové oči|výrazné lícní kosti|vysoké lícní kosti|úzká čelist|špičatá brada|malá brada|labutí krk|dlouhý krk|tenký krk|malá ústa|malá hlava|koutky nahoru)/;
export const lean = (text, sex) => (MANLY.test(text) ? [1.6, 0.25] : WOMANLY.test(text) ? [0.25, 1.6] : [1, 1])[column(sex)];

// Sbírá slova tak, aby žádná dvě nenastavila stejný parametr.
export function collector() {
  const taken = new Set();
  const words = [];
  return {
    words,
    take(text) {
      const { keys } = meaning(text);
      if (!keys.length || keys.some((k) => taken.has(k))) return null;
      keys.forEach((k) => taken.add(k));
      words.push(text);
      return text;
    },
  };
}
