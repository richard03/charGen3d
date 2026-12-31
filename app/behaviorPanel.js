// Karta Chování v levém panelu: každý rys je jeden výběr.
import { BEHAVIOR, lame } from '@chargen/character';

// get() → chování upravované postavy, change(behavior) ho nahradí. Vrátí { sync }: srovná panel s postavou.
export function createBehaviorPanel({ get, change }) {
  const rows = [];
  for (const group of new Set(Object.values(BEHAVIOR).map((row) => row.group))) {
    const set = Object.assign(document.createElement('fieldset'), { className: 'pickset' });
    set.append(Object.assign(document.createElement('legend'), { textContent: group }));
    for (const [key, row] of Object.entries(BEHAVIOR)) {
      if (row.group !== group) continue;
      const line = Object.assign(document.createElement('label'), { className: 'pick' });
      const select = document.createElement('select');
      select.append(...Object.entries(row.values).map(([value, [text]]) => new Option(text, value)));
      select.addEventListener('change', () => {
        change({ ...get(), [key]: select.value });
      });
      line.append(Object.assign(document.createElement('span'), { textContent: row.label }), select);
      set.append(line);
      rows.push({ key, line, select });
    }
    document.querySelector('#paneBehavior').append(set);
  }
  function sync() {
    const behavior = get();
    for (const { key, line, select } of rows) {
      select.value = behavior[key];
      if (key === 'leg') line.hidden = !lame(behavior);
    }
  }
  return { sync };
}
