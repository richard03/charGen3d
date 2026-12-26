import { DEFAULT_COLORS } from '../color/colors.js';
import { FACE_PARAMS } from '../face/face.js';
import { emptyGroom, groomFor } from '../hair/styles.js';
import { PARAMS } from '../shape/shape.js';

const VERSION = 1;
const shapeKeys = [...PARAMS, ...FACE_PARAMS].map(([key]) => key);
const choices = {
  comb: ['side', 'forward', 'back', 'up'],
  part: ['none', 'left', 'right', 'center'],
  tie: ['none', 'ponytail', 'low', 'twintails', 'bun', 'braid', 'braids'],
  crown: ['full', 'receding', 'balding', 'tonsure', 'mohawk'],
  tip: ['none', 'curled'],
};
const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const hex = (value) => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);
const between = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;

function invalid() {
  throw new Error('Soubor neobsahuje platný export postavy z generátoru.');
}

function readFields(input, defaults, valid) {
  if (!record(input)) invalid();
  return Object.fromEntries(Object.entries(defaults).map(([key, fallback]) => {
    if (!Object.hasOwn(input, key)) return [key, fallback];
    if (!valid(input[key], key, fallback)) invalid();
    return [key, input[key]];
  }));
}

export function readCharacterFile(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Soubor nemá platný formát JSON.');
  }
  if (!record(data) || data.version !== VERSION || !['male', 'female'].includes(data.sex)
    || !record(data.shape) || !record(data.groom)) invalid();

  const { sex } = data;
  const shape = {};
  for (const key of shapeKeys) {
    if (!Object.hasOwn(data.shape, key)) continue;
    if (!between(data.shape[key], -1, 1)) invalid();
    shape[key] = data.shape[key];
  }

  const groom = emptyGroom();
  for (const part of ['hair', 'beard', 'brow']) {
    groom[part] = readFields(data.groom[part], groom[part], (value, key, fallback) => {
      if (typeof fallback === 'number') return between(value, 0, 1);
      if (typeof fallback === 'boolean') return typeof value === 'boolean';
      return choices[key].includes(value);
    });
  }
  if (!hex(data.groom.color)) invalid();
  groom.color = data.groom.color;

  const colors = readFields(data.colors, DEFAULT_COLORS, (value, key, fallback) => (
    key === 'shadowStrength' ? between(value, 0, 100) : hex(value) || (value === null && fallback === null)
  ));
  return { sex, shape, groom: groomFor(sex, groom), colors };
}

export function characterFile(sex, { shape, groom, colors }) {
  return JSON.stringify({ version: VERSION, sex, shape, groom, colors }, null, 2);
}
