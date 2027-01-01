// Portréty jsou svícené z boku, takže předloha má jednu půlku nosu v plné černi: stín na boku hřbetu nebo skvrnu kolem
// chřípí. Na jiném nosu a v jiném světle z něj zbude šmouha, proto takovou půlku nahradí zrcadlený obraz té čisté.
// Souřadnice X od osy obličeje a Y od horní hrany jsou v bodech mapy, stejně jako v shaderu (face/drawn.js).
const SCALE = 0.6, SKIN = 232;
const [TOP, BOTTOM] = [300, 560]; // kde shader bere kresbu z dílu nosu
const step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const wing = (Y) => 44 + 50 * step(400, 480, Y); // poloviční šířka dílu nosu
export const LIMIT = 250; // kolik bodů plné černi smí mít jedna půlka navíc

// Plná čerň v levé a pravé půlce nosu v bodech políčka. Plná je tam, kde se vejde čtverec 5 × 5; tahy perem jsou tenčí.
// Nad kořenem patří čerň k očím a obočí, pod nosem ke stínu, který je na obou stranách.
export function noseShade(cell, w) {
  const dark = (x, y) => cell[y * w + x] < SKIN * 0.4;
  const shade = [0, 0];
  for (let y = Math.round(345 * SCALE); y < Math.round(536 * SCALE); y++) for (let x = 0; x < w; x++) {
    if (Math.abs(x + 0.5 - w / 2) / SCALE > wing(y / SCALE)) continue;
    let solid = true;
    for (let j = -2; solid && j <= 2; j++) for (let i = -2; solid && i <= 2; i++) solid = dark(x + i, y + j);
    if (solid) shade[x < w / 2 ? 0 : 1]++;
  }
  return shade;
}

// Vrátí true, když se půlka nahradila.
export function evenNose(cell, w) {
  const [left, right] = noseShade(cell, w);
  if (Math.abs(left - right) <= LIMIT) return false;
  for (let y = Math.round(TOP * SCALE); y < Math.round(BOTTOM * SCALE); y++) for (let k = 0; k < w / 2; k++) {
    const Y = y / SCALE, X = (k + 0.5) / SCALE;
    const share = 1 - step(wing(Y) + 6, wing(Y) + 14, X);
    if (!share) continue;
    const a = y * w + w / 2 - 1 - k, b = y * w + w / 2 + k;
    const [to, from] = left > right ? [a, b] : [b, a];
    cell[to] += (cell[from] - cell[to]) * share;
  }
  return true;
}
