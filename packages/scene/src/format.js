// Popis scény v JSON. Zatím obsahuje jen postavy, každou s místem na podlaze (metry od středu), natočením
// (stupně, 0 = čelem k výchozímu pohledu) a úplnou konfigurací vzhledu ve stejném tvaru jako na záložce Postava.
/** Strana čtvercové podlahy (m). */
export const SIDE = 18;
/** Nejdál od středu, kam postava smí (m). */
export const WALK_LIMIT = SIDE / 2 - 0.6;
/** Nejdelší jméno postavy. */
export const NAME_LENGTH = 60;

const rounded = (v, scale) => Math.round(v * scale) / scale || 0; // || 0 odstraní zápornou nulu
const degrees = (yaw) => {
  const angle = rounded(yaw * 180 / Math.PI, 1) % 360;
  return angle > 180 ? angle - 360 : angle <= -180 ? angle + 360 : angle;
};

/**
 * Čtení a zápis scény. Scéna tak nemusí vědět, z čeho se postava skládá.
 * @param {import('./types.js').LookFormat} person čte a zapisuje jednu postavu, viz personWith z balíčku character
 */
export function sceneFormat({ loadConfig, saveConfig }) {
  /**
   * Zapíše scénu jako JSON.
   * @param {import('./types.js').SceneEntry[]} people
   * @returns {string}
   */
  function saveScene(people) {
    return JSON.stringify({
      version: 1,
      characters: people.map(({ name, x, z, yaw, look }) => ({
        name,
        position: { x: rounded(x, 100), z: rounded(z, 100) },
        rotation: degrees(yaw),
        config: JSON.parse(saveConfig(look.sex, look.character)),
      })),
    }, null, 2);
  }

  /**
   * Přečte scénu z JSON. Neplatná vyhodí chybu. Postavě bez pozice zůstane x a z null: místo jí najde scéna.
   * @param {string} text
   * @returns {import('./types.js').SceneEntry[]}
   */
  function loadScene(text) {
    const invalid = (where) => { throw new Error(`Neplatná scéna: ${where}.`); };
    const data = JSON.parse(text);
    if (!data || typeof data !== 'object' || !Array.isArray(data.characters)) invalid('chybí seznam characters');
    if (data.version != null && data.version !== 1) invalid('version');
    const names = new Set();
    return data.characters.map((entry, i) => {
      const at = `characters[${i}]`;
      if (!entry || typeof entry !== 'object') invalid(at);
      const name = typeof entry.name === 'string' ? entry.name.trim() : '';
      if (!name || name.length > NAME_LENGTH) invalid(`${at}.name`);
      if (names.has(name)) invalid(`jméno „${name}“ je ve scéně dvakrát`);
      names.add(name);
      const { position = null, rotation = 0 } = entry;
      if (position !== null) for (const key of ['x', 'z']) {
        if (!Number.isFinite(position[key]) || Math.abs(position[key]) > WALK_LIMIT) invalid(`${at}.position.${key}`);
      }
      if (!Number.isFinite(rotation)) invalid(`${at}.rotation`);
      if (!entry.config) invalid(`${at}.config`);
      let look;
      try {
        look = loadConfig(JSON.stringify(entry.config));
      } catch (error) { throw new Error(`${name}: ${error.message}`); }
      return { name, x: position?.x ?? null, z: position?.z ?? null, yaw: rotation * Math.PI / 180, look };
    });
  }

  /**
   * Vypadají i chovají se stejně?
   * @param {import('./types.js').Look} a
   * @param {import('./types.js').Look} b
   * @returns {boolean}
   */
  const sameLook = (a, b) => saveConfig(a.sex, a.character) === saveConfig(b.sex, b.character);

  /**
   * Stejný model: postavy se liší nejvýš chováním.
   * @param {import('./types.js').Look} a
   * @param {import('./types.js').Look} b
   * @returns {boolean}
   */
  const sameModel = (a, b) => {
    const body = (/** @type {import('./types.js').Look} */ { sex, character: { behavior, ...rest } }) => ({ sex, character: rest });
    return sameLook(body(a), body(b));
  };

  /**
   * Porovná upravenou scénu s tou, která byla v poli. Postava se pozná podle jména, přejmenovaná podle pořadí.
   * Pozice se tak vrací jen u té, které ji někdo opravdu přepsal; ostatní mezitím mohly popojít.
   * @param {import('./types.js').SceneEntry[]} before
   * @param {import('./types.js').SceneEntry[]} after
   * @returns {import('./types.js').SceneChange[]}
   */
  function compareScenes(before, after) {
    const kept = new Set(after.map((e) => e.name));
    return after.map((entry, i) => {
      let from = before.findIndex((e) => e.name === entry.name);
      if (from < 0 && before[i] && !kept.has(before[i].name)) from = i;
      const old = before[from];
      return {
        entry,
        from,
        moved: !old || (entry.x !== null && (old.x !== entry.x || old.z !== entry.z)) || old.yaw !== entry.yaw,
        changed: !old || !sameLook(old.look, entry.look),
      };
    });
  }

  return { saveScene, loadScene, sameLook, sameModel, compareScenes };
}
