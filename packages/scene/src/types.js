// Typy, na které odkazuje JSDoc. Za běhu se nic z toho nepoužívá, kontroluje je `npm run typecheck`.

/**
 * Vzhled postavy. Aplikace k němu může přidat další klíče, scéna je nechá být.
 * @typedef {{ sex: import('@chargen/character').Sex, character: import('@chargen/character').Character }} Look
 */

/**
 * Místo na podlaze: metry od středu, yaw je natočení v radiánech (0 = čelem k výchozímu pohledu).
 * @typedef {{ x: number, z: number, yaw: number }} Place
 */

/**
 * Postava zapsaná v JSON scény. Bez pozice jsou x a z null a místo jí najde scéna.
 * @typedef {{ name: string, look: Look } & Place} SceneEntry
 */

/**
 * Postava na scéně.
 * @typedef {object} Person
 * @property {string} name
 * @property {Look} look
 * @property {?import('@chargen/character').Body} body model, null do načtení
 * @property {import('@chargen/character').Brain} brain
 * @property {number} build pořadí načítání modelu, starší načtení se zahodí
 */

/**
 * Čtení a zápis jedné postavy, třeba z personWith.
 * @typedef {object} LookFormat
 * @property {(text: string) => Look} loadConfig
 * @property {(sex: import('@chargen/character').Sex, character: import('@chargen/character').Character) => string} saveConfig
 */

/**
 * Změna po úpravě JSON scény: from je index původní postavy (−1 u nové), moved nové místo, changed jiný vzhled.
 * @typedef {{ entry: SceneEntry, from: number, moved: boolean, changed: boolean }} SceneChange
 */

export {};
