// Model postavy bez oblečení: tvar těla a obličeje, vlasy, kostra, barvy, chování, slovní popis a JSON. Ostatní soubory jsou vnitřní.

// 3D model
export { Body, createBodyLoader } from './src/body/body.js';
export { createSimplifier } from './src/simplifier.js';
export { Rig } from './src/skeleton/rig.js';
export { KEY_LIGHT } from './src/face/eyes.js';

// Vlastnosti postavy
export { COLOR_PARAMS, HAIR_PARAMS, PARAMS, SHAPE_RANGES } from './src/body/shape.js';
export { AUTOMATIC, ageOf, appearance, yearsOf } from './src/body/age.js';
export { FACE, FACE_KEYS, FACE_TRIAL } from './src/face/face.js';
export { GROOM_MENU, carryGroom, emptyGroom, groomFor, hasBeard } from './src/hair/styles.js';
export { COLOR_MENU, DEFAULT_COLORS, DEFAULT_HAIR, NATURAL_SHADOW, naturalLips, paintedColors } from './src/colors.js';

// Chování a ovládání: Brain hýbe kostrou (Rig) podle příkazů, nálady a povahy. Popis a JSON postavy ho čtou, jen když
// se přidá jako doplněk: personWith([behaviorPart]).
export { Brain } from './src/behavior/brain.js';
export { parseCommand } from './src/behavior/commands.js';
export { JOINT_GROUPS, POSES } from './src/behavior/poses.js';
export { BEHAVIOR, DEFAULT_BEHAVIOR, behaviorIn, behaviorPart, behaviorWords, lame, loadBehavior, randomBehavior } from './src/behavior/behavior.js';

// Popis, JSON a náhodné postavy
export { personWith } from './src/text/person.js';
export { HIDDEN, describe, difference, readDescription, tagColor, tagSex } from './src/text/describe.js';
export { generate, individualize, loadConfig, loadText, newSeed, randomDescription, randomFace, saveConfig, saveText } from './src/text/studio.js';
export { newCharacter } from './src/text/read.js';
export { PICK_MENU, PICK_TAGS, pick, pickLabel, picked } from './src/text/menu.js';
export { GROOM_ROWS } from './src/text/numbers.js';
export { normalize } from './src/grades.js';

// Pro moduly, které na postavu něco přidávají (oblečení, pohyb)
export { trunkCapsules } from './src/skeleton/contacts.js';
export { correctiveShader } from './src/body/correct.js';
export { breathe } from './src/face/life.js';
export { SkinSource } from './src/source.js';
export { bent, latest, reduceCover, swapIndex } from './src/cover.js';
export { countRegions } from './src/triangles.js';
