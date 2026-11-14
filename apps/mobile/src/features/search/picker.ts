/**
 * Hands the people chosen on the Search screen back to whoever opened it (the squad invite sheet).
 * Search runs on its own route, so the opener registers a callback here before navigating.
 */
type Handler = (handles: string[]) => void;

let handler: Handler | null = null;
let preselected: string[] = [];

export function pickPeople(onDone: Handler, selected: string[] = []) {
  handler = onDone;
  preselected = selected;
}

export const takePreselected = () => preselected;

export function finishPicking(handles: string[]) {
  handler?.(handles);
  handler = null;
  preselected = [];
}
