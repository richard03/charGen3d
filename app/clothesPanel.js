// Karta Oblečení v obou panelech. Vlevo jsou u kusů pojmenované odstíny a střihy, vpravo libovolná barva.
import { GARMENTS, WEARABLE, colorWord, dressGroup, groupOf, linen, piece, underwear } from '@chargen/clothes';
import { randomGroup } from '@chargen/generators';

const $ = (s) => document.querySelector(s);

// get() → { sex, outfit } upravované postavy. change(outfit) použije úpravu jednoho kusu, replace(outfit) celý nový oděv.
// Vrátí { controls: ovládací prvky jednotlivých kusů, sync: srovná panel s postavou }.
export function createClothesPanel({ get, change, replace }) {
  const controls = [];
  // update dostane současný kus (nebo undefined) a vrátí nový, null = svléknout. together: ovin se mění se spodky.
  const wearChange = (item, update, together = false) => {
    const { sex, outfit } = get();
    const current = new Map(outfit.map(g => [g.item, g]));
    const before = current.get(item);
    const next = update(before);
    if (together && item === 'braies' && sex === 'female') {
      if (!next) current.delete('bandeau');
      else if (!current.has('bandeau') || !before || before.color !== next.color) {
        current.set('bandeau', piece('bandeau', next.color));
      }
    }
    if (next && GARMENTS[item].head) for (const k of current.keys()) if (GARMENTS[k].head) current.delete(k);
    if (next) current.set(item, next);
    else current.delete(item);
    change(Object.keys(GARMENTS).filter(k => current.has(k)).map(k => current.get(k)));
  };
  for (const item of WEARABLE) {
    const spec = GARMENTS[item];
    // Druh oblečení: nadpis se zaškrtávátkem „nosí“, pod ním vlastnosti (barva, délka, šířka…).
    const group = document.createElement('fieldset');
    group.className = 'pickset garmentset';
    const legend = document.createElement('legend');
    legend.innerHTML = `<label><input type="checkbox"> ${item === 'braies' ? 'Spodní prádlo' : spec.label}</label>`;
    const wear = legend.querySelector('input');
    group.append(legend);
    const selects = {};
    const row = (key, label, options) => {
      const line = document.createElement('label');
      line.className = 'pick';
      const select = document.createElement('select');
      select.append(...options);
      line.append(Object.assign(document.createElement('span'), { textContent: label }), select);
      group.append(line);
      selects[key] = select;
      select.addEventListener('change', () => wearChange(item, (g) => g && select.value !== 'custom' ? { ...g, [key]: select.value, ...(key === 'motif' && g.trim === 'none' && { trim: 'medium' }), ...(key === 'trim' && select.value === 'none' && { motif: 'braid' }) } : g, true)); // vzor lemu bez lemu by nic neudělal
    };
    const custom = new Option('vlastní odstín', 'custom');
    custom.disabled = true;
    row('color', 'Barva', [...linen.map((entry) => {
      const option = new Option(colorWord(item, entry), entry[0]);
      option.style.setProperty('--c', entry[0]);
      return option;
    }), custom]);
    for (const [key, option] of Object.entries(spec.options)) {
      row(key, option.label, Object.entries(option.values).map(([value, [words, , , label]]) => new Option(label ?? words, value)));
    }
    wear.addEventListener('change', () => wearChange(item, (g) => wear.checked ? g ?? piece(item) : null, true));
    const tab = { under: 'Under', over: 'Over', armor: 'Armor', extra: 'Extra' }[groupOf(item)];
    if (item !== 'bandeau') $(`#pane${tab}`).append(group);

    // Vpravo: zaškrtávátko „nosí“ a libovolná barva.
    const detail = Object.assign(document.createElement('div'), { className: 'garment' });
    detail.innerHTML = `<label><input type="checkbox"> ${spec.label}</label><input type="color" aria-label="Barva – ${spec.label}">`;
    const [toggle, dye] = detail.querySelectorAll('input');
    $(`#detail${tab}`).append(detail);
    toggle.addEventListener('change', () => wearChange(item, (g) => toggle.checked ? { ...(g ?? piece(item)), color: dye.value } : null));
    dye.addEventListener('input', () => wearChange(item, (g) => g && { ...g, color: dye.value }));
    controls.push({ item, group, wear, selects, toggle, dye });
  }
  // Každá skupina oblečení jde vylosovat znovu (jen v levém panelu), nebo svléknout; ostatní skupiny zůstanou.
  for (const pane of /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('[data-group]'))) {
    const left = !!pane.closest('#words');
    const group = /** @type {import('@chargen/clothes').ClothesGroup} */ (pane.dataset.group);
    const actions = Object.assign(document.createElement('div'), { className: 'seg' });
    const button = (label, title, onclick) => actions.append(Object.assign(document.createElement('button'), { type: 'button', textContent: label, title, onclick }));
    if (left) button('Náhodně generovat', 'Nové kusy této skupiny; ostatní oblečení zůstane', () => {
      const { sex, outfit } = get();
      replace(dressGroup(outfit, group, randomGroup(sex, group, Math.random, outfit)));
    });
    button('Odstranit', 'Svléknout tuto skupinu', () => replace(dressGroup(get().outfit, group, [])));
    pane.prepend(actions);
  }
  for (const button of /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('[data-dress]'))) {
    button.onclick = () => replace(button.dataset.dress === 'none' ? [] : underwear(get().sex));
  }
  function sync() {
    const { sex, outfit } = get();
    for (const { item, group, wear, selects, toggle, dye } of controls) {
      const garment = outfit.find(g => g.item === item);
      const band = item === 'braies' && outfit.find(g => g.item === 'bandeau');
      const shown = garment ?? piece(item);
      toggle.checked = !!garment;
      wear.checked = !!garment || !!band;
      wear.indeterminate = item === 'braies' && sex === 'female' && !!band !== !!garment;
      toggle.closest('.garment').hidden = item === 'bandeau' && sex !== 'female' && !garment;
      group.classList.toggle('off', !garment);
      for (const [key, select] of Object.entries(selects)) {
        select.disabled = !garment;
        select.value = key === 'color' ? shown.color.toLowerCase() : shown[key];
        if (select.selectedIndex < 0) select.value = 'custom';
      }
      dye.disabled = !garment;
      dye.value = shown.color;
    }
  }
  return { controls, sync };
}
