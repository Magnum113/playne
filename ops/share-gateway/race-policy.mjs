import { createHash } from 'node:crypto';

// The public page runs only this exact, fixed continuation. The target is a
// server-built playne.ru game URL, independent of referrer and query string.
export const continueRace = 'location.replace(document.getElementById("play").href)';
const hash = createHash('sha256').update(continueRace).digest('base64');
export const racePagePolicy = `default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
