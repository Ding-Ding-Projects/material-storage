// Puts the public names of the shared account host and of the GitHub sign-in into a build.
//   FIREBASE_API_KEY and FIREBASE_PROJECT_ID   from Firebase, Project settings, Your apps
//   GITHUB_CLIENT_ID                           from GitHub, Developer settings, OAuth Apps
//   GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET  from Google, a client of the kind "Desktop app". Google says that this
//                                              kind of secret is not one: every copy of the app holds it.
import { readFileSync, writeFileSync } from 'node:fs';
const { FIREBASE_API_KEY: apiKey, FIREBASE_PROJECT_ID: projectId, GITHUB_CLIENT_ID: githubClient, GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret } = process.env;
if (!!clientId !== !!clientSecret) throw new Error('GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET belong together.');
if (clientId && !/^[\w-]+\.apps\.googleusercontent\.com$/.test(clientId)) throw new Error('GOOGLE_CLIENT_ID is not the ID of a client.');
if (!!apiKey !== !!projectId) throw new Error('FIREBASE_API_KEY and FIREBASE_PROJECT_ID belong together.');
if (projectId && !/^[a-z0-9-]{4,40}$/.test(projectId)) throw new Error('FIREBASE_PROJECT_ID is not the ID of a project.');
const file = new URL('../core/src/config.js', import.meta.url), text = readFileSync(file, 'utf8');
writeFileSync(file, text.replace(/export default .*/s, `export default ${JSON.stringify({ firebase: apiKey ? { apiKey, projectId } : null, githubClient: githubClient ?? '', google: clientId ? { clientId, clientSecret } : null })};\n`));
console.log(`Shared host: ${projectId ?? 'not set'}. GitHub code sign-in: ${githubClient ? 'set' : 'not set'}. Google sign-in: ${clientId ? 'set' : 'not set'}.`);
