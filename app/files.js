// Stažení souboru a historie kroků zpět, nezávislé na tom, co se ukládá.
export function download(data, name, type) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([data], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

export function historyOf(initial, restore, back, forward) {
  const entries = [structuredClone(initial)];
  let cursor = 0;
  const sync = () => {
    if (back) back.disabled = cursor === 0;
    if (forward) forward.disabled = cursor === entries.length - 1;
  };
  const go = (step) => {
    if (!entries[cursor + step]) return;
    cursor += step;
    restore(structuredClone(entries[cursor]));
    sync();
  };
  if (back) back.onclick = () => go(-1);
  if (forward) forward.onclick = () => go(1);
  sync();
  // Tlačítka nejsou povinná: krok zpět a vpřed nabízí i vrácená funkce (back, forward).
  return Object.assign((state) => {
    if (JSON.stringify(entries[cursor]) === JSON.stringify(state)) return;
    entries.splice(cursor + 1, Infinity, structuredClone(state));
    if (entries.length > 80) entries.shift();
    cursor = entries.length - 1;
    sync();
  }, { back: () => go(-1), forward: () => go(1) });
}
