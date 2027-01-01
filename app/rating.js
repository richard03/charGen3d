// Hodnocení postavy hvězdičkami. Ukládá ho vývojový server do složky hodnocení (tools/ratings), v sestavené aplikaci
// proto není. Má sloužit k ladění náhodných generátorů, takže si ke každé postavě pamatuje, jak vznikla.
const STARS = [1, 2, 3, 4, 5];
const countWord = (n) => (n === 1 ? 'hvězdička' : n < 5 ? 'hvězdičky' : 'hvězdiček');

// current: { name, config } právě vybrané postavy, nebo null. settle promítne rozepsané úpravy, view popíše, co je vidět.
export function createRating(root, { current, settle, view, say }) {
  const ratings = new Map(); // JSON postavy → počet hvězdiček, od spuštění aplikace
  // JSON postavy → { generators, seed, text }. Klíčem je celá postava, takže po ruční úpravě původ přestane platit
  // a po kroku zpět platí znovu. Generátory jsou v pořadí použití; je-li první „character“, je náhodné všechno.
  const origins = new Map();
  const keyOf = (config) => JSON.stringify(config);
  const buttons = STARS.map((n) => {
    const button = Object.assign(document.createElement('button'), { type: 'button', textContent: '★', title: `Ohodnotit postavu: ${n} ${countWord(n)}` });
    button.setAttribute('aria-label', `${n} ${countWord(n)}`);
    button.addEventListener('click', () => rate(n));
    return button;
  });
  root.replaceChildren(...buttons);
  root.hidden = false;
  let saving = false;

  function sync() {
    const who = current();
    const stars = who ? ratings.get(keyOf(who.config)) ?? 0 : 0;
    buttons.forEach((button, i) => {
      button.disabled = !who;
      button.classList.toggle('lit', i < stars);
      button.setAttribute('aria-pressed', String(i + 1 === stars));
    });
  }

  async function rate(stars) {
    if (saving) return;
    saving = true;
    try {
      settle();
      const who = current();
      if (!who) return;
      const key = keyOf(who.config);
      const res = await fetch('/api/rating', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stars, ...who, origin: origins.get(key) ?? null, view: view() }),
      });
      const answer = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(answer.error ?? `HTTP ${res.status}`);
      ratings.set(key, stars);
      say(`${who.name || 'Postava'}: ${stars} ${countWord(stars)}, uloženo.`);
    } catch (error) {
      say(`Hodnocení se neuložilo: ${error.message}`);
    } finally {
      saving = false;
      sync();
    }
  }

  return {
    sync,
    // Celá náhodná postava, třeba z úvodní scény.
    made(config, { seed, text }) { origins.set(keyOf(config), { generators: ['character'], seed, text }); },
    // Spustí náhodný generátor a zapíše, že postavu změnil. Opakovaný generátor svůj minulý výsledek nahradil.
    track(generator, run) {
      const before = origins.get(keyOf(current()?.config));
      const made = run();
      const { config } = current();
      if (made) this.made(config, made);
      else origins.set(keyOf(config), { ...before, generators: [...(before?.generators ?? []).filter((name) => name !== generator), generator] });
      sync();
    },
  };
}
