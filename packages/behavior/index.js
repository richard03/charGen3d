// Chování a ovládání postavy: Brain hýbe kostrou (Rig z @chargen/character) podle příkazů, nálady a povahy.
export { Brain } from './src/brain.js';
export { parseCommand } from './src/commands.js';
export { JOINT_GROUPS, POSES } from './src/poses.js';
export { BEHAVIOR, DEFAULT_BEHAVIOR, behaviorIn, behaviorPart, behaviorWords, lame, loadBehavior, randomBehavior } from './src/behavior.js';
