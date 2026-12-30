// Volná část postavy (vlasy, nebo oblečení), jejíž tvar počítá simulace. Nemusí se počítat v každém snímku: mezi výpočty
// se nese s kostrou a její tvar vůči kostem plynule přechází z minulého výsledku do nového.
const blend = (out, from, to, t) => { for (let i = 0; i < out.length; i++) out[i] = from[i] + (to[i] - from[i]) * t; };

export class Loose {
  // meshes() vrátí sítě, které simulace právě hýbe. compute(čas, snímky) je přepočítá.
  // growth: o jakou část výpočet zdraží, když najednou počítá dva snímky místo jednoho.
  // harm: jak moc je řidší výpočet vidět proti ostatním částem.
  constructor({ meshes, compute, growth = 0, harm = 1 }) {
    Object.assign(this, { meshes, compute, growth, harm, due: 1, frames: 1, age: Infinity, time: 0, rate: 0, shapes: [] });
  }

  // Kolik má výpočet stát (ms), když najednou počítá span šedesátin sekundy. Simulace víc než tři nepočítá.
  cost(span) { return this.rate * this.load(span); }
  load(span) { return 1 + this.growth * (Math.min(Math.max(span, 1), 3) - 1); }

  // Jeden snímek. due = na kolik snímků má výpočet vystačit, 0 = teď nepočítat. Kdo due nenastavuje, počítá v každém.
  update(dt) {
    const { due } = this, meshes = this.meshes();
    this.due = 1;
    this.time += dt; this.age++;
    if (!meshes.length) { this.time = this.rate = 0; this.age = Infinity; return; }
    if (due) {
      const { time } = this, from = due > 1 ? meshes.map((mesh) => this.copy(mesh)) : null, start = performance.now();
      this.compute(time, due);
      const rate = (performance.now() - start) / this.load(time * 60);
      this.rate = this.rate ? this.rate + (rate - this.rate) * 0.2 : rate;
      // První tvar nemá na co navázat, ukáže se hned.
      this.shapes = from && this.age < Infinity ? meshes.map((mesh, i) => ({ mesh, from: from[i], to: this.copy(mesh) })) : [];
      this.frames = due; this.time = 0; this.age = 0;
    }
    if (this.age >= this.frames) return;
    const t = (this.age + 1) / this.frames;
    for (const { mesh, from, to } of this.shapes) {
      const { position, normal } = mesh.geometry.attributes;
      if (position !== to.position || normal !== to.normal) continue; // síť mezitím dostala jiný tvar
      blend(position.array, from.at, to.at, t); blend(normal.array, from.out, to.out, t);
      position.needsUpdate = normal.needsUpdate = true;
    }
  }

  copy({ geometry: { attributes: { position, normal } } }) {
    return { position, normal, at: position.array.slice(), out: normal.array.slice() };
  }
}
