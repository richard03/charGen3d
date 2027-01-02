// Model postavy bez oblečení: tvar těla a obličeje, vlasy, kostra, barvy, chování, slovní popis a JSON. Ostatní soubory jsou vnitřní.

// 3D model
export { Body, createBodyLoader } from './src/body/body.js';
export { Rig } from './src/skeleton/rig.js';
export { EYE_MARK, KEY_LIGHT } from './src/face/eyes.js';
export { inked } from './src/face/skin.js';
export { HAIR_MARK } from './src/hair/material.js';

// Vlastnosti postavy
export { COLOR_PARAMS, HAIR_PARAMS, PARAMS, SCAR_PARAMS, SHAPE_RANGES } from './src/body/shape.js';
export { AUTOMATIC, ageOf, appearance, yearsOf } from './src/body/age.js';
export { FACE, FACE_KEYS, FACE_TRIAL } from './src/face/face.js';
export { DRAWING, drawingPart, DRAWN_MARK, SOFT_MARK } from './src/face/drawn.js'; // kresba obličeje pro styl 2D, doplněk pro personWith
export { BROWS, GROOM_MENU, NO_BEARD, NO_HAIR, carryGroom, emptyGroom, groomFor, hasBeard } from './src/hair/styles.js';
export { COLOR_MENU, DEFAULT_COLORS, DEFAULT_HAIR, NATURAL_SHADOW, naturalLips, paintedColors } from './src/colors.js';

// Chování a ovládání: Brain hýbe kostrou (Rig) podle příkazů, nálady a povahy. Popis a JSON postavy ho čtou, jen když
// se přidá jako doplněk: personWith([behaviorPart]).
export { Brain } from './src/behavior/brain.js';
export { parseCommand } from './src/behavior/commands.js';
export { JOINT_GROUPS, POSES } from './src/behavior/poses.js';
export { BEHAVIOR, DEFAULT_BEHAVIOR, behaviorIn, behaviorPart, behaviorWords, lame, loadBehavior } from './src/behavior/behavior.js';

// Popis a JSON
export { personWith } from './src/text/person.js';
export { HIDDEN, describe, difference, readDescription, tagColor, tagSex } from './src/text/describe.js';
export { loadConfig, loadText, saveConfig, saveText } from './src/text/studio.js';
export { newCharacter } from './src/text/read.js';
export { PICK_MENU, PICK_TAGS, pick, pickLabel, picked } from './src/text/menu.js';
export { GROOM_ROWS } from './src/text/numbers.js';

// Pro moduly, které na postavu něco přidávají (oblečení)
export { correctiveShader } from './src/body/correct.js';
export { Loose } from './src/body/loose.js';
export { breathe } from './src/face/life.js';
export { SkinSource } from './src/body/skinSource.js';

// Pro náhodné generátory (složka generators): slova z nabídek a jejich význam
export { SHAPE_MENU } from './src/body/adjectives.js';
export { ladder } from './src/text/describe.js';
export { applyOps, readOps } from './src/text/read.js';
export { sexIn } from './src/text/sex.js';

// Typy pro JSDoc
/** @typedef {import('./src/types.js').Sex} Sex */
/** @typedef {import('./src/types.js').Shape} Shape */
/** @typedef {import('./src/types.js').HairStyle} HairStyle */
/** @typedef {import('./src/types.js').BeardStyle} BeardStyle */
/** @typedef {import('./src/types.js').BrowStyle} BrowStyle */
/** @typedef {import('./src/types.js').Groom} Groom */
/** @typedef {import('./src/types.js').Colors} Colors */
/** @typedef {import('./src/types.js').Drawing} Drawing */
/** @typedef {import('./src/types.js').Behavior} Behavior */
/** @typedef {import('./src/types.js').Character} Character */
/** @typedef {import('./src/types.js').Op} Op */
/** @typedef {import('./src/types.js').Description} Description */
/** @typedef {import('./src/types.js').Extra} Extra */
/** @typedef {import('./src/types.js').ExtraText} ExtraText */
/** @typedef {import('./src/types.js').Invalid} Invalid */
/** @typedef {import('./src/types.js').ParamRow} ParamRow */
/** @typedef {import('./src/types.js').MenuRow} MenuRow */
/** @typedef {import('./src/types.js').Pose} Pose */
/** @typedef {import('./src/types.js').Task} Task */
/** @typedef {import('./src/types.js').BodyTarget} BodyTarget */
/** @typedef {import('./src/types.js').HairCover} HairCover */
/** @typedef {import('./src/types.js').Attachment} Attachment */
