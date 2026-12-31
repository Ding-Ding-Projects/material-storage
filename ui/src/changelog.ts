// What changed, with the commit that made each change. A test checks every commit exists.
export type ChangeKind = 'added' | 'changed' | 'fixed' | 'security';
export interface Change { kind: ChangeKind; text: string; sha?: string }
export interface Release { version: string; date: string; items: Change[] }

export const REPOSITORY = 'https://github.com/Ding-Ding-Projects/material-storage';

export const CHANGELOG: Release[] = [
  { version: '0.1.0', date: '2026-12-31', items: [
    { kind: 'added', text: 'Files are locked, squeezed and cut on this device, and come back from any of their places.', sha: 'd6ae014dbd82b304914c40395653015646831be5' },
    { kind: 'added', text: 'Accounts at a shared host, at a host of your own, or on this device alone, with a recovery key.', sha: 'f7af651a1c2db6bc35368dabfcbc242f184370ce' },
    { kind: 'added', text: 'GitHub, Docker Hub, folders and own hosts as storage places.', sha: '9de761b81bf1dedfac4fb0fba67266d189a95699' },
    { kind: 'added', text: 'Exports in 11 formats and links that open one file.', sha: '4e99fc4e7017c41549521b3ba78ed6bf64d2d27a' },
    { kind: 'added', text: 'The app for Windows and Linux: explorer, viewer, search, and your files as a drive.', sha: '250e54b10d78f9e5671c193ac8e6764b674dbf46' },
  ] },
];
