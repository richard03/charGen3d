// Náhodné chování: nálada, chůze, držení těla a zvyky.
import { BEHAVIOR } from '@chargen/character';
import { choose } from './random.js';

// Pravděpodobnost, že vlastnost nebude výchozí. Výraznější rysy jsou vzácnější, potíže s chůzí má jen jeden člověk z 25.
const ODDS = { mood: 0.6, style: 0.5, pace: 0.5, trouble: 0.04, leg: 0.5, posture: 0.5, arms: 0.6, restlessness: 0.6, activity: 0.7 };

export function randomBehavior(random = Math.random) {
  return Object.fromEntries(Object.entries(BEHAVIOR).map(([key, { values }]) => {
    const [first, ...rest] = Object.keys(values);
    return [key, random() < ODDS[key] ? choose(rest, random) : first];
  }));
}
