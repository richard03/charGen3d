// Náhodné chování: nálada, chůze, držení těla a zvyky.
import { BEHAVIOR } from '@chargen/character';
import { choose } from './random.js';

// Pravděpodobnost, že vlastnost nebude výchozí. Výraznější rysy jsou vzácnější, potíže s chůzí má jen jeden člověk z 25.
const ODDS = { style: 0.5, pace: 0.5, trouble: 0.04, leg: 0.5, posture: 0.5, arms: 0.6, restlessness: 0.6, activity: 0.7 };
// Co se nelosuje, jde nastavit jen ručně nebo popisem: bezdůvodně se nikdo neplíží.
const NEVER = ['sneaky'];
// Nálada v procentech: většina lidí je neutrální nebo veselá, smutek a strach jsou výjimečné.
const MOODS = { neutral: 50, happy: 32, tired: 7, angry: 6, sad: 3, scared: 2 };
const mood = (random) => {
  let left = random() * Object.values(MOODS).reduce((a, b) => a + b);
  return Object.keys(MOODS).find((key) => (left -= MOODS[key]) < 0);
};

export function randomBehavior(random = Math.random) {
  return Object.fromEntries(Object.entries(BEHAVIOR).map(([key, { values }]) => {
    if (key === 'mood') return [key, mood(random)];
    const [first, ...rest] = Object.keys(values).filter((value) => !NEVER.includes(value));
    return [key, random() < ODDS[key] ? choose(rest, random) : first];
  }));
}
