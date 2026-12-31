// Where the app's own tools keep their files: inside the profile folder. The main process sets it.
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
export const dataDir = () => resolve(process.env.MS_DATA ?? join(homedir(), '.material-storage'));
