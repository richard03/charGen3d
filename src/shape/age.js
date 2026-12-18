// Věk postavy. Parametr age je jako ostatní v rozsahu −1 až 1: 0 = 30 let, −1 = 18 let, 1 = 80 let.
// Podle věku se nastaví vrásky (v shaderu kůže) a drobné změny obličeje (face.js).
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

// Věk, který nabízí panel a používá popis („45 let“). Výchozích 30 let se nezmiňuje.
export const AGES = [20, 45, 60, 75];
export const yearsOf = (age = 0) => Math.round(age < 0 ? 30 + 12 * age : 30 + 50 * age);
export const ageOf = (years) => Math.round(clamp(years < 30 ? (years - 30) / 12 : (years - 30) / 50, -1, 1) * 100) / 100;
// Hloubka vrásek 0–1: od 30 let přibývá, v 75 letech je plná.
export const wrinkleDepth = (age = 0) => clamp((30 + 50 * age - 30) / 45, 0, 1);
// Jak moc obličej stárne (0–1, od 35 let) a jak moc je mladistvý (0–1, pod 25 let).
export const oldness = (age = 0) => clamp((30 + 50 * age - 35) / 40, 0, 1);
export const youth = (age = 0) => clamp(-age * 12 / 7 - 5 / 7, 0, 1);
