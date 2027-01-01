// What this build knows from the start. None of it is secret: a Firebase web key and an OAuth client id
// only say which project is meant. They are filled in from the settings of the repository when a release
// is built (scripts/config.mjs). Without them the app offers this device and own hosts, and a token.
export default { firebase: null, githubClient: '', google: null, telegram: null };
