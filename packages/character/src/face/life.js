import { Box3, MathUtils, Vector2, Vector3, Vector4 } from 'three';

export class FaceMotion {
  constructor() {
    this.gaze = { value: new Vector2() };
    // Nálada ve tváři: zvednutí obočí, zvednutí jeho vnitřních konců, stažení k sobě, vytřeštění očí.
    this.mood = { value: new Vector4(0, 0, 0, 0) };
    this.droop = 0;
    this.weary = { value: 0 }; // únava kolem očí 0–1, bez mrkání
    this.motion = { value: new Vector4(0, 0, 0, 0) };
    this.lidCenters = { value: [new Vector3(), new Vector3()] };
    this.lidScale = { value: new Vector2() };
    this.fixation = new Vector2();
    this.driftIn = 0;
    this.target = new Vector2();
    this.blinkIn = 2;
    this.lookIn = 0;
    this.attention = 0;
    this.glow = 1; // jak silný je úsměv právě teď
    this.glowIn = 3;
  }

  // Mrkání musí sledovat skutečnou polohu obou očí i u asymetrické tváře.
  fitLids(shape) {
    const { params, metrics, byName, meshes, skin } = shape;
    for (const data of meshes) {
      if (data === skin) continue;
      const center = this.lidCenters.value[data.position0[0] > 0 ? 1 : 0];
      new Box3().setFromBufferAttribute(data.position).getCenter(center);
    }
    const scale = metrics.size * byName.get('head').plan.uniform;
    this.lidScale.value.set(scale * (1 + params.eyeSize * 0.2), scale * params.eyeTilt * 0.2);
  }

  // expression: číslo (úsměv −1…1), nebo výraz z modulu chování (manners.js): { smile, brow, inner, pinch, droop, wide, dart }.
  update(dt, brain, manual, expression) {
    const { smile = 0, brow = 0, inner = 0, pinch = 0, droop = 0, wide = 0, dart = 0 } = typeof expression === 'number' ? { smile: expression } : expression;
    const m = this.motion.value;
    if (manual) {
      this.gaze.value.set(0, 0);
      this.mood.value.set(brow, inner, pinch, wide);
      m.set(droop, smile, 0, 0);
      this.weary.value = MathUtils.smoothstep(droop, 0.08, 0.36);
      return;
    }
    dt = Math.min(dt, 0.05);
    this.attention -= dt;
    this.lookIn -= dt;
    if (this.lookIn <= 0 && this.attention <= 0) {
      this.lookIn = (0.45 + Math.random() * 2.5) * (1 - 0.65 * dart);
      this.target.set(MathUtils.randFloatSpread(0.18 + 0.16 * dart), MathUtils.randFloatSpread(0.09));
    }
    // Drobné korekce při fixaci pohledu. Sledování kurzoru má přednost.
    this.driftIn -= dt;
    if (this.attention > 0) this.fixation.copy(this.target);
    else if (this.driftIn <= 0 || this.fixation.distanceToSquared(this.target) > 0.0001) {
      this.driftIn = 0.16 + Math.random() * 0.32;
      this.fixation.set(this.target.x + MathUtils.randFloatSpread(0.012), this.target.y + MathUtils.randFloatSpread(0.007));
    }
    this.gaze.value.lerp(this.fixation, 1 - Math.exp(-32 * dt));
    this.blinkIn -= dt;
    const t = -this.blinkIn;
    m.x = MathUtils.smoothstep(t, 0, 0.075) * (1 - MathUtils.smoothstep(t, 0.095, 0.23));
    if (t > 0.23) this.blinkIn = 2.2 + Math.random() * 4;
    // Unavená víčka zůstávají zčásti přivřená i mezi mrknutími.
    this.droop = MathUtils.damp(this.droop, droop, 7, dt);
    m.x += (1 - m.x) * this.droop;
    this.weary.value = MathUtils.smoothstep(this.droop, 0.08, 0.36);
    // Úsměv z dobré nálady není ztuhlý: chvíli jen hraje v koutcích, pak se zase rozzáří. Výraz zvolený číslem drží.
    this.glowIn -= dt;
    if (this.glowIn <= 0) {
      this.glowIn = 2.5 + Math.random() * 5;
      this.glow = MathUtils.randFloat(0.75, 1);
    }
    const alive = typeof expression === 'object' && smile > 0;
    m.y = MathUtils.damp(m.y, alive ? smile * this.glow : smile, alive ? 2.5 : 7, dt);
    const feel = this.mood.value;
    feel.set(.../** @type {[number, number, number, number]} */ ([brow, inner, pinch, wide].map((v, i) => MathUtils.damp(feel.getComponent(i), v, 7, dt))));
    m.z = (1 - Math.cos(brain.breath * 2 * Math.PI)) * 0.5;
    m.w = m.z * Math.min(1, brain.effort);
  }

  follow(x, y) {
    this.attention = 2;
    this.lookIn = 0;
    this.target.set(x * 0.28, y * 0.17);
  }
}

/**
 * Část vertex shaderu s dýcháním.
 * Klidové souřadnice udrží masky na obličeji i po změně pózy.
 */
export const breathe = `
  float chest = (1.0-smoothstep(0.06,0.19,abs(vHead.y+0.31))) * (1.0-smoothstep(0.10,0.18,abs(vHead.x)));
  transformed.z += chest * smoothstep(0.005, 0.05, vHead.z) * motion.z * 0.003;
`;

export const animateSkin = `
  vec3 localEye = vec3(abs(vHead.x), vHead.yz) - eyeAt.xyz;
  float lidWeight = 1.0 - smoothstep(0.014, 0.024, length(localEye));
  float glad = max(0.0, motion.y) * (1.0 + 0.07 * sign(vHead.x)); // úsměv není na obou stranách úplně stejný
  float sour = max(0.0, -motion.y);
  // Při úsměvu tvář nadzvedne spodní víčko.
  float squint = min(glad, 1.3) * mix(0.18, 0.68, smoothstep(0.001, -0.004, localEye.y));
  float closeBy = max(motion.x, squint) * lidWeight * smoothstep(-0.002, 0.005, localEye.z);
  float arc = max(0.0, 1.0 - localEye.x*localEye.x / 0.00022);
  float shutY = -0.0018 * arc + 0.00055 * smoothstep(-0.011,0.012,localEye.x);
  // V klidu horní víčko překrývá okraj duhovky, při mrknutí sjíždí po rohovce.
  float rest = 0.13 * (1.0 - 1.9 * mood.w) * smoothstep(-0.002, 0.004, localEye.y) * arc * lidWeight * smoothstep(0.0,0.006,localEye.z);
  float newY = mix(localEye.y, shutY, rest + (1.0 - rest) * closeBy);
  lidTravel = newY - localEye.y;
  vec3 center = lidCenters[vHead.x > 0.0 ? 1 : 0];
  float travel = rest * (shutY - localEye.y) * lidScale.x;
  float seamY = center.y + shutY * lidScale.x + localEye.x * lidScale.y;
  transformed.y += mix(travel, seamY - transformed.y, closeBy);
  float depth = sqrt(max(0.0, dot(localEye.yz,localEye.yz) - newY*newY));
  transformed.z += mix(rest * (depth - localEye.z + 0.0011) * lidScale.x,
                       center.z + (depth + 0.0011) * lidScale.x - transformed.z, closeBy);
  vec2 mouth = vec2(abs(vHead.x), vHead.y - eyeAt.y - lipShape.x);
  float front = smoothstep(0.005, 0.05, vHead.z);
  // Ústa se prohnou celá: nejvíc koutky, střed zůstává, do tváře se pohyb vytrácí. Úsměv je táhne i do stran
  // a dozadu podél zubů, rty se napnou a ztenčí. Lícní sval se zvedne a vyklene.
  float along = mouth.x / lipShape.y;
  float level = mouth.y / (mouth.y > 0.0 ? 0.021 : 0.016);
  float near = front * exp(-level*level);
  // Úsměv: plochý střed a oblouk, který stoupá čím dál víc až za koutek. Kdyby vrcholil v koutku, linka by se tam zlomila dolů.
  float bend = near * along*along * exp(1.0 - along*along);
  float arch = near * pow(along, 2.2) * (1.0 - smoothstep(1.05, 2.0, along));
  float spread = near * along * exp(0.5 - 0.5*along*along);
  float lips = front * exp(-mouth.y*mouth.y / 0.00012) * exp(-along*along);
  vec2 apple = (vec2(mouth.x, localEye.y) - vec2(0.039, -0.031)) / vec2(0.017, 0.014);
  float cheek = front * exp(-dot(apple, apple));
  transformed.y += arch * glad * 0.0056 - bend * sour * 0.0034 + cheek * glad * 0.0026
                 - lips * mouth.y * ((mouth.y > 0.0 ? 0.34 : 0.14) * glad + 0.1 * sour) + lips * sour * 0.0007
                 - front * motion.w * 0.002 * exp(-abs(mouth.y+0.006)*80.0);
  transformed.x += sign(vHead.x) * (spread * (glad * 0.0058 - sour * 0.0006) + cheek * glad * 0.0008);
  transformed.z += cheek * glad * 0.0022 - bend * glad * 0.0024;
  // Obočí: zvedá se celé, jeho vnitřní konce zvlášť (smutek nahoru, vztek dolů) a stahuje se k sobě.
  float browUp = localEye.y - 0.021;
  float browAt = front * exp(-browUp*browUp / (browUp < 0.0 ? 0.00005 : 0.00018)) * (1.0 - smoothstep(0.024, 0.036, abs(localEye.x)));
  float browIn = 1.0 - smoothstep(-0.02, 0.008, localEye.x);
  transformed.y += browAt * (mood.x * 0.0045 + mood.y * browIn * 0.005);
  transformed.x -= browAt * sign(vHead.x) * mood.z * browIn * 0.0022 * smoothstep(0.002, 0.012, abs(vHead.x));
  ${breathe}
`;
