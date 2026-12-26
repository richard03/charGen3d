# Moduly

Aplikace se skládá z pěti částí. Čtyři jsou samostatné balíčky, které jde použít i v jiném projektu, pátá je aplikace sama.

| Modul | Obsah | Potřebuje |
|---|---|---|
| `@chargen/character` | 3D model postavy bez oblečení (tělo, obličej, vlasy, kostra), slovní popis, JSON, barvy postavy, export GLB, soubory modelů | – |
| `@chargen/clothes` | Šatník, střihy, simulace látky, barvy a materiály oblečení, jeho popis a JSON | character |
| `@chargen/behavior` | Pohyb postavy, příkazy, nálada a povaha, pózy, popis a JSON chování | character |
| `@chargen/scene` | 3D scéna s postavami, výběr a chůze klikáním, popis scény v JSON | behavior |
| `app/` | Uživatelské rozhraní: panely, historie, ukládání souborů, ruční pózování, kreslený styl | všechny |

Každý balíček má veřejné rozhraní v `index.js`, ostatní soubory jsou vnitřní. Hranice hlídá `node tools/test_modules.mjs`.

Složka `character/tools` obsahuje skripty pro Python a Blender, kterými se vyrábějí soubory v `character/models` (kostra, váhy, rozsahy kloubů). Za běhu se nepoužívají, rozsahy kloubů jsou uložené přímo v modelech.

## Použití v jiném projektu

Zkopírujte potřebné složky z `packages/` (i s moduly, na kterých závisí) do složky `packages/` nového projektu a přidejte je do jeho `package.json`:

```json
{
  "workspaces": ["packages/*"],
  "dependencies": { "@chargen/character": "0.1.0", "three": "^0.187.0" }
}
```

Moduly jsou zdrojové soubory ES a počítají se sestavením přes Vite. Kvůli odkazům na modely a worker (`new URL(…, import.meta.url)`) musí jiný nástroj umět totéž. Balíčky nejsou v registru npm.

### Samotná postava

```js
import { createBodyLoader, individualize, newSeed, readDescription } from '@chargen/character';

const bodies = createBodyLoader();
const { sex, character, ops } = readDescription('Vysoká žena. Zelené oči.', 'female');
const body = await bodies.load(sex);
body.setLook(individualize(character, sex, ops, newSeed())); // doplní, co text neříká
scene.add(body.root);
// v každém snímku
body.update(dt);
```

`saveConfig` a `loadConfig` převádějí postavu na JSON a zpět. Soubor s oblečením a chováním přečte i samotný modul postavy, jen je vynechá.

### S oblečením a chováním

```js
import { createBodyLoader, createSimplifier, personWith } from '@chargen/character';
import { addWardrobe, hairCover, headCover, outfitPart, tuckShader } from '@chargen/clothes';
import { Brain, behaviorPart, parseCommand } from '@chargen/behavior';

const person = personWith([outfitPart, behaviorPart]); // popis a JSON včetně doplňků
const { sex, character } = person.loadText('Muž. Kalhoty a boty. Kulhá.');

const bodies = createBodyLoader({ simplify: createSimplifier(), patchSkin: tuckShader });
const body = addWardrobe(await bodies.load(sex));
body.setLook(character, hairCover(body.shape, headCover(character.outfit)));
body.wardrobe.update(character.outfit);

const brain = new Brain();
brain.setBehavior(character.behavior);
brain.setRig(body.rig);
brain.command(parseCommand('mávni').orders.flatMap((order) => order.tasks));
// v každém snímku
brain.update(dt);
body.update(dt, { mind: brain, face: brain.face });
```

### Celá scéna

`createWorld(canvas, { format: person, createCharacter })` vytvoří scénu na zadaném plátně. `createCharacter(look)` vrátí slib modelu postavy, tedy totéž co ukázka výš. `world.text()` vrátí scénu v JSON a `world.apply(text)` ji podle JSON upraví.

## Doplněk postavy

Oblečení a chování jsou doplňky, které se k postavě přidávají přes `personWith`. Vlastní doplněk (třeba zbraně) je objekt s klíčem a funkcemi pro čtení a zápis, jejich popis je v `character/src/text/person.js`. Vlastní sítě na postavě se připojují do `body.attachments`.
