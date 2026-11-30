// The building models the realm is built from. The finished set lives in public/env/build (listed in buildKit.json);
// a model not in it falls back to the older one in public/env.
import DONE from './buildKit.json';

const done = new Set(DONE as string[]);
/** The file for one model: from the building set when it has one. */
export const kitUrl = (name: string) => (done.has(name) ? `/env/build/${name}.glb` : `/env/${name}.glb`);
/** Whether this model comes from the building set (those bring their own textures). */
export const inBuildSet = (name: string) => done.has(name);
