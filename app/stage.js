import { createWorld } from '@chargen/scene';

// Záložka Scéna: seznam postav, jmenovky, pole s JSON, příkazy a dialog kolem 3D scény.
// format, createCharacter, createPainter: viz createWorld. newLook vrátí vzhled nové postavy,
// people jsou postavy [{ name, look }], které na scéně stojí od začátku.
// onSelect dostane vybranou postavu nebo null, onAdd postavu právě přidanou dialogem, onLoad postavu s novým modelem.
export function createStage(view, { format, createCharacter, createPainter, newLook, people = [], onSelect, onAdd, onLoad }) {
  const $ = (selector) => view.querySelector(selector);
  const list = $('#stageCharacters');
  const labels = $('#stageLabels');
  const command = $('#stageCommand');
  const commandText = $('#stageCommandText');
  const files = $('#personFiles');
  const reply = $('#stageReply');
  // Stejná tlačítka příkazů jako na záložce Postava.
  command.querySelector('.chips').append(.../** @type {Element} */ (document.querySelector('#command .chips').cloneNode(true)).children);
  const tabs = [...view.querySelectorAll('.stage-panel > [role=tablist] > button')];
  for (const tab of tabs) tab.addEventListener('click', () => {
    for (const t of tabs) {
      t.setAttribute('aria-selected', String(t === tab));
      $(`#${t.getAttribute('aria-controls')}`).hidden = t !== tab;
    }
  });
  const rows = new Map(); // postava → { button, remove, label, item }

  const world = createWorld($('#stageCanvas'), {
    format,
    createCharacter,
    createPainter,
    isActive: () => !view.hidden,
    onAdd(person) {
      const button = Object.assign(document.createElement('button'), { type: 'button' });
      const label = Object.assign(document.createElement('span'), { className: 'stage-label' });
      const item = document.createElement('li');
      const remove = Object.assign(document.createElement('button'), { type: 'button', className: 'stage-remove', textContent: '×' });
      remove.addEventListener('click', () => removePerson(person));
      button.addEventListener('click', () => world.select(person));
      item.append(button, remove);
      list.append(item);
      labels.append(label);
      rows.set(person, { button, remove, label, item });
      showName(person);
      showEmpty();
    },
    onRemove(person) {
      const { item, label } = rows.get(person);
      item.remove();
      label.remove();
      rows.delete(person);
      showEmpty();
    },
    onSelect(person) {
      for (const [character, { button, label }] of rows) {
        button.setAttribute('aria-pressed', character === person);
        label.classList.toggle('selected', character === person);
      }
      command.hidden = files.hidden = !person;
      files.querySelector('legend').textContent = person ? `Postava ${person.name}` : '';
      commandText.placeholder = person ? `Příkaz pro postavu ${person.name}, např. 3 kroky a pak mávni` : '';
      commandText.setAttribute('aria-label', `Příkaz pro postavu ${person?.name ?? ''}`);
      commandText.value = '';
      reply.textContent = '';
      onSelect(person);
    },
    onLoad(person, error) {
      $('#stageStatus').textContent = error ? `Model postavy ${person.name} se nepodařilo načíst.` : '';
      onLoad(person);
    },
    onFrame(now) {
      if (now - sceneSynced > 500) followScene(now);
      for (const [person, { label }] of rows) {
        const point = world.above(person);
        label.hidden = !point;
        if (!point) continue;
        label.style.left = `${point.x}px`;
        label.style.top = `${point.y}px`;
      }
    },
  });

  function showName(person) {
    const { button, remove, label } = rows.get(person);
    button.textContent = label.textContent = person.name;
    remove.title = `Odebrat postavu ${person.name}`;
    remove.setAttribute('aria-label', remove.title);
  }

  function removePerson(person) {
    if (!rows.has(person)) return; // mezitím ji odebrala úprava JSON
    const { item } = rows.get(person);
    const next = (item.nextElementSibling ?? item.previousElementSibling)?.querySelector('.stage-remove') ?? addButton;
    world.remove(person);
    syncScene();
    next.focus();
  }

  function showEmpty() {
    list.hidden = !rows.size;
    $('#stageEmpty').hidden = rows.size > 0;
  }

  // --- scéna v JSON ---
  // Pole ukazuje aktuální stav včetně chůze. Dokud do něj uživatel píše nebo je v něm chyba, nepřepisuje se.
  const field = $('#sceneConfig');
  const fieldStatus = $('#sceneConfigStatus');
  let shown = '';
  let sceneSynced = 0;
  /** @type {any} */
  let sceneTimer = 0;
  function tellScene(error) {
    field.setAttribute('aria-invalid', !!error);
    fieldStatus.textContent = error;
    fieldStatus.hidden = !error;
  }
  function syncScene() {
    clearTimeout(sceneTimer);
    const text = world.text();
    if (field.value !== text) {
      const { scrollTop, scrollLeft } = field;
      field.value = text;
      Object.assign(field, { scrollTop, scrollLeft });
    }
    shown = text;
    tellScene('');
  }
  function followScene(now) {
    sceneSynced = now;
    if (document.activeElement !== field && field.value === shown) syncScene();
  }
  // Vrátí true, když je text platná scéna.
  function applyScene() {
    clearTimeout(sceneTimer);
    if (field.value === shown) {
      tellScene('');
      return true;
    }
    try {
      world.apply(field.value, shown);
      // Jména i pořadí se mohly změnit.
      for (const person of world.characters) {
        showName(person);
        list.append(rows.get(person).item);
      }
      if (world.selected) world.select(world.selected);
      shown = field.value;
      tellScene('');
      return true;
    } catch (error) {
      tellScene(error instanceof SyntaxError ? 'JSON má neplatnou syntaxi, scéna se zatím nezměnila.' : error.message);
      return false;
    }
  }
  field.addEventListener('input', () => {
    clearTimeout(sceneTimer);
    sceneTimer = setTimeout(applyScene, 500);
  });
  field.addEventListener('blur', () => { if (applyScene()) syncScene(); });
  $('#copyScene').addEventListener('click', async ({ currentTarget: button }) => {
    try {
      await navigator.clipboard.writeText(field.value);
      button.textContent = 'Zkopírováno';
    } catch {
      field.select();
      button.textContent = 'Označeno, zkopírujte Ctrl+C';
    }
    setTimeout(() => { button.textContent = 'Kopírovat'; }, 1500);
  });

  // --- přidání postavy ---
  const dialog = $('#characterDialog');
  const form = $('#characterImport');
  const importStatus = $('#importStatus');
  const addButton = $('#addCharacter');
  addButton.addEventListener('click', () => {
    form.reset();
    importStatus.textContent = '';
    dialog.showModal();
  });
  $('#cancelImport').addEventListener('click', () => dialog.close());
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const input = form.elements.namedItem('name');
    const name = input.value.trim();
    const problem = !name ? 'Zadejte jméno postavy.' : world.characters.some((c) => c.name === name) ? 'Postava s tímto jménem už na scéně je.' : '';
    const point = problem ? null : world.spawnPoint();
    if (!point) {
      importStatus.textContent = problem || 'Na scéně se nepodařilo najít volné místo. Posuňte některou postavu a zkuste to znovu.';
      input.focus();
      return;
    }
    const person = world.add(name, newLook(), { ...point, yaw: 0 });
    syncScene();
    world.select(person);
    dialog.close();
    onAdd(person);
  });

  function send(text) {
    if (!world.selected || !text.trim()) return false;
    const { tasks, unknown } = world.command(text);
    const messages = [];
    if (tasks) messages.push(`${world.selected.name} rozumí.`);
    if (unknown.length) messages.push(`Neznám příkaz „${unknown.join('“, „')}“.`);
    reply.textContent = messages.join(' ') || 'Zadejte příkaz, třeba „mávni“.';
    return tasks > 0 && !unknown.length;
  }
  command.addEventListener('submit', (event) => {
    event.preventDefault();
    if (send(commandText.value)) commandText.value = '';
    else commandText.select();
  });
  command.addEventListener('click', (event) => {
    if (event.target.dataset.say) send(event.target.dataset.say);
  });

  // Řada čelem ke kameře, každý druhý stojí o krok vpředu.
  people.forEach(({ name, look }, i) => world.add(name, look, { x: (i - (people.length - 1) / 2) * 1.5, z: i % 2, yaw: 0 }));
  addButton.disabled = false;
  syncScene();

  return {
    get selected() { return world.selected; },
    get bodies() { return world.characters.map(({ body }) => body).filter(Boolean); },
    rebuild: world.rebuild,
    // Vzhled upravený na záložce Postava nebo Hlava.
    update(person, look) {
      if (!world.characters.includes(person)) return;
      world.setLook(person, look);
      syncScene();
    },
  };
}
