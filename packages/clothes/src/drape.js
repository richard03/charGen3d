import { BufferAttribute, Matrix4, Vector3, MathUtils } from 'three';
import { cuttingMap, hullOf, landmarks } from './shell.js';

const { clamp, smoothstep, lerp } = MathUtils;

// Volná látka. Při oblečení se ušije jako síť nitek širší než tělo a spadne na stojící postavu, tím vzniknou záhyby
// (Sewing). V pohybu se počítá jen pár svislých pramenů s vahou a tlumením a záhyby z klidu na nich visí (Drape).
// Nakonec se z povrchu nohou vytlačí přímo ta síť, která se kreslí.

// O kolik se střih rozšiřuje na metr délky (m/m) a nejmenší volnost proti obvodu těla.
const CUT = { narrow: [1.3, 1.1], normal: [2.3, 1.12], wide: [4.4, 1.16], tunic: [2.4, 1.1], shirt: [2.2, 1.1], coat: [2, 1.08], gambeson: [2, 1.06], mail: [2.2, 1.07] };
// bend: poddajnost v ohybu, drag: odpor vzduchu (1/s), friction: tření o tělo. Prošívanice je vycpaná, i když je ze lnu.
const FABRICS = {
  linen: { bend: 0.0006, drag: 1.6, friction: 0.25 },
  wool: { bend: 0.0003, drag: 2.0, friction: 0.35 },
  gambeson: { bend: 0.00002, drag: 3, friction: 0.4 },
  steel: { bend: 0.001, drag: 1.2, friction: 0.3 },
  leather: { bend: 0.00004, drag: 2.5, friction: 0.4 },
};
const PINNED = 2;            // řady přišité k pasu
const PASSES = 2;
const STRANDS = { narrow: 24, normal: 28, wide: 38, tunic: 28, shirt: 28, coat: 28, gambeson: 28, mail: 28 }; // pramenů po obvodu, u lemu nesmějí být řidší než noha
const KNOT = 0.075;          // m, rozestup uzlů na prameni
const STEP = 1 / 240;        // s, nejdelší krok simulace
const MOST = 8;              // kroků na snímek; při nízké snímkové frekvenci se radši prodlouží, jinak by simulace scénu brzdila čím dál víc
const REACH = 0.02;          // m, o kolik se smí noha posunout během jednoho kroku
const ROUNDS = 4;            // průchodů vazbami v kroku
const DRAG = 3.2;            // 1/s, tlumení houpání
const BLEND = 9;             // 1/s, jak rychle si sousední prameny předávají pohyb
const THROW = 0.3;           // jakou část rychlosti nohy si látka po dotyku ponechá
const INERTIA = 0.35;        // jak silně se látka opožďuje za rozběhem a houpáním pánve
const BODY = 4500;           // nejvýš tolik bodů kůže pro kontakt
const GAP = 0.009;           // m, odstup látky od toho, co je pod ní
const CELL = 0.045;          // m, buňka mřížky pro hledání nejbližšího bodu kůže
const TABLE = 8192;
const SEAT = 0.08;           // m, poloměr hýždí
const RETURN = 12;           // 1/s, jak rychle se vytlačená látka smí vrátit
const GRIP = 25;             // 1/s, tření látky ležící na stehně
const AROUND = 12;           // sousedů bodu kůže

// Povrch dolní poloviny těla: poloha a normála v póze, stejně jako je počítá shader kůže včetně korekcí kloubů.
export class Surface {
  constructor(shape, under) {
    const { mesh, position, normal } = shape.skin;
    const { share } = cuttingMap(shape);
    const L = landmarks(shape, true);
    const { skinIndex, skinWeight, joint, jointAxis } = mesh.geometry.attributes;
    const at = [];
    for (let i = 0; i < position.count; i++) if (this.near(share, i, position, L)) at.push(i);
    const stride = Math.max(1, Math.round(at.length / BODY));
    const ids = at.filter((_, k) => k % stride === 0);
    const n = this.n = ids.length;
    this.mesh = mesh;
    this.rest = new Float32Array(3 * n); this.restNormal = new Float32Array(3 * n);
    this.p = new Float32Array(3 * n); this.normal = new Float32Array(3 * n);
    this.bones = new Uint16Array(4 * n); this.weights = new Float32Array(4 * n);
    this.offset = new Float32Array(n);
    this.ids = ids; this.cap = null; // cap: nejdál od kůže, kam látku pustí tužší kus nad ní
    this.joints = [];
    const v = new Vector3(), scale = shape.metrics.size;
    ids.forEach((i, k) => {
      v.fromBufferAttribute(position, i).applyMatrix4(mesh.bindMatrix).toArray(this.rest, 3*k);
      v.fromBufferAttribute(normal, i).transformDirection(mesh.bindMatrix).toArray(this.restNormal, 3*k);
      for (let j = 0; j < 4; j++) { this.bones[4*k+j] = skinIndex.getComponent(i, j); this.weights[4*k+j] = skinWeight.getComponent(i, j); }
      if (joint?.getZ(i) > 0.05) this.joints.push({ k, a: this.bones[4*k+joint.getX(i)], b: this.bones[4*k+joint.getY(i)], size: 0.24 * joint.getZ(i) * joint.getW(i),
        axis: v.fromBufferAttribute(jointAxis, i).transformDirection(mesh.bindMatrix).clone() });
    });
    this.push = new Float64Array(3); this.scale = scale;
    this.pad(under); this.fit(shape);
    this.table(scale);
    this.settle();
    // Sousedé každého bodu kůže: mezi kroky stačí k nejbližšímu bodu dojít po nich.
    this.around = new Int32Array(AROUND * n).fill(-1);
    const found = [];
    for (let k = 0; k < n; k++) {
      found.length = 0;
      const x = this.rest[3*k], y = this.rest[3*k+1], z = this.rest[3*k+2];
      this.visit(x, y, z, (q) => { if (q !== k) found.push([(this.rest[3*q]-x)**2 + (this.rest[3*q+1]-y)**2 + (this.rest[3*q+2]-z)**2, q]); });
      found.sort((a, b) => a[0] - b[0]);
      // Body švu leží na sobě, ty by zabraly místo skutečným sousedům.
      let c = 0, last = 0;
      for (const [d, q] of found) { if (c === AROUND) break; if (d - last > 1e-9) { this.around[AROUND*k + c++] = q; last = d; } }
    }
  }

  // Které body kůže se látky mohou dotknout.
  near(share, i, position, L) { return share[4*i+1] < 0.3 && share[4*i+3] < 0.3 && position.getY(i) < L.waist + 0.07; }

  // Odstup látky od každého bodu kůže: tloušťka toho, co je pod ní (m), a mezera.
  pad(under) { this.ids.forEach((i, k) => { this.offset[k] = (under[i] + GAP) * this.scale; }); }

  // Nohy jako řetěz kuželů od kyčle ke špičce. Střed i poloměr každého místa se měří na kůži i s tím, co je pod látkou.
  // chains[strana][místo] = číslo místa; obě nohy mají místa ve stejném pořadí.
  fit(shape) {
    const { mesh, rest, offset, n } = this, scale = shape.metrics.size, v = new Vector3();
    const bone = (B) => mesh.skeleton.bones.findIndex((b) => b.name === B.bone.name);
    const place = (B) => (B.next ?? B.pos).clone().applyMatrix4(mesh.bindMatrix);
    this.stations = []; this.chains = [];
    for (const side of ['l', 'r']) {
      const [T, C, F, B] = ['thigh_', 'calf_', 'foot_', 'ball_'].map((name) => shape.byName.get(name + side));
      const [hip, knee, ankle] = [T, C, F].map(place), chain = [];
      const add = (B, a, b, t, least) => {
        const axis = b.clone().sub(a), len = axis.length(), at = a.clone().addScaledVector(axis, t);
        axis.divideScalar(len);
        const e = new Vector3(1, 0, 0).addScaledVector(axis, -axis.x).normalize(), f = new Vector3().crossVectors(axis, e);
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (let k = 0; k < n; k++) {
          v.fromArray(rest, 3*k).sub(at);
          if (Math.abs(v.dot(axis)) > 0.02 * scale || rest[3*k] * hip.x <= 0 || v.length() > 0.2 * scale) continue;
          const x = v.dot(e), z = v.dot(f), o = offset[k];
          x0 = Math.min(x0, x - o); x1 = Math.max(x1, x + o); z0 = Math.min(z0, z - o); z1 = Math.max(z1, z + o);
        }
        const found = x1 > x0;
        if (found) at.addScaledVector(e, (x0 + x1) / 2).addScaledVector(f, (z0 + z1) / 2);
        chain.push(this.stations.length);
        this.stations.push({ bone: bone(B), rest: at, r: found ? Math.max(least, (x1 - x0 + z1 - z0) / 4) : least });
      };
      add(T, hip, knee, 0.3, 0.05 * scale); add(T, hip, knee, 0.65, 0.05 * scale); add(C, knee, ankle, 0, 0.045 * scale);
      add(C, knee, ankle, 0.3, 0.04 * scale); add(C, knee, ankle, 0.65, 0.035 * scale); add(F, knee, ankle, 0.97, 0.035 * scale);
      // Stehno u kyčle, v dřepu se o něj látka opře hned pod pasem.
      const upper = this.stations[chain[0]];
      this.stations.push({ bone: upper.bone, rest: hip.clone().lerp(knee, 0.08), r: upper.r * 0.85 });
      chain.unshift(this.stations.length - 1);
      // Chodidlo: pata, bříško a špička.
      const ball = place(B);
      let back = Infinity, tip = -Infinity, x0 = Infinity, x1 = -Infinity;
      for (let k = 0; k < n; k++) if (rest[3*k+1] < 0.06 * scale && rest[3*k] * hip.x > 0) {
        back = Math.min(back, rest[3*k+2]); tip = Math.max(tip, rest[3*k+2]); x0 = Math.min(x0, rest[3*k]); x1 = Math.max(x1, rest[3*k]);
      }
      if (tip === -Infinity) { back = ankle.z - 0.06 * scale; tip = ball.z + 0.06 * scale; x0 = ball.x - 0.05 * scale; x1 = ball.x + 0.05 * scale; }
      const wide = (x1 - x0) / 2 + 0.012 * scale, middle = (x0 + x1) / 2;
      const sole = (B, x, z, r) => { chain.push(this.stations.length); this.stations.push({ bone: bone(B), rest: new Vector3(x, Math.min(r, 0.05 * scale), z), r }); };
      sole(F, ankle.x, back + 0.035 * scale, 0.045 * scale); sole(B, middle, ball.z, wide); sole(B, middle, tip - 0.03 * scale, wide * 0.85);
      this.chains.push(chain);
    }
    this.cores = this.chains.flatMap((c) => c.slice(1).map((b, i) => [c[i], b, i > c.length - 4]));
    // Hýždě jako jeden příčný válec, látka za nimi visí a nezapadne mezi ně. V dřepu se posouvají s kůží, ne s jednou kostí.
    const hip = place(shape.byName.get('thigh_l')), seat = [1, -1].map((side) => {
      let back = -1;
      for (let k = 0; k < n; k++) if (rest[3*k] * side > 0.04 * scale && Math.abs(rest[3*k+1] - hip.y) < 0.1 * scale && (back < 0 || rest[3*k+2] < rest[3*back+2])) back = k;
      const skin = [];
      for (let k = 0; k < n; k++) if (Math.hypot(rest[3*k]-rest[3*back], rest[3*k+1]-rest[3*back+1], rest[3*k+2]-rest[3*back+2]) < 0.035 * scale) skin.push(k);
      const r = SEAT * scale;
      this.stations.push({ skin, inner: r, r: r + skin.reduce((sum, k) => sum + offset[k], 0) / skin.length, rest: new Vector3() });
      return this.stations.length - 1;
    });
    this.cores.push([...seat, false]);
    for (const i of seat) this.middle(this.stations[i], rest, this.restNormal, this.stations[i].rest);
    this.thighs = this.chains.flatMap((c, i) => [0, 1].map((k) => i * (c.length - 1) + k));
    this.at = new Float32Array(3 * this.stations.length); // současná poloha míst, nastavuje ji ten, kdo počítá
    this.stations.forEach((c, i) => c.rest.toArray(this.at, 3*i));
  }

  visit(x, y, z, use) {
    const { head, next, cell } = this, i = Math.floor(x/cell), j = Math.floor(y/cell), k = Math.floor(z/cell);
    for (let a = i-1; a <= i+1; a++) for (let b = j-1; b <= j+1; b++) for (let c = k-1; c <= k+1; c++) for (let q = head[slot(a, b, c)]; q >= 0; q = next[q]) use(q);
  }

  // Od posledního nejbližšího bodu po sousedech, dokud se vzdálenost zmenšuje.
  walk(at, x, y, z) {
    const { around, p } = this;
    let d = (p[3*at]-x)**2 + (p[3*at+1]-y)**2 + (p[3*at+2]-z)**2;
    for (;;) {
      let best = at;
      for (let c = AROUND * at; c < AROUND * (at + 1); c++) {
        const q = around[c];
        if (q < 0) break;
        const u = p[3*q]-x, v = p[3*q+1]-y, w = p[3*q+2]-z, e = u*u + v*v + w*w;
        if (e < d) { d = e; best = q; }
      }
      if (best === at) return at;
      at = best;
    }
  }

  settle() {
    this.p.set(this.rest); this.normal.set(this.restNormal);
    this.hash();
  }

  // Kůže v póze.
  pose() {
    const m = this.mesh.skeleton.boneMatrices, { rest, restNormal, p, normal, bones, weights } = this;
    for (let k = 0; k < this.n; k++) {
      const x = rest[3*k], y = rest[3*k+1], z = rest[3*k+2], u = restNormal[3*k], v = restNormal[3*k+1], w = restNormal[3*k+2];
      let px = 0, py = 0, pz = 0, nx = 0, ny = 0, nz = 0;
      for (let j = 4*k; j < 4*k+4; j++) {
        const s = weights[j];
        if (!s) continue;
        const o = bones[j] * 16;
        px += s * (m[o]*x + m[o+4]*y + m[o+8]*z + m[o+12]); py += s * (m[o+1]*x + m[o+5]*y + m[o+9]*z + m[o+13]); pz += s * (m[o+2]*x + m[o+6]*y + m[o+10]*z + m[o+14]);
        nx += s * (m[o]*u + m[o+4]*v + m[o+8]*w); ny += s * (m[o+1]*u + m[o+5]*v + m[o+9]*w); nz += s * (m[o+2]*u + m[o+6]*v + m[o+10]*w);
      }
      const l = Math.hypot(nx, ny, nz) || 1;
      p[3*k] = px; p[3*k+1] = py; p[3*k+2] = pz;
      normal[3*k] = nx / l; normal[3*k+1] = ny / l; normal[3*k+2] = nz / l;
    }
    for (const { k, a, b, size, axis } of this.joints) {
      const turn = (o) => { const x = m[o]*axis.x + m[o+4]*axis.y + m[o+8]*axis.z, y = m[o+1]*axis.x + m[o+5]*axis.y + m[o+9]*axis.z, z = m[o+2]*axis.x + m[o+6]*axis.y + m[o+10]*axis.z, l = Math.hypot(x, y, z) || 1; return [x/l, y/l, z/l]; };
      const A = turn(a * 16), B = turn(b * 16), bend = 1 - A[0]*B[0] - A[1]*B[1] - A[2]*B[2];
      if (bend < 0.01) continue;
      const push = size * Math.min(bend, 1.2);
      for (let c = 0; c < 3; c++) p[3*k+c] += normal[3*k+c] * push;
    }
    this.hash();
  }

  // Střed místa, které leží pod kouskem kůže.
  middle({ skin, inner }, p, normal, out) {
    let x = 0, y = 0, z = 0, u = 0, v = 0, w = 0;
    for (const k of skin) { x += p[3*k]; y += p[3*k+1]; z += p[3*k+2]; u += normal[3*k]; v += normal[3*k+1]; w += normal[3*k+2]; }
    const l = Math.hypot(u, v, w) || 1, n = skin.length;
    return out.set(x/n - u/l * inner, y/n - v/l * inner, z/n - w/l * inner);
  }

  // Místa na nohou v póze (ve scéně), po pose().
  legs(out) {
    const m = this.mesh.skeleton.boneMatrices;
    const at = new Vector3();
    this.stations.forEach((station, i) => {
      if (station.skin) { this.middle(station, this.p, this.normal, at).toArray(out, 3*i); return; }
      const { bone, rest: { x, y, z } } = station;
      const o = 16 * bone;
      out[3*i] = m[o]*x + m[o+4]*y + m[o+8]*z + m[o+12]; out[3*i+1] = m[o+1]*x + m[o+5]*y + m[o+9]*z + m[o+13]; out[3*i+2] = m[o+2]*x + m[o+6]*y + m[o+10]*z + m[o+14];
    });
    return out;
  }

  // Posun (do this.push), který dostane bod z nohou. Rozhoduje nejhlubší kužel. Látku sevřenou mezi dvěma
  // tlačí proti sobě: zůstane uprostřed, jinak by ji jeden přehodil přes osu druhého.
  eject(px, py, pz, more = 1) {
    const { cores, stations, at, push } = this;
    let deep = 0, x = 0, y = 0, z = 0;
    this.hit = -1;
    for (let c = 0; c < cores.length; c++) {
      const A = 3 * cores[c][0], B = 3 * cores[c][1], r0 = stations[cores[c][0]].r * more, r1 = stations[cores[c][1]].r * more, reach = r0 > r1 ? r0 : r1;
      if ((py < at[A+1] - reach && py < at[B+1] - reach) || (py > at[A+1] + reach && py > at[B+1] + reach)) continue;
      const ax = at[B]-at[A], ay = at[B+1]-at[A+1], az = at[B+2]-at[A+2], dx = px-at[A], dy = py-at[A+1], dz = pz-at[A+2];
      const t = clamp((dx*ax + dy*ay + dz*az) / (ax*ax + ay*ay + az*az || 1), 0, 1), R = r0 + (r1 - r0) * t;
      const u = dx-ax*t, v = dy-ay*t, w = dz-az*t, e = u*u + v*v + w*w;
      if (e >= R*R || e < 1e-10) continue;
      const d = Math.sqrt(e), l = R / d - 1, a = u*l, b = v*l, g = w*l;
      if (deep && a*x + b*y + g*z < 0) { x = (x + a) / 2; y = (y + b) / 2; z = (z + g) / 2; deep = Math.max(deep, R - d); }
      else if (R - d > deep) { x = a; y = b; z = g; deep = R - d; this.hit = c; this.along = t; }
    }
    push[0] = x; push[1] = y; push[2] = z;
    return deep > 0;
  }

  // Jak hluboko ve stehnech bod leží (m), venku 0.
  sunk(x, y, z) {
    const { cores, stations, at } = this;
    let deep = 0;
    for (const c of this.thighs) {
      const [a, b] = cores[c], A = 3*a, B = 3*b, ux = at[B]-at[A], uy = at[B+1]-at[A+1], uz = at[B+2]-at[A+2], dx = x-at[A], dy = y-at[A+1], dz = z-at[A+2];
      const t = clamp((dx*ux + dy*uy + dz*uz) / (ux*ux + uy*uy + uz*uz || 1), 0, 1);
      deep = Math.max(deep, stations[a].r + (stations[b].r - stations[a].r) * t - Math.hypot(dx - ux*t, dy - uy*t, dz - uz*t));
    }
    return deep;
  }

  // Pramen visí vně obou nohou. Když mu ve směru od těla (ex, ez) stojí v cestě noha, je na špatné straně
  // a posune se až před ni. Bod uvnitř nohy vyjde nejkratší cestou, pokud nevede dovnitř sukně.
  clear(px, py, pz, ex, ez) {
    const { cores, stations, at, push } = this;
    let out = 0;
    for (let c = 0; c < cores.length; c++) {
      const A = 3 * cores[c][0], B = 3 * cores[c][1], r0 = stations[cores[c][0]].r, r1 = stations[cores[c][1]].r, reach = r0 > r1 ? r0 : r1;
      if ((py < at[A+1] - reach && py < at[B+1] - reach) || (py > at[A+1] + reach && py > at[B+1] + reach)) continue;
      const ax = at[B]-at[A], ay = at[B+1]-at[A+1], az = at[B+2]-at[A+2], dx = px-at[A], dy = py-at[A+1], dz = pz-at[A+2];
      const aa = ax*ax + ay*ay + az*az || 1e-9, ae = ax*ex + az*ez, de = dx*ex + dz*ez, da = dx*ax + dy*ay + dz*az, sin = 1 - ae*ae/aa;
      if (sin < 0.25) {
        // Noha míří ven stejně jako pramen: ze stehna ani lýtka před ni nevede krátká cesta, ze špičky chodidla ano.
        if (!cores[c][2]) continue;
        const E = ae > 0 ? B : A, R = ae > 0 ? r1 : r0, u = at[E]-px, v = at[E+1]-py, w = at[E+2]-pz, s = u*ex + w*ez, d = R*R - v*v - (u - s*ex)**2 - (w - s*ez)**2;
        if (d > 0 && s + Math.sqrt(d) > out && s < 0.3 * this.scale) { out = s + Math.sqrt(d); this.hit = c; this.along = E === B ? 1 : 0; }
        continue;
      }
      // Nejbližší místo paprsku a osy nohy.
      let t = clamp((da - ae*de) / (aa * sin), 0, 1);
      const s = Math.max(0, t*ae - de);
      t = clamp((da + s*ae) / aa, 0, 1);
      const R = r0 + (r1 - r0) * t, u = dx + s*ex - t*ax, v = dy - t*ay, w = dz + s*ez - t*az, e = u*u + v*v + w*w;
      if (e >= R*R || s > 0.6 * this.scale) continue;
      const l = s + (s > 0 ? Math.sqrt((R*R - e) / sin) : 0);
      if (l > out) { out = l; this.hit = c; this.along = t; }
    }
    if (!out) return this.eject(px, py, pz);
    push[0] = ex * out; push[1] = 0; push[2] = ez * out;
    return true;
  }

  table(scale) { this.head = new Int32Array(TABLE); this.next = new Int32Array(this.n); this.cell = CELL * scale; }

  hash() {
    const { head, next, p, cell } = this;
    head.fill(-1);
    for (let k = 0; k < this.n; k++) {
      const h = slot(Math.floor(p[3*k]/cell), Math.floor(p[3*k+1]/cell), Math.floor(p[3*k+2]/cell));
      next[k] = head[h]; head[h] = k;
    }
  }

  // Obvod napnuté látky kolem těla ve výšce y (konvexní obal bodů odsazených o odstup).
  girth(y, half) {
    const pts = [];
    for (let k = 0; k < this.n; k++) if (Math.abs(this.rest[3*k+1] - y) < half) {
      const o = this.offset[k];
      pts.push([this.rest[3*k] + this.restNormal[3*k] * o, this.rest[3*k+2] + this.restNormal[3*k+2] * o]);
    }
    if (pts.length < 3) return 0;
    const hull = hullOf(pts);
    return hull.reduce((sum, a, i) => { const b = hull[(i + 1) % hull.length]; return sum + Math.hypot(a[0] - b[0], a[1] - b[1]); }, 0);
  }

  nearest(x, y, z) {
    const { head, next, p, cell } = this;
    const i = Math.floor(x/cell), j = Math.floor(y/cell), k = Math.floor(z/cell);
    // Různá místa mohou v tabulce sdílet přihrádku, vzdálená kůže se nepočítá.
    let best = -1, d = 2.25 * cell * cell;
    for (let a = i-1; a <= i+1; a++) for (let b = j-1; b <= j+1; b++) for (let c = k-1; c <= k+1; c++) {
      for (let q = head[slot(a, b, c)]; q >= 0; q = next[q]) {
        const u = p[3*q]-x, v = p[3*q+1]-y, w = p[3*q+2]-z, e = u*u + v*v + w*w;
        if (e < d) { d = e; best = q; }
      }
    }
    return best;
  }
}
export const slot = (x, y, z) => ((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) & (TABLE - 1);

// Ušití: síť nitek (osnova a útek) upevněná v pase. Délky nitek určuje střih, ne tvar těla: lem je širší než obvod boků
// a přebytek se sám složí do záhybů. Výsledek rest je klidový tvar na stojící postavě.
class Sewing {
  /** @type {any} */ mesh;
  /** @type {any} */ fabric;
  /** @type {number} */ M;
  /** @type {number} */ N;
  /** @type {number} */ pinned;
  /** @type {number} */ scale;
  /** @type {boolean} */ open;
  /** @type {boolean} */ full;

  constructor(mesh, { M, N, line, open, width, full, seated }, shape, material, under) {
    Object.assign(this, { mesh, M, N, open, full, pinned: Math.max(PINNED, seated), scale: shape.metrics.size, fabric: FABRICS[width] ?? FABRICS[material] });
    this.surface = new Surface(shape, under);
    const attr = mesh.geometry.attributes, n = M * N;
    this.vertex = (i) => Math.floor(i / M) * line + i % M;
    this.rest = new Float32Array(3 * n);
    const v = new Vector3();
    for (let i = 0; i < n; i++) v.fromBufferAttribute(attr.position, this.vertex(i)).applyMatrix4(mesh.bindMatrix).toArray(this.rest, 3*i);
    this.center = landmarks(shape, true).centerZ;
    this.sew(width);
    this.p = this.rest.slice(); this.prev = this.rest.slice();
    this.near = new Int32Array(n).fill(-1); this.clear = new Float32Array(n); this.touch = new Uint8Array(n);
    // Látka po ušití spadne na klidové tělo. Výsledek je tvar, ve kterém se kreslí stojící postava i GLB.
    for (let k = 0; k < 150; k++) this.advance(1 / 120, k < 110 ? 9 : 14);
    this.contact(3);
    this.rest = this.p.slice();
  }

  // Soused v řadě po obvodu. Rozepnutá látka za krajem nepokračuje (-1).
  right(i, by = 1) { const { M } = this, j = i % M + by; return j < M ? i + by : this.open ? -1 : i + by - M; }

  // Střih: šířka každé řady a délky nitek. Výchozí tvar je zvlněný tak, aby se do něj celá šířka vešla.
  sew(width) {
    const { M, N, open, rest, center, scale, pinned } = this, cells = open ? M - 1 : M;
    const [grow, ease] = CUT[width] ?? CUT.normal;
    const ring = (k) => { let sum = 0; for (let j = 0; j < cells; j++) { const a = 3*(k*M+j), b = 3*this.right(k*M+j); sum += Math.hypot(rest[a]-rest[b], rest[a+1]-rest[b+1], rest[a+2]-rest[b+2]); } return sum; };
    // Jakou část obvodu těla látka obepíná.
    const round = (k) => (open ? 1 - Math.atan2(Math.abs(rest[3*k*M]), rest[3*k*M+2] - center) / Math.PI : 1);
    const drop = (k) => rest[1] - rest[3*k*M+1];
    const waist = ring(pinned - 1), widths = [];
    const base = rest.slice();
    for (let k = 0; k < N; k++) {
      const hull = k < pinned ? ring(k) : Math.max(ring(k), 1.015 * round(k) * this.surface.girth(rest[3*k*M+1], 0.014 * scale));
      const s = Math.max(0, drop(k) - drop(pinned - 1));
      // Šosy navazují na živůtek hladce a rozšiřují se postupně. Sukně hned od pasu.
      const { full } = this, wider = full ? s : (s + drop(pinned - 1)) * smoothstep(s / scale, 0, 0.16), cling = full ? 1 : smoothstep(s / scale, 0, 0.1);
      widths[k] = k < pinned ? ring(k) : Math.max(widths[k-1], waist + grow * wider, lerp(ring(k), hull, cling) * lerp(1.005, ease, smoothstep(s / scale, 0.02, 0.22)));
      if (k < pinned) continue;
      // Nepravidelné záhyby: jejich rozestup i hloubka se po obvodu mění, ale po výšce navazují.
      const shapeRow = (amount) => { for (let j = 0; j < M; j++) {
        const a = 2 * Math.PI * j / M, i = 3*(k*M+j);
        const wave = 0.5 + 0.5 * Math.sin(13 * a + 0.9 * Math.sin(2*a + 0.6) + 0.7 * Math.sin(5*a + 2));
        const x = base[i], z = base[i+2] - center, r = Math.hypot(x, z) || 1, f = 1 + amount * wave * (0.75 + 0.25 * Math.sin(3*a + 1)) / r;
        rest[i] = x * f; rest[i+2] = center + z * f;
      } };
      let lo = 0, hi = 0.3 * scale;
      for (let q = 0; q < 14; q++) { const mid = (lo + hi) / 2; shapeRow(mid); if (ring(k) < widths[k]) lo = mid; else hi = mid; }
    }
    this.widths = widths;
    const a = [], b = [], length = [], give = [];
    const link = (i, j, l, c = 0) => { a.push(i); b.push(j); length.push(l); give.push(c); };
    const { bend } = this.fabric;
    for (let k = 1; k < N; k++) {
      const h = drop(k) - drop(k-1), w = widths[k] / cells, wide = (widths[k] + widths[k-1]) / 2 / cells;
      for (let j = 0; j < M; j++) {
        const i = k*M+j, r = this.right(i), over = this.right(i, 2);
        link(i - M, i, h);
        if (k < pinned) continue;
        if (r >= 0) { link(i, r, w); link(i - M, r, Math.hypot(h, wide), 0.00002); link(r - M, i, Math.hypot(h, wide), 0.00002); }
        if (over >= 0) link(i, over, 2*w, bend);
        if (k > pinned) link(i - 2*M, i, 2*h, bend * 0.4);
      }
    }
    this.links = { a: Uint32Array.from(a), b: Uint32Array.from(b), length: Float32Array.from(length), give: Float32Array.from(give) };
    this.tether = Float32Array.from({ length: N }, (_, k) => drop(k) - drop(pinned - 1)); // nejdál od pasu, kam niť dosáhne
  }

  // Jeden krok: setrvačnost a tíha, nitky, nakonec dotyk s tělem.
  advance(h, drag) {
    const { p, prev, M, links, surface, tether } = this;
    const start = 3 * M * this.pinned, keep = Math.exp(-drag * h) * h / (this.lastStep ?? h), fall = 9.81 * h * h;
    this.lastStep = h;
    const most = 0.03 * this.scale;
    for (let i = start; i < p.length; i++) {
      const move = clamp((p[i] - prev[i]) * keep, -most, most);
      prev[i] = p[i];
      p[i] += move - (i % 3 === 1 ? fall : 0);
    }
    const { a, b, length, give } = links, first = M * this.pinned, soft = 1 / (h * h);
    for (let pass = 0; pass < PASSES; pass++) {
      for (let q = 0; q < a.length; q++) {
        const i = 3*a[q], j = 3*b[q], wi = a[q] < first ? 0 : 1, wj = b[q] < first ? 0 : 1;
        if (!(wi + wj)) continue;
        const x = p[i]-p[j], y = p[i+1]-p[j+1], z = p[i+2]-p[j+2], d = Math.sqrt(x*x + y*y + z*z);
        if (d < 1e-7) continue;
        const s = (length[q] - d) / d / (wi + wj + give[q] * soft);
        p[i] += x*s*wi; p[i+1] += y*s*wi; p[i+2] += z*s*wi;
        p[j] -= x*s*wj; p[j+1] -= y*s*wj; p[j+2] -= z*s*wj;
      }
      // Niť od pasu se nenatáhne, i když dlouhý řetěz nitek ještě nedokonvergoval.
      for (let i = first; i < p.length / 3; i++) {
        const top = 3 * (first - M + i % M), q = 3*i, most = tether[Math.floor(i / M)] * 1.02;
        const x = p[q]-p[top], y = p[q+1]-p[top+1], z = p[q+2]-p[top+2], d = Math.sqrt(x*x + y*y + z*z);
        if (d > most) { const s = most / d; p[q] = p[top] + x*s; p[q+1] = p[top+1] + y*s; p[q+2] = p[top+2] + z*s; }
      }
      this.threads();
      this.contact(1, pass === 0);
    }
    // Dotyk neodráží, tření zpomalí i pohyb podél těla.
    const { normal } = surface, slide = 1 - this.fabric.friction, { touch, near } = this;
    for (let i = first; i < touch.length; i++) if (touch[i]) {
      const q = 3*i, k = 3*near[i], nx = normal[k], ny = normal[k+1], nz = normal[k+2];
      const x = p[q] - prev[q], y = p[q+1] - prev[q+1], z = p[q+2] - prev[q+2], out = x*nx + y*ny + z*nz;
      prev[q] = p[q] - (x - out*nx) * slide; prev[q+1] = p[q+1] - (y - out*ny) * slide; prev[q+2] = p[q+2] - (z - out*nz) * slide;
    }
  }

  // Vodorovné nitky nesmějí sklouznout přes nohu: prsty by se jinak protlačily mezi dvěma body lemu.
  // Hlídá se střed nitky, posunou se oba její konce.
  threads() {
    const { p, prev, M, N, surface } = this, { push } = surface;
    for (let i = M * this.pinned; i < M * N; i++) {
      const a = 3*i, b = 3*this.right(i);
      if (b < 0 || !surface.eject((p[a]+p[b])/2, (p[a+1]+p[b+1])/2, (p[a+2]+p[b+2])/2)) continue;
      for (let c = 0; c < 3; c++) { const d = push[c]; p[a+c] += d; p[b+c] += d; prev[a+c] += d; prev[b+c] += d; }
    }
  }

  // Bod pod povrchem se vrátí ven po normále nejbližšího místa těla. clear = volné místo do dotyku.
  contact(passes, search = true) {
    const { p, prev, surface, near, clear, touch, M, scale } = this;
    const { p: s, normal, offset, push } = surface, ground = 0.006 * scale, side = (0.03 * scale) ** 2;
    if (search) touch.fill(0);
    for (let pass = 0; pass < passes; pass++) for (let i = M * this.pinned; i < near.length; i++) {
      const q = 3*i;
      if (search) {
        // Daleko od těla stačí hledat jednou za pár kroků.
        if (clear[i] > 0.05 * scale) { clear[i] -= 0.045 * scale; if (clear[i] <= 0.05 * scale) near[i] = -1; }
        else if (near[i] >= 0) near[i] = surface.walk(near[i], p[q], p[q+1], p[q+2]);
        else if ((near[i] = surface.nearest(p[q], p[q+1], p[q+2])) < 0) clear[i] = 0.05 * scale;
      }
      const k = clear[i] > 0.05 * scale ? -1 : near[i];
      if (k >= 0) {
        const x = normal[3*k], y = normal[3*k+1], z = normal[3*k+2], u = p[q]-s[3*k], v = p[q+1]-s[3*k+1], w = p[q+2]-s[3*k+2];
        const level = u*x + v*y + w*z, d = level - offset[k];
        clear[i] = Math.max(0, d);
        // Rovina bodu platí jen v jeho okolí, stranou od něj by u ostrých tvarů (prsty) tahala látku naslepo.
        if (d < 0 && u*u + v*v + w*w - level*level < side) { p[q] -= x*d; p[q+1] -= y*d; p[q+2] -= z*d; touch[i] = 1; }
      }
      if (surface.eject(p[q], p[q+1], p[q+2])) {
        near[i] = -1; touch[i] = 0;
        for (let c = 0; c < 3; c++) { p[q+c] += push[c]; prev[q+c] += push[c]; }
      }
      if (p[q+1] < ground) p[q+1] = ground;
    }
  }

}

// Váhy křivky procházející body (Catmull–Rom) a její derivace.
const curve = (t) => [0.5*(-t+2*t*t-t*t*t), 0.5*(2-5*t*t+3*t*t*t), 0.5*(t+4*t*t-3*t*t*t), 0.5*(-t*t+t*t*t)];
const slope = (t) => [0.5*(-1+4*t-3*t*t), 0.5*(-10*t+9*t*t), 0.5*(1+8*t-9*t*t), 0.5*(-2*t+3*t*t)];

// Pohyb: svislé prameny visí z pasu jako kyvadla. Počítají se v soustavě pánve, chůze ani běh je tedy samy nerozvlají.
// full: látka je celá sukně. U tuniky a kabátu naváže šosy na živůtek, který je drží i kus pod švem. open: vpředu rozepnutá.
export class Drape {
  /** @type {any} */ mesh;
  /** @type {any} */ rest;
  /** @type {any} */ vertex;
  /** @type {any} */ lifted;
  /** @type {any} */ touch;
  /** @type {any} */ lying;
  /** @type {any} */ fix;
  /** @type {any} */ middle;
  /** @type {any} */ free;
  /** @type {number} */ M;
  /** @type {number} */ N;
  /** @type {number} */ line;
  /** @type {number} */ seated;
  /** @type {number} */ held;
  /** @type {number} */ hidden;
  /** @type {number} */ segments;
  /** @type {number} */ scale;
  /** @type {boolean} */ open;
  /** @type {boolean} */ full;
  /** @type {Surface} */ surface;

  constructor(mesh, { M: segments, N, open = false, width, full, seated = 0, still }, shape, material, under) {
    // Zapnutá látka má první a poslední sloupec kreslené sítě společný, rozepnutá ne.
    const M = segments + (open ? 1 : 0), line = segments + 1;
    const scale = shape.metrics.size, sewn = new Sewing(mesh, { M, N, line, open, width, full, seated }, shape, material, under);
    Object.assign(this, { mesh, M, N, line, open, full, seated, held: full ? 0.02 : 0.1, hidden: 0, segments, scale, surface: sewn.surface, rest: sewn.rest, vertex: sewn.vertex });
    // Ušitá je přes všechno, co je pod ní, noha má ale v pohybu jen tloušťku toho, co se hýbe s ní.
    this.surface.pad(still ?? under); this.surface.fit(shape);
    const G = this.G = STRANDS[width] ?? STRANDS.normal, { rest } = this;
    const length = rest[1] - rest[3 * M * (N - 1) + 1];
    const R = this.R = Math.max(5, Math.round(length / (KNOT * scale)) + 1);
    // Pramen vede středem záhybů: průměr sousedních sloupců střihu.
    this.home = new Float32Array(3 * G * R);
    const wide = open ? segments / (G - 1) : M / G;
    this.strand = Int32Array.from({ length: G }, (_, g) => Math.round(g * wide) % M); // sloupec sítě, ze kterého pramen visí
    for (let r = 0; r < R; r++) for (let g = 0; g < G; g++) {
      const row = r / (R - 1) * (N - 1), k = Math.min(N - 2, Math.floor(row)), f = row - k;
      let sum = 0;
      const at = this.strand[g], most = open ? Math.min(1.5 * wide, at, M - 1 - at) : 1.5 * wide; // krajní pramen leží přímo na kraji látky
      for (let j = Math.ceil(-most); j <= most; j++) {
        const w = 1.5 * wide + 1 - Math.abs(j), a = 3 * (k * M + ((at + j) % M + M) % M);
        for (let c = 0; c < 3; c++) this.home[3*(r*G+g)+c] += w * (rest[a+c] * (1-f) + rest[a+3*M+c] * f);
        sum += w;
      }
      for (let c = 0; c < 3; c++) this.home[3*(r*G+g)+c] /= sum;
    }
    const { home } = this, far = (a, b) => Math.hypot(home[3*a]-home[3*b], home[3*a+1]-home[3*b+1], home[3*a+2]-home[3*b+2]);
    this.down = Float32Array.from({ length: G * R }, (_, i) => (i < G ? 0 : far(i, i - G)));
    this.across = Float32Array.from({ length: G * R }, (_, i) => { const j = this.beside(i); return j < 0 ? 0 : far(i, j); });
    // O kolik se smí obvod natáhnout, než se záhyby narovnají.
    this.spread = Float32Array.from({ length: R }, (_, r) => {
      let ring = 0;
      for (let g = 0; g < G; g++) ring += this.across[r*G+g];
      return Math.max(1.03, sewn.widths[Math.round(r / (R - 1) * (N - 1))] / ring);
    });
    this.reach = Float32Array.from({ length: G * R }, (_, i) => { let l = 0; for (let k = i; k >= G; k -= G) l += this.down[k]; return l; });
    // Kterým směrem od těla pramen visí, a totéž pro místo mezi ním a sousedem.
    this.away = new Float32Array(4 * G);
    let mx = 0, mz = 0;
    const low = 3 * G * Math.floor(R / 2);
    for (let g = 0; g < G; g++) { mx += home[low+3*g] / G; mz += home[low+3*g+2] / G; }
    for (let g = 0; g < G; g++) {
      const a = low + 3*g, b = low + 3*(open ? Math.min(G - 1, g + 1) : (g + 1) % G), set = (o, x, z) => { const l = Math.hypot(x, z) || 1; this.away[o] = x/l; this.away[o+1] = z/l; };
      set(4*g, home[a] - mx, home[a+2] - mz); set(4*g+2, (home[a] + home[b]) / 2 - mx, (home[a+2] + home[b+2]) / 2 - mz);
    }
    this.x = home.slice(); this.v = new Float32Array(3 * G * R); this.old = home.slice();
    // Rozvržení jemné sítě mezi prameny.
    this.rows = Array.from({ length: N }, (_, k) => { const t = k / (N - 1) * (R - 1), at = Math.min(R - 2, Math.floor(t)); return { at, w: curve(t - at), d: slope(t - at) }; });
    this.columns = Array.from({ length: M }, (_, j) => { const t = open ? j / segments * (G - 1) : j / M * G, at = Math.min(Math.floor(t), open ? G - 2 : G - 1); return { at: [at - 1, at, at + 1, at + 2].map((g) => (open ? clamp(g, 0, G - 1) : (g + G) % G)), w: curve(t - at), d: slope(t - at) }; });
    this.p = rest.slice(); this.drawnAt = rest.slice(); this.moved = new Float32Array(3 * M * N);
    this.grid = new Float32Array(9 * M * N); // poloha a směry po obvodu a dolů
    this.lines = new Float32Array(6 * G * N);
    // Co na pramenech visí: odchylka klidového tvaru v jejich místní soustavě.
    this.lay(home);
    this.fold = new Float32Array(3 * M * N); this.loose = new Float32Array(M * N);
    const f = new Float64Array(9);
    for (let i = 0; i < M * N; i++) {
      this.loose[i] = this.frame(i, f);
      const x = rest[3*i] - this.grid[9*i], y = rest[3*i+1] - this.grid[9*i+1], z = rest[3*i+2] - this.grid[9*i+2];
      for (let c = 0; c < 3; c++) this.fold[3*i+c] = x*f[3*c] + y*f[3*c+1] + z*f[3*c+2];
    }
    // U pasu látka sedí na těle, prameny ji převezmou až kousek pod ním.
    this.cover(0);
    this.points = Array.from({ length: M * N }, (_, i) => ({ panel: this, p: new Vector3().fromArray(rest, 3*i), rest: new Vector3().fromArray(rest, 3*i), down: Math.floor(i / M) / (N - 1) }));
    this.hipRadius = 0;
    for (const a of this.points) if (a.down < 0.28) this.hipRadius = Math.max(this.hipRadius, Math.abs(a.rest.x) / scale);
    this.hipRadius += 0.018;
    this.invBind = mesh.bindMatrix.clone().invert();
    this.pelvis = mesh.skeleton.bones.findIndex((b) => b.name === 'pelvis');
    const legs = 3 * this.surface.stations.length;
    this.legsFrom = this.surface.at.slice(); this.legsTo = new Float32Array(legs); this.legsAt = new Float32Array(legs);
    this.waistFrom = home.slice(0, 3 * G); this.waistTo = home.slice(0, 3 * G);
    this.speed = new Vector3(); this.origin = new Vector3(); this.yaw = 0;
    this.ready = false;
    this.write(null);
    this.sewn = mesh.geometry.attributes.position.clone(); // ušitý tvar na stojící postavě, měří se na něm opasek
  }

  // Jak daleko od kůže ušitá látka opravdu leží (m), pro vrstvy oblečené přes ni. Rozhodují vrcholky záhybů.
  // rough: hrubý odhad podle střihu, platí pod rozkrokem a tam, kde látka chybí (rozepnutý předek).
  measured(shape, rough) {
    const { rest, scale } = this, { centerZ, crotch } = landmarks(shape, true), around = 72, step = 0.03 * scale, top = rest[1], { position: skin, normal } = shape.skin;
    const rows = Math.ceil((top - rest[rest.length - 2]) / step) + 2, far = new Float32Array(rows * around);
    const bin = (x, z) => ((Math.round(Math.atan2(x, z) / (2 * Math.PI) * around) % around) + around) % around;
    for (let i = 0; i < rest.length; i += 3) {
      const k = clamp(Math.round((top - rest[i+1]) / step), 0, rows - 1), z = rest[i+2] - centerZ;
      for (let d = -2; d <= 2; d++) { const q = k * around + (bin(rest[i], z) + d + around) % around; far[q] = Math.max(far[q], Math.hypot(rest[i], z)); }
    }
    return rough.map((t, i) => {
      if (!t) return 0;
      const x = skin.getX(i), z = skin.getZ(i) - centerZ, q = clamp(Math.round((top - skin.getY(i)) / step), 0, rows - 1) * around + bin(x, z);
      if (!far[q]) return t;
      // Vzdálenost platí kolmo ke kůži. Vnitřní strana stehen k látce nemíří a nohu by jen nafoukla.
      const r = Math.hypot(x, z) || 1, facing = Math.max(0, (x * normal.getX(i) + z * normal.getZ(i)) / r);
      // Pod rozkrokem visí volně a potřebuje kolem sebe místo, tam platí odhad ze střihu.
      return lerp(Math.min(t, facing * Math.max(0, far[q] - r) / scale + 0.004), t, smoothstep(crotch - skin.getY(i), 0, 0.12 * scale));
    });
  }

  // Do hloubky depth pod pasem (m) látku přidržuje kus oblečený přes ni, tam se hýbe jako on.
  cover(depth) {
    const { rest, M, N, scale } = this, from = Math.max(this.held, depth);
    this.hold = Float32Array.from({ length: N }, (_, k) => 1 - smoothstep((rest[1] - rest[3*k*M+1]) / scale, from, from + 0.08));
  }

  // Sousední pramen, za krajem rozepnuté látky žádný není (-1).
  beside(i) { return i % this.G !== this.G - 1 ? i + 1 : this.open ? -1 : i - this.G + 1; }

  // Hladká plocha prošlá prameny: poloha a směr po obvodu a dolů v každém bodě jemné sítě.
  lay(x) {
    const { G, R, M, N, rows, columns, lines, grid } = this;
    for (let k = 0; k < N; k++) {
      const { at, w, d } = rows[k];
      for (let g = 0; g < G; g++) for (let c = 0; c < 3; c++) {
        const b = x[3*(at*G+g)+c], e = x[3*((at+1)*G+g)+c];
        // Za krajem prameny pokračují rovně.
        const a = at ? x[3*((at-1)*G+g)+c] : 2*b - e, h = at + 2 < R ? x[3*((at+2)*G+g)+c] : 2*e - b, q = 6*(k*G+g)+c;
        lines[q] = a*w[0] + b*w[1] + e*w[2] + h*w[3]; lines[q+3] = a*d[0] + b*d[1] + e*d[2] + h*d[3];
      }
    }
    for (let j = 0; j < M; j++) {
      const { at: [g0, g1, g2, g3], w: [w0, w1, w2, w3], d: [d0, d1, d2, d3] } = columns[j];
      for (let k = 0; k < N; k++) {
        const o = 6 * k * G, a = o + 6*g0, b = o + 6*g1, e = o + 6*g2, h = o + 6*g3, q = 9*(k*M+j);
        for (let c = 0; c < 3; c++) {
          grid[q+c] = lines[a+c]*w0 + lines[b+c]*w1 + lines[e+c]*w2 + lines[h+c]*w3;
          grid[q+3+c] = lines[a+c]*d0 + lines[b+c]*d1 + lines[e+c]*d2 + lines[h+c]*d3;
          grid[q+6+c] = lines[a+c+3]*w0 + lines[b+c+3]*w1 + lines[e+c+3]*w2 + lines[h+c+3]*w3;
        }
      }
    }
  }

  // Místní osy: po obvodu, ven, dolů. Vrátí délku směru po obvodu, podle ní se pozná natažení.
  frame(i, f) {
    const { grid } = this, q = 9*i;
    const ux = grid[q+3], uy = grid[q+4], uz = grid[q+5], wx = grid[q+6], wy = grid[q+7], wz = grid[q+8], l = Math.sqrt(ux*ux + uy*uy + uz*uz) || 1;
    let nx = wy*uz - wz*uy, ny = wz*ux - wx*uz, nz = wx*uy - wy*ux;
    const n = Math.sqrt(nx*nx + ny*ny + nz*nz) || 1;
    nx /= n; ny /= n; nz /= n;
    f[0] = ux/l; f[1] = uy/l; f[2] = uz/l; f[3] = nx; f[4] = ny; f[5] = nz;
    f[6] = f[1]*nz - f[2]*ny; f[7] = f[2]*nx - f[0]*nz; f[8] = f[0]*ny - f[1]*nx;
    return l;
  }

  step(dt, panels = []) {
    const { G, strand, surface, legsFrom, legsTo, waistFrom, waistTo, speed, origin, scale } = this;
    const m = this.mesh.skeleton.boneMatrices, first = !this.ready, time = clamp(dt || 1 / 60, 1 / 240, 1 / 20);
    this.frames = this.blend(m);
    this.skinned();
    surface.pose();
    // Soustava, ve které prameny visí: posouvá se s pasem a otáčí se svisle s pánví.
    const o = 16 * this.pelvis, yaw = Math.atan2(m[o+8], m[o+10]), cos = Math.cos(yaw), sin = Math.sin(yaw), at = new Vector3();
    for (let g = 0; g < G; g++) for (let c = 0; c < 3; c++) {
      const j = strand[g];
      waistTo[3*g+c] = this.p[3*j+c];
      at.setComponent(c, at.getComponent(c) + this.p[3*j+c] / G);
    }
    const home = this.middle ??= [0, 1, 2].map((c) => { let sum = 0; for (let g = 0; g < G; g++) sum += this.rest[3*strand[g]+c] / G; return sum; });
    const inside = (a, i) => { const x = a[i]-at.x, y = a[i+1]-at.y, z = a[i+2]-at.z; a[i] = home[0] + x*cos - z*sin; a[i+1] = home[1] + y; a[i+2] = home[2] + x*sin + z*cos; };
    for (let g = 0; g < G; g++) { inside(waistTo, 3*g); for (let c = 0; c < 3; c++) waistTo[3*g+c] += this.home[3*g+c] - this.rest[3*strand[g]+c]; }
    surface.legs(legsTo);
    for (let i = 0; i < legsTo.length; i += 3) inside(legsTo, i);
    const floor = home[1] - at.y + 0.008 * scale;
    let far = 0;
    const jump = at.distanceTo(origin), away = Math.max(0.4, 8 * dt || 0) * scale; // dál je to přemístění, ne chůze
    const push = new Vector3();
    if (first || jump > away) {
      // Oblečení nebo přemístění: látka začne na stojící postavě a noha se do pózy teprve přesune.
      this.x.set(this.home); this.v.fill(0); this.lying?.fill(0); speed.set(0, 0, 0);
      surface.stations.forEach((c, i) => c.rest.toArray(legsFrom, 3*i));
      waistFrom.set(this.home.subarray(0, 3 * G));
      this.run(0.35, 80, push, floor, 0.6);
    } else {
      // Rozběh a houpání pánve látku na chvíli opozdí.
      const now = at.clone().sub(origin).divideScalar(Math.max(time, dt || 0));
      push.copy(now).sub(speed).multiplyScalar(-INERTIA / time).clampLength(0, 5);
      push.set(push.x*cos - push.z*sin, push.y, push.x*sin + push.z*cos);
      speed.copy(now);
      for (let i = 0; i < legsTo.length; i++) far = Math.max(far, Math.abs(legsTo[i] - legsFrom[i]));
      this.run(time, clamp(Math.ceil(Math.max(time / STEP, far / (REACH * scale))), 1, MOST), push, floor, 1);
    }
    origin.copy(at); this.yaw = yaw;
    legsFrom.set(legsTo); waistFrom.set(waistTo);
    this.ready = true;
    // Zpět do scény a záhyby na prameny.
    const world = this.old, { x } = this;
    for (let i = 0; i < x.length; i += 3) {
      const a = x[i]-home[0], b = x[i+2]-home[2];
      world[i] = at.x + a*cos + b*sin; world[i+1] = at.y + x[i+1] - home[1]; world[i+2] = at.z - a*sin + b*cos;
    }
    this.lay(world);
    surface.legs(surface.at);
    this.release();
    this.hang();
    this.resume(first || jump > away ? 0 : Math.exp(-RETURN * time), cos, sin);
    this.clearLegs();
    for (const panel of panels) outside(this, panel, scale);
    // Volný přední kraj mohla spodní látka odsunout i k noze.
    if (this.open && panels.length) this.clearLegs();
    this.remember(cos, sin);
    this.points.forEach((a, i) => a.p.fromArray(this.p, 3*i));
    this.write(this.frames);
  }

  // moving: v jaké části času se noha přesune do nové pózy, zbytek zůstane na usazení.
  run(time, steps, push, floor, moving) {
    const { G, x, v, home, down, across, spread, reach, away, surface, legsFrom, legsTo, legsAt, waistFrom, waistTo, scale } = this;
    const h = time / steps, n = x.length / 3, slow = Math.exp(-DRAG * h), mix = 1 - Math.exp(-BLEND * h), old = this.old, legs = surface.at;
    const touch = this.touch ??= new Float32Array(3 * n), shift = surface.push, fix = this.fix ??= new Float32Array(3 * n), most = 3 * scale;
    // lying: jak moc uzel leží na noze (0 visí vedle ní, 1 leží na ní). Ležící látku drží tření, nesjede po stehně zpátky pod pas.
    const lying = this.lying ??= new Float32Array(n), grip = 1 - Math.exp(-GRIP * h), fade = 1 - Math.exp(-15 * h);
    surface.at = legsAt;
    for (let k = 1; k <= steps; k++) {
      const t = Math.min(1, k / steps / moving), going = k / steps <= moving ? 1 / (time * moving) : 0;
      for (let i = 0; i < legsAt.length; i++) legsAt[i] = legsFrom[i] + (legsTo[i] - legsFrom[i]) * t;
      old.set(x);
      touch.fill(0); fix.fill(0);
      for (let i = 0; i < 3 * G; i++) { x[i] = waistFrom[i] + (waistTo[i] - waistFrom[i]) * t; v[i] = 0; }
      for (let i = G; i < n; i++) {
        const q = 3*i, g = 3*(i % G), lie = lying[i], swing = (1 - lie) * 9.81 / Math.max(0.25 * scale, reach[i]), slip = slow * (1 - lie * grip);
        // Odchýlené kyvadlo se vrací, zvednutá látka padá.
        const dx = x[g] + home[q] - home[g] - x[q], dy = x[g+1] + home[q+1] - home[g+1] - x[q+1], dz = x[g+2] + home[q+2] - home[g+2] - x[q+2];
        v[q] = (v[q] + h * (swing * dx + push.x)) * slip;
        v[q+1] = (v[q+1] + h * (9.81 * clamp(dy / (0.03 * scale), -1, 1) + push.y)) * slow;
        v[q+2] = (v[q+2] + h * (swing * dz + push.z)) * slip;
        x[q] += h * v[q]; x[q+1] += h * v[q+1]; x[q+2] += h * v[q+2];
      }
      for (let round = 0; round < ROUNDS; round++) {
        for (let i = G; i < n; i++) {
          this.pull(i - G, i, down[i], i < 2 * G ? 0 : 0.5, 1);
          const j = this.beside(i);
          if (j >= 0) {
            const d = this.gap(i, j), l = across[i], most = l * spread[Math.floor(i / G)];
            if (d > most) this.pull(i, j, most, 0.5, 1); else this.pull(i, j, l, 0.5, d < 0.7 * l ? 0.5 : 0.03);
          }
          // Pramen se nenatáhne, ani když vazby ještě nedošly do rovnováhy.
          const q = 3*i, a = 3*(i % G), ux = x[q]-x[a], uy = x[q+1]-x[a+1], uz = x[q+2]-x[a+2], e = Math.sqrt(ux*ux + uy*uy + uz*uz), max = reach[i] * 1.01;
          if (e > max) { const s = max / e; x[q] = x[a] + ux*s; x[q+1] = x[a+1] + uy*s; x[q+2] = x[a+2] + uz*s; }
        }
        for (let i = G; i < n; i++) {
          const q = 3*i, b = 3*this.beside(i), e = 4*(i % G);
          // Uzel i prostředek mezi dvěma prameny, aby mezi nimi noha neproklouzla.
          if (surface.clear(x[q], x[q+1], x[q+2], away[e], away[e+1])) { this.shove(q, shift); this.feel(q, shift, going); }
          if (b >= 0 && surface.clear((x[q]+x[b])/2, (x[q+1]+x[b+1])/2, (x[q+2]+x[b+2])/2, away[e+2], away[e+3])) { this.shove(q, shift); this.shove(b, shift); this.feel(q, shift, going); this.feel(b, shift, going); }
          if (x[q+1] < floor) x[q+1] = floor;
        }
      }
      for (let i = G; i < n; i++) {
        // Noha látku jen odsune, posun od ní není její vlastní rychlost.
        const q = 3*i;
        for (let c = 0; c < 3; c++) v[q+c] = (x[q+c] - old[q+c] - fix[q+c]) / h;
        lying[i] += fade * ((touch[q+1] > 0 ? touch[q+1] / Math.hypot(touch[q], touch[q+1], touch[q+2]) : 0) - lying[i]);
        // Dovnitř nohy se látka nepohne, z rychlosti nohy jí zůstane část.
        const tx = touch[q], ty = touch[q+1], tz = touch[q+2], w = Math.sqrt(tx*tx + ty*ty + tz*tz);
        if (w > 0) {
          const nx = tx/w, ny = ty/w, nz = tz/w, miss = THROW * (w - 1) - (v[q]*nx + v[q+1]*ny + v[q+2]*nz);
          if (miss > 0) { v[q] += nx*miss; v[q+1] += ny*miss; v[q+2] += nz*miss; }
        }
        const fast = Math.sqrt(v[q]*v[q] + v[q+1]*v[q+1] + v[q+2]*v[q+2]);
        if (fast > most) for (let c = 0; c < 3; c++) v[q+c] *= most / fast;
      }
      for (let i = G; i < n; i++) {
        const q = 3*i, last = i % G === G - 1, r = 3*(!last ? i + 1 : this.open ? i - 1 : i - G + 1), l = 3*(i % G ? i - 1 : this.open ? i + 1 : i + G - 1);
        for (let c = 0; c < 3; c++) v[q+c] += mix * ((v[r+c] + v[l+c]) / 2 - v[q+c]);
      }
    }
    surface.at = legs;
  }

  gap(i, j) { const { x } = this; return Math.hypot(x[3*i]-x[3*j], x[3*i+1]-x[3*j+1], x[3*i+2]-x[3*j+2]); }

  // Srovná vzdálenost dvou uzlů. share = podíl prvního, zbytek vezme druhý.
  pull(i, j, length, share, stiff) {
    const { x } = this, a = 3*i, b = 3*j, ux = x[b]-x[a], uy = x[b+1]-x[a+1], uz = x[b+2]-x[a+2], d = Math.sqrt(ux*ux + uy*uy + uz*uz) || 1e-6;
    const s = stiff * (d - length) / d, p = s * share, q = s * (1 - share);
    x[a] += ux*p; x[a+1] += uy*p; x[a+2] += uz*p; x[b] -= ux*q; x[b+1] -= uy*q; x[b+2] -= uz*q;
  }

  shove(q, d) { const { x, fix } = this; for (let c = 0; c < 3; c++) { x[q+c] += d[c]; fix[q+c] += d[c]; } }

  // Zapíše směr dotyku; délka je 1 + rychlost nohy tím směrem.
  feel(q, d, going) {
    const { surface, legsFrom, legsTo, touch } = this;
    if (surface.hit < 0) return;
    const [a, b] = surface.cores[surface.hit], t = surface.along, l = Math.hypot(d[0], d[1], d[2]) || 1;
    let out = 0;
    for (let c = 0; c < 3; c++) out += d[c] / l * going * ((legsTo[3*a+c] - legsFrom[3*a+c]) * (1-t) + (legsTo[3*b+c] - legsFrom[3*b+c]) * t);
    const w = (1 + Math.max(0, out)) / l;
    for (let c = 0; c < 3; c++) touch[q+c] = d[c] * w;
  }

  // Místo v póze, kam bod dostane samotná kostra.
  skinned() {
    const { frames: f, rest, p } = this;
    for (let i = 0, o = 0; i < rest.length; i += 3, o += 16) {
      const x = rest[i], y = rest[i+1], z = rest[i+2];
      p[i] = f[o]*x + f[o+4]*y + f[o+8]*z + f[o+12]; p[i+1] = f[o+1]*x + f[o+5]*y + f[o+9]*z + f[o+13]; p[i+2] = f[o+2]*x + f[o+6]*y + f[o+10]*z + f[o+14];
    }
  }

  // Vytlačení z nohou a ze spodních vrstev naváže na minulý snímek (share = kolik z něj zbylo), takže látka zůstane
  // na téže straně a neposkakuje. Posun se pamatuje vůči pánvi.
  resume(share, cos, sin) {
    const { p, M, N, open } = this, { drawnAt: bare } = this, moved = this.moved;
    bare.set(p);
    if (!share) return;
    for (let k = 0; k < N; k++) for (let j = 0; j < M; j++) {
      const i = 3 * (k * M + j), l = 3 * (k * M + (j ? j - 1 : open ? j : M - 1)), r = 3 * (k * M + (j < M - 1 ? j + 1 : open ? j : 0));
      const part = (c) => share * (moved[i+c] / 2 + (moved[l+c] + moved[r+c]) / 4), x = part(0), z = part(2);
      p[i] += x*cos + z*sin; p[i+1] += part(1); p[i+2] += z*cos - x*sin;
    }
  }

  remember(cos, sin) {
    const { p, drawnAt: bare, moved } = this;
    for (let i = 0; i < p.length; i += 3) { const x = p[i]-bare[i], z = p[i+2]-bare[i+2]; moved[i] = x*cos - z*sin; moved[i+1] = p[i+1]-bare[i+1]; moved[i+2] = x*sin + z*cos; }
  }

  // U pasu látka sedí na trupu. Zvednuté stehno ji od něj nadzvedne, tam ji převezmou prameny vedené přes stehno.
  release() {
    const { M, N, p, hold, surface, scale } = this, free = this.lifted ??= new Float32Array(M * N);
    for (let k = 0; k < N; k++) for (let i = k * M; i < (k + 1) * M; i++) free[i] = hold[k] ? smoothstep(surface.sunk(p[3*i], p[3*i+1], p[3*i+2]) / scale, 0.012, 0.045) : 1;
  }

  // Zavěsí záhyby na prameny. Kde je látka napnutá, záhyby se vyrovnají.
  hang() {
    const { M, N, R, p, grid, fold, loose, hold, lifted, spread } = this, f = new Float64Array(9);
    for (let k = 0; k < N; k++) {
      const most = spread[Math.round(k / (N - 1) * (R - 1))], keep = hold[k];
      for (let i = k * M; i < (k + 1) * M; i++) {
        const s = this.frame(i, f) / loose[i], deep = clamp((most - s) / (most - 1), 0.1, 1.2), a = fold[3*i] * Math.min(deep, s, 1), b = fold[3*i+1] * deep, c = fold[3*i+2];
        for (let e = 0; e < 3; e++) p[3*i+e] = lerp(grid[9*i+e] + a*f[e] + b*f[3+e] + c*f[6+e], p[3*i+e], keep * (1 - lifted[i]));
      }
    }
  }

  thin(cut, target) { return thin(this.segments, this.N, cut, target, this.seated ? 2 : 0); }

  // Bod látky, který patří vrcholu kreslené sítě.
  node(v) { return Math.floor(v / this.line) * this.M + v % this.line % this.M; }

  // Body a hrany sítě, která se opravdu kreslí.
  drawn() {
    const index = this.mesh.geometry.index;
    if (this.seen?.index === index) return this.seen;
    const points = new Set(), edges = new Set(), total = this.p.length / 3;
    for (let t = 0; t < index.count; t += 3) {
      const c = [0, 1, 2].map((e) => this.node(index.getX(t + e)));
      for (let e = 0; e < 3; e++) { const a = c[e], b = c[(e+1) % 3]; points.add(a); edges.add(Math.min(a, b) * total + Math.max(a, b)); }
    }
    return this.seen = { index, points: Uint32Array.from(points), edges: Uint32Array.from([...edges].flatMap((e) => [Math.floor(e / total), e % total])) };
  }

  // Nakonec nohy vytlačí kreslenou síť: její body i prostředky hran.
  clearLegs() {
    const { p, surface, scale } = this, { points, edges } = this.drawn(), { p: s, normal, offset, push } = surface, side = (0.03 * scale) ** 2;
    const { cap } = surface, { lifted } = this;
    const free = this.free ??= new Float32Array(p.length / 3); // volné místo mezi bodem a nohou
    let room = 0;
    // on: bod leží na živůtku a jde s ním. Zůstane jen nad kůží (vrstvy pod ním se tu nekreslí), stáhnout ho smí i opasek.
    const on = (i) => i < this.seated * this.M && (0.002 + 0.004 * Math.floor(i / this.M) / this.seated) * scale;
    const out = (x, y, z, near, on) => {
      if (!on && surface.eject(x, y, z, 0.97)) { x += push[0]; y += push[1]; z += push[2]; } else push.fill(0);
      const k = surface.nearest(x, y, z);
      room = 0.045 * scale;
      if (k >= 0) {
        const a = normal[3*k], b = normal[3*k+1], c = normal[3*k+2], u = x-s[3*k], v = y-s[3*k+1], w = z-s[3*k+2], level = u*a + v*b + w*c, d = level - (on || offset[k] * near), far = u*u + v*v + w*w;
        room = Math.max(0, d);
        if (cap && level > cap[k] && far - level*level < side) { const e = level - Math.max(cap[k], 0.001 * scale); push[0] -= a*e; push[1] -= b*e; push[2] -= c*e; return true; }
        if (d < 0 && far - level*level < side) { push[0] -= a*d; push[1] -= b*d; push[2] -= c*d; return true; }
      }
      return push[0] !== 0 || push[1] !== 0 || push[2] !== 0;
    };
    for (let pass = 0; pass < 2; pass++) {
      // Co je od nohy dál, než kam mohl bod v minulém průchodu uhnout, stačí prohlédnout jednou.
      for (const i of points) if (!pass || free[i] < 0.03 * scale) {
        if (out(p[3*i], p[3*i+1], p[3*i+2], 0.9, on(i))) for (let c = 0; c < 3; c++) p[3*i+c] += push[c];
        free[i] = room;
      }
      for (let e = 0; e < edges.length; e += 2) {
        const i = edges[e], j = edges[e+1], a = 3*i, b = 3*j, x = p[a]-p[b], y = p[a+1]-p[b+1], z = p[a+2]-p[b+2], gap = free[i] + free[j];
        if (gap * gap > x*x + y*y + z*z) continue;
        if (out((p[a]+p[b])/2, (p[a+1]+p[b+1])/2, (p[a+2]+p[b+2])/2, 0.7, on(Math.min(i, j)))) {
          for (let c = 0; c < 3; c++) { p[a+c] += push[c]; p[b+c] += push[c]; }
          free[i] = free[j] = 0;
        }
      }
    }
  }

  // Prochází látkou některá noha? Osa nohy nesmí protnout žádný kreslený trojúhelník.
  pierced() {
    const { p, surface: { cores, at: f } } = this, { index } = this.mesh.geometry;
    const id = (t) => 3 * this.node(index.getX(t));
    for (const [A, B] of cores) {
      const o = 3*A, dx = f[3*B]-f[o], dy = f[3*B+1]-f[o+1], dz = f[3*B+2]-f[o+2];
      const hit = (a, b, c) => { // Möller–Trumbore pro úsečku
        const ux = p[b]-p[a], uy = p[b+1]-p[a+1], uz = p[b+2]-p[a+2], vx = p[c]-p[a], vy = p[c+1]-p[a+1], vz = p[c+2]-p[a+2];
        const px = dy*vz - dz*vy, py = dz*vx - dx*vz, pz = dx*vy - dy*vx, det = ux*px + uy*py + uz*pz;
        if (Math.abs(det) < 1e-12) return false;
        const x = f[o]-p[a], y = f[o+1]-p[a+1], z = f[o+2]-p[a+2], u = (x*px + y*py + z*pz) / det;
        if (u < 0 || u > 1) return false;
        const qx = y*uz - z*uy, qy = z*ux - x*uz, qz = x*uy - y*ux, v = (dx*qx + dy*qy + dz*qz) / det;
        if (v < 0 || u + v > 1) return false;
        const t = (vx*qx + vy*qy + vz*qz) / det;
        return t >= 0 && t <= 1;
      };
      for (let t = 0; t < index.count; t += 3) if (hit(id(t), id(t + 1), id(t + 2))) return true;
    }
    return false;
  }

  // Skinovací matice každého bodu.
  blend(m) {
    const { skinIndex, skinWeight } = this.mesh.geometry.attributes;
    const out = this.frames ?? new Float32Array(16 * this.p.length / 3);
    out.fill(0);
    for (let i = 0; i < this.p.length / 3; i++) {
      const v = this.vertex(i);
      for (let j = 0; j < 4; j++) {
        const w = skinWeight.getComponent(v, j), o = 16 * skinIndex.getComponent(v, j);
        if (w) for (let c = 0; c < 16; c++) out[16*i+c] += w * m[o+c];
      }
    }
    return out;
  }

  // Převod zpět před skinning zachová kostru i při exportu do GLB.
  write(frames) {
    const { mesh, M, N, p } = this, v = new Vector3(), f = new Matrix4(), geometry = mesh.geometry;
    const position = geometry.attributes.position;
    for (let i = 0; i < M * N; i++) {
      v.fromArray(p, 3*i);
      if (frames) v.applyMatrix4(f.fromArray(frames, 16*i).invert());
      v.applyMatrix4(this.invBind);
      const q = this.vertex(i);
      position.setXYZ(q, v.x, v.y, v.z);
      if (!this.open && i % M === 0) position.setXYZ(q + M, v.x, v.y, v.z);
    }
    position.needsUpdate = true;
    geometry.computeVertexNormals();
    if (this.open) return;
    const normal = geometry.attributes.normal, w = new Vector3();
    for (let k = 0; k < N; k++) {
      const a = k * (M + 1), b = a + M;
      v.fromBufferAttribute(normal, a).add(w.fromBufferAttribute(normal, b)).normalize();
      normal.setXYZ(a, v.x, v.y, v.z); normal.setXYZ(b, v.x, v.y, v.z);
    }
  }
}

// Volná látka zůstane vně jiné volné látky pod ní. Bod si najde nejbližší místo spodní sítě (začne na stejném úhlu
// a výšce střihu) a posune se před jeho rovinu.
const LAYER = 0.007; // m, odstup dvou látek
const WIDE = 3;      // sloupců na každou stranu, ze kterých se bere sklon spodní látky; jednotlivé záhyby by bod přehazovaly sem a tam
const SLACK = 0.008; // m, o kolik se smí vrstva posunout od spodní dál, než kde ležela po ušití
const DEEP = 0.06;   // m, hlouběji už bod patří k jinému místu spodní látky
// Na klidovém tvaru se změří, jak blízko si vrstvy jsou: v hlubokém záhybu rovina spodní látky klame a bod by od ní odskočil.
function outside(over, under, scale, rest = null) {
  const gap = LAYER * scale, { M, N, open } = under, p = rest ? over.rest : over.p, s = rest ? under.rest : under.p, first = Math.ceil(under.hidden * (N - 1));
  const pairs = over.pairs ??= new Map();
  let start = pairs.get(under);
  if (!start) {
    const { points } = under, angle = (a) => Math.atan2(a.rest.x, a.rest.z - (over.middleZ ??= middle(over)));
    const turn = Array.from({ length: M }, (_, j) => angle(points[M + j]));
    start = Int32Array.from(over.points, (a) => {
      const w = angle(a);
      let j = 0, k = -1, d = Infinity;
      for (let c = 0; c < M; c++) { const e = Math.abs(Math.atan2(Math.sin(turn[c] - w), Math.cos(turn[c] - w))); if (e < d) { d = e; j = c; } }
      d = Infinity;
      for (let r = 0; r < N; r++) { const e = Math.abs(points[r * M + j].rest.y - a.rest.y); if (e < d) { d = e; k = r; } }
      return d < 0.03 * scale ? k * M + j : -1;
    });
    pairs.set(under, start);
    start.near = new Float32Array(start.length).fill(gap);
    outside(over, under, scale, start.near);
  }
  const far = (i, k) => (p[3*i]-s[3*k])**2 + (p[3*i+1]-s[3*k+1])**2 + (p[3*i+2]-s[3*k+2])**2;
  for (let i = 0; i < start.length; i++) {
    let k = start[i];
    if (k < 0) continue;
    let d = far(i, k);
    for (let walk = 0; walk < 12; walk++) {
      const j = k % M, up = k - M, down = k + M, left = j ? k - 1 : open ? -1 : k + M - 1, right = j < M - 1 ? k + 1 : open ? -1 : k - M + 1, was = k;
      for (const q of [up, down, left, right]) if (q >= 0 && q < M * N) { const e = far(i, q); if (e < d) { d = e; k = q; } }
      if (k === was) break;
    }
    const row = Math.floor(k / M), j = k % M;
    if (row < first) continue;
    const l = 3 * (row * M + (open ? Math.max(0, j - WIDE) : (j + M - WIDE) % M)), r = 3 * (row * M + (open ? Math.min(M - 1, j + WIDE) : (j + WIDE) % M)), t = 3 * (Math.max(0, row - 1) * M + j), b = 3 * (Math.min(N - 1, row + 1) * M + j);
    const ux = s[r]-s[l], uy = s[r+1]-s[l+1], uz = s[r+2]-s[l+2], wx = s[b]-s[t], wy = s[b+1]-s[t+1], wz = s[b+2]-s[t+2];
    let nx = wy*uz - wz*uy, ny = wz*ux - wx*uz, nz = wx*uy - wy*ux;
    const n = Math.sqrt(nx*nx + ny*ny + nz*nz) || 1;
    nx /= n; ny /= n; nz /= n;
    const level = (p[3*i]-s[3*k])*nx + (p[3*i+1]-s[3*k+1])*ny + (p[3*i+2]-s[3*k+2])*nz;
    // Stranou od sítě rovina neplatí.
    if (d - level * level > (0.03 * scale) ** 2) continue;
    if (rest) { rest[i] = clamp(level + SLACK * scale, -DEEP * scale, gap); continue; }
    const push = start.near[i] - level;
    if (push > 0 && push < DEEP * scale) { p[3*i] += nx*push; p[3*i+1] += ny*push; p[3*i+2] += nz*push; }
  }
}
const middle = ({ points }) => { let lo = Infinity, hi = -Infinity; for (const a of points) { lo = Math.min(lo, a.rest.z); hi = Math.max(hi, a.rest.z); } return (lo + hi) / 2; };

// Řidší síť pro kreslení: vynechává celé řady a sloupce nitek, takže se ohýbá stejně dobře v každé póze.
// cut je úplný index bez zakrytých míst, target nejvyšší počet trojúhelníků.
// keep: tolik horních řad zůstane vždy, aby šosy nad okrajem živůtku přesně držely jeho tvar.
export function thin(M, N, cut, target, keep = 0) {
  const count = cut.count / 3;
  if (count <= target) return cut;
  const row = M + 1, seen = new Set();
  for (let t = 0; t < cut.count; t += 3) {
    const c = [cut.getX(t), cut.getX(t+1), cut.getX(t+2)];
    seen.add(Math.min(...c.map((v) => Math.floor(v / row))) * M + Math.min(...c.map((v) => v % row)));
  }
  const steps = [[1, 2], [2, 2], [2, 3], [4, 3], [4, 4]].filter(([a]) => M % a === 0);
  let out = [];
  for (const [a, b] of steps) {
    const rest = Math.max(2, Math.round((N - 1 - keep) / b)), lines = keep + rest;
    const at = Array.from({ length: lines + 1 }, (_, k) => (k < keep ? k : keep + Math.round((k - keep) / rest * (N - 1 - keep))));
    out = [];
    for (let k = 0; k < lines; k++) for (let j = 0; j < M; j += a) {
      let visible = false;
      for (let r = at[k]; r < at[k+1] && !visible; r++) for (let c = j; c < j + a; c++) if (seen.has(r * M + c)) { visible = true; break; }
      if (!visible) continue;
      const A = at[k] * row + j, B = at[k+1] * row + j;
      out.push(A, B, A + a, A + a, B, B + a);
    }
    if (out.length / 3 <= target) break;
  }
  return new BufferAttribute(Uint32Array.from(out), 1);
}
