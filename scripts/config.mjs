// Puts the public names of the shared account host and of the GitHub sign-in into a build.
//   FIREBASE_API_KEY and FIREBASE_PROJECT_ID   from Firebase, Project settings, Your apps
//   GITHUB_CLIENT_ID                           from GitHub, Developer settings, OAuth Apps
import { readFileSync, writeFileSync } from 'node:fs';
const { FIREBASE_API_KEY: apiKey, FIREBASE_PROJECT_ID: projectId, GITHUB_CLIENT_ID: githubClient } = process.env;
if (!!apiKey !== !!projectId) throw new Error('FIREBASE_API_KEY and FIREBASE_PROJECT_ID belong together.');
if (projectId && !/^[a-z0-9-]{4,40}$/.test(projectId)) throw new Error('FIREBASE_PROJECT_ID is not the ID of a project.');
const file = new URL('../core/src/config.js', import.meta.url), text = readFileSync(file, 'utf8');
writeFileSync(file, text.replace(/export default .*/s, `export default ${JSON.stringify({ firebase: apiKey ? { apiKey, projectId } : null, githubClient: githubClient ?? '' })};\n`));
console.log(`Shared host: ${projectId ?? 'not set'}. GitHub code sign-in: ${githubClient ? 'set' : 'not set'}.`);
