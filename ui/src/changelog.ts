// What changed, with the commit that made each change. A test checks every commit exists.
export type ChangeKind = 'added' | 'changed' | 'fixed' | 'security';
export interface Change { kind: ChangeKind; text: string; sha?: string }
export interface Release { version: string; date: string; items: Change[] }

export const REPOSITORY = 'https://github.com/Ding-Ding-Projects/material-storage';

export const CHANGELOG: Release[] = [
  { version: '0.1.0', date: '2026-12-31', items: [
    { kind: 'added', text: 'Files are locked, squeezed and cut on this device, and come back from any of their places.', sha: 'd6ae014' },
    { kind: 'added', text: 'Accounts at a shared host, at a host of your own, or on this device alone, with a recovery key.', sha: 'f7af651' },
    { kind: 'added', text: 'GitHub, Docker Hub, folders and own hosts as storage places.', sha: '9de761b' },
    { kind: 'added', text: 'Exports in 11 formats and links that open one file.', sha: '4e99fc4' },
  ] },
];
