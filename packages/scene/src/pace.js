// Rozdělí čas, který má scéna v jednom snímku na simulaci vlasů a látky. Dokud se do něj všechno vejde, počítá se všechno
// v každém snímku. Jinak se nejdřív řidčeji počítá to, co je daleko a co stojí nejvíc času.
const BUDGET = 8;            // ms na snímek
const WAIT = 0.1;            // s, déle by tvar měl čekat jen výjimečně
const MOST = [3, 6];         // nejvíc snímků mezi výpočty při nízké a vysoké snímkové frekvenci

// parts: [{ part: Loose, weight }], weight = jak moc je část vidět. Nastaví každé části due.
export function pace(parts, dt, budget = BUDGET) {
  const span = dt * 60, most = Math.min(MOST[1], Math.max(MOST[0], Math.round(WAIT / Math.max(dt, 1e-3))));
  const plan = parts.filter(({ part }) => part.rate).map(({ part, weight }) => ({ part, weight, frames: 1 }));
  const share = (p, frames = p.frames) => p.part.cost(frames * span) / frames;
  let total = plan.reduce((sum, p) => sum + share(p), 0);
  while (total > budget) {
    // Zpomalí se to, co na ušetřenou milisekundu nejmíň uškodí.
    let best = null, least = Infinity, saved = 0;
    for (const p of plan) {
      if (p.frames >= most) continue;
      const save = share(p) - share(p, p.frames + 1), loss = p.weight * p.part.harm / Math.max(save, 1e-6);
      if (loss < least) { best = p; least = loss; saved = save; }
    }
    if (!best) break;
    best.frames++; total -= saved;
  }
  // V jednom snímku se počítá jen tolik, kolik se vejde, ostatní počká na další. Nejdřív to, co čeká nejdéle přes svůj čas.
  // Když je i tak práce moc, rozloží se rovnoměrně.
  const limit = Math.max(budget, total);
  let spent = 0;
  for (const p of plan.sort((a, b) => (b.part.age + 1) / b.frames - (a.part.age + 1) / a.frames || b.weight - a.weight)) {
    const cost = p.part.cost(Math.min(p.part.age + 1, most) * span), ready = p.part.age + 1 >= p.frames;
    const fits = p.frames === 1 || !spent || spent + cost / 2 <= limit || p.part.age + 1 >= 2 * most;
    p.part.due = ready && fits ? p.frames : 0;
    if (p.part.due) spent += cost;
  }
}
