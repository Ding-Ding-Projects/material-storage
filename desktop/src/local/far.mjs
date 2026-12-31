// Another computer whose Docker is reached over SSH, with the person's own keys. Nothing is ever asked
// for: a question for a password or about an unknown computer would wait for ever.
export const HOST = /^[a-z_][a-z0-9_.-]{0,31}@[a-z0-9](?:[a-z0-9.-]{0,250}[a-z0-9])?(?::\d{2,5})?$/i;
/** What Docker's own program is told so that it means that computer. */
export const thereArgs = (where) => (where ? ['-H', `ssh://${where}`] : []);
export const sshEnv = (where) => (where ? { SSH_ASKPASS: '', SSH_ASKPASS_REQUIRE: 'never' } : {});
/** The name of the computer alone, without who signs in and without the port. */
export const nameOf = (where) => where.replace(/^.*@|:\d+$/g, '');
/** What SSH said, in words that help. */
export function sshWhy(where, said) {
  if (/host key verification failed|authenticity of host/i.test(said)) return `This computer does not know ${where} yet. Run ssh ${where.replace(/:(\d+)$/, ' -p $1')} once in a terminal and compare its fingerprint, then try again.`;
  if (/permission denied/i.test(said)) return `${where} did not let this computer in. Your own SSH keys are used, and a password is never asked for.`;
  if (/could not resolve|timed out|no route|connection refused/i.test(said)) return `${where} could not be reached.`;
  if (/command not found|executable file not found/i.test(said)) return `Docker is not installed on ${where}.`;
  return '';
}
