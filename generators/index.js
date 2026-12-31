// Náhodné generátory. Postavu skládá character.js, který volá generátory jednotlivých částí:
//
//   character.js  celá postava
//   ├─ body.js           tělo a věk
//   ├─ face.js           obličej
//   ├─ drawing.js        kresba obličeje pro styl 2D
//   ├─ hair.js           účes, vousy a obočí
//   ├─ body-colors.js    barvy těla: kůže, oči, rty, oční stíny, pihy
//   ├─ hair-colors.js    barva vlasů
//   ├─ clothes.js        oblečení (barvy bere z clothes-colors.js)
//   └─ behavior.js       chování
//
// randomX vylosuje část úplně novou, completeX doplní jen to, co o ní neříká popis.
// Pomůcky: random.js (náhoda), words.js (význam slov), blend.js (míchání předloh z portraits.js).
export { completeCharacter, randomCharacter, randomDescription } from './character.js';
export { randomBody } from './body.js';
export { randomFace } from './face.js';
export { keepDrawing, randomDrawing } from './drawing.js';
export { randomHair } from './hair.js';
export { randomBodyColors, randomMakeup } from './body-colors.js';
export { randomHairColor } from './hair-colors.js';
export { randomArmor, randomExtras, randomGroup, randomOutfit, randomUnderwear } from './clothes.js';
export { recolorOutfit } from './clothes-colors.js';
export { randomBehavior } from './behavior.js';
export { PORTRAITS_MENU, portraitCharacter } from './blend.js';
export { newSeed } from './random.js';
