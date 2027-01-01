// Whether a document saves itself after a pause. Kept on this computer.
const AUTO = 'material-storage.docs.autosave.v1';
export const autosave = (): boolean => { try { return localStorage.getItem(AUTO) !== 'off'; } catch { return true; } };
export const setAutosave = (on: boolean): void => { try { localStorage.setItem(AUTO, on ? 'on' : 'off'); } catch { /* no storage */ } };
