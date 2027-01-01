# Moduly

Aplikace se skládá ze šesti částí. Pět je samostatných balíčků, které jde použít i v jiném projektu, šestá je aplikace sama.

| Modul | Obsah | Potřebuje |
|---|---|---|
| `@chargen/common` | Společné funkce, které za běhu potřebuje víc modulů a které o postavě nic nevědí: zjednodušování sítí na daný počet trojúhelníků, text bez diakritiky, textura povrchu pleti a látek | – |
| `@chargen/character` | 3D model postavy bez oblečení (tělo, obličej, vlasy, kostra), pohyb, příkazy, nálada a povaha, pózy, slovní popis, JSON, barvy postavy, export GLB, soubory modelů | common |
| `@chargen/clothes` | Šatník, střihy, simulace látky, barvy a materiály oblečení, jeho popis a JSON | character, common |
| `@chargen/scene` | 3D scéna s postavami, výběr a chůze klikáním, popis scény v JSON | character |
| `@chargen/generators` | Náhodné generátory: celá postava, tělo, obličej, kresba obličeje, vlasy, barvy, líčení, oblečení, chování. Leží mimo `packages/`, ve složce `generators/` | character, clothes |
| `app/` | Uživatelské rozhraní: panely, historie, ukládání souborů, ruční pózování, kreslený styl | všechny |

Každý balíček má veřejné rozhraní v `index.js`, ostatní soubory jsou vnitřní. Hranice hlídá `node tests/modules.mjs`.

Složka `character/tools` obsahuje skripty pro Python a Blender, kterými se vyrábějí soubory v `character/src/body/models` (kostra, váhy, rozsahy kloubů). Za běhu se nepoužívají, rozsahy kloubů jsou uložené přímo v modelech.

### Uspořádání modulu postavy

```
character/
  index.js       ← veřejné rozhraní
  export.js      ← export do GLB, načítá se zvlášť
  tools/         ← výroba modelů v Blenderu
  src/
    body/        ← celý model (body.js), tvar těla, věk, měkké tkáně a soubory modelů (models/)
    face/        ← obličej, oči, kůže, mimika
    hair/        ← vlasy, vousy a obočí
    skeleton/    ← kostra a klouby (rig.js), dotyky paží s tělem
    behavior/    ← pohyb, příkazy, nálada, pózy
    text/        ← slovní popis, JSON
    colors.js    ← barvy postavy
```

Do `common` patří jen to, co potřebuje víc modulů a co o postavě nic neví. Kód závislý na těle nebo kostře zůstává v `character`.

## Použití v jiném projektu

Zkopírujte potřebné složky z `packages/`, případně i složku `generators/` (vždy s moduly, na kterých závisí), do složky `packages/` nového projektu a přidejte je do jeho `package.json`:

```json
{
  "workspaces": ["packages/*"],
  "dependencies": { "@chargen/character": "0.1.0", "@chargen/common": "0.1.0", "three": "^0.187.0" }
}
```

Moduly jsou zdrojové soubory ES a počítají se sestavením přes Vite. Kvůli odkazům na modely a worker (`new URL(…, import.meta.url)`) musí jiný nástroj umět totéž. Balíčky nejsou v registru npm.

### Samotná postava

```js
import { createBodyLoader, readDescription } from '@chargen/character';
import { completeCharacter, newSeed } from '@chargen/generators';

const bodies = createBodyLoader();
const { sex, character, ops } = readDescription('Vysoká žena. Zelené oči.', 'female');
const body = await bodies.load(sex);
body.setLook(completeCharacter(character, sex, ops, newSeed())); // doplní, co text neříká
scene.add(body.root);
// v každém snímku
body.update(dt);
```

`saveConfig` a `loadConfig` převádějí postavu na JSON a zpět. Soubor s oblečením a chováním přečte i postava bez doplňků, jen je vynechá.

### Náhodné generátory

```js
import { randomBody, randomBodyColors, randomCharacter, randomFace, randomHair, randomHairColor } from '@chargen/generators';

randomCharacter('female');   // { text, seed, character }: celá postava i s oblečením a chováním a její krátký popis
randomBody('female');        // parametry těla
randomFace('female', shape); // shape s novým obličejem
randomHair('female');        // { groom, shape }: účes, vousy a obočí
randomBodyColors('female');  // { colors, shape }: kůže, oči, líčení a pihy
randomHairColor('female', '#e0b090'); // barva vlasů, která jde k pleti
```

Jako poslední parametr bere každý generátor funkci `random` (výchozí je `Math.random`); s vlastní funkcí jde výsledek zopakovat.

Postavu skládá `character.js`, který volá generátory částí. Každá část umí dvě věci: `randomX` ji vylosuje celou znovu, `completeX` jen doplní, co o ní neříká popis. Náhodná postava vzniká z krátkého náhodného popisu a doplní se stejně jako postava z napsaného textu.

| Soubor | Co losuje | Generátory |
|---|---|---|
| `character.js` | celá postava | `randomCharacter`, `completeCharacter`, `randomDescription` (krátký popis) |
| `body.js` | tělo a věk | `randomBody` |
| `face.js` | obličej | `randomFace` |
| `drawing.js` | kresba obličeje pro styl 2D | `randomDrawing`, `keepDrawing` |
| `hair.js` | účes, vousy, obočí | `randomHair` |
| `clothes.js` | oblečení | `randomOutfit`, `randomUnderwear`, `randomArmor`, `randomExtras`, `randomGroup` |
| `behavior.js` | chování | `randomBehavior` |
| `body-colors.js` | barvy těla: kůže, oči, líčení, pihy | `randomBodyColors`, `randomMakeup` |
| `hair-colors.js` | barva vlasů | `randomHairColor` |
| `clothes-colors.js` | barvy oblečení | `recolorOutfit` |

Pomůcky: `random.js` (výběry, váhy a seed), `words.js` (význam slov), `blend.js` (míchání kreslených předloh z `portraits.js`).

### S oblečením a chováním

```js
import { createSimplifier } from '@chargen/common';
import { Brain, behaviorPart, createBodyLoader, parseCommand, personWith } from '@chargen/character';
import { addWardrobe, hairCover, headCover, outfitPart, tuckShader } from '@chargen/clothes';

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

`createWorld(canvas, { format: person, createCharacter })` vytvoří scénu na zadaném plátně. `createCharacter(look)` vrátí slib modelu postavy, tedy totéž co ukázka výš. `world.text()` vrátí scénu v JSON a `world.apply(text)` ji podle JSON upraví. Vlastní styl kreslení se předá jako `createPainter`, viz komentář v `scene/src/world.js`.

Simulace vlasů a volné látky má ve scéně společný časový rozpočet 8 ms na snímek (`scene/src/pace.js`). Dokud se do něj všechno vejde, počítá se v každém snímku. Jinak se řidčeji počítají vlasy a postavy, které jsou daleko nebo mimo záběr; vybraná postava má přednost. Mezi výpočty tvar plynule přechází (`Loose` v `character/src/body/loose.js`). Doplněk se do rozpočtu zapojí vlastností `loose`.

## Doplněk postavy

Oblečení a chování jsou doplňky, které se k postavě přidávají přes `personWith`. Vlastní doplněk (třeba zbraně) je objekt s klíčem a funkcemi pro čtení a zápis, jejich popis je v `character/src/text/person.js`. Vlastní sítě na postavě se připojují do `body.attachments`.
