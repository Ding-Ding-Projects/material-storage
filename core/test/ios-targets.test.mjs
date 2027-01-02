// The two iPhone projects stay the same app, and the check that says so really notices when they do not.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { found, FREE, PAID, problems } from '../../scripts/check-ios-targets.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url)), file = (p) => readFileSync(join(root, p), 'utf8').replace(/\r\n/g, '\n');
const SHARED = 'phone/ios/App/App/CapacitorView.swift', ENT = 'phone/ios/TestFlight/Files/Files.entitlements';

test('both iPhone apps are made from the same files and settings', () => assert.deepEqual(problems(file), []));

test('every kind of difference is noticed', () => {
  const change = (path, from, to) => problems((p) => { const t = file(p); if (p !== path) return t; assert.ok(t.includes(from), from); return t.replace(from, to); });
  for (const [path, from, to, says] of [
    [FREE, '504EC3081FED79650016851F /* AppDelegate.swift in Sources */,', '', /Only the TestFlight app has .*AppDelegate/],
    [PAID, /\t+F11E5A\w+ \/\* config.xml in Resources \*\/,/.exec(file(PAID))[0], '', /Only the free app has .*config\.xml/],
    [FREE, 'TARGETED_DEVICE_FAMILY = "1,2"', 'TARGETED_DEVICE_FAMILY = 1', /TARGETED_DEVICE_FAMILY/],
    [PAID, 'SWIFT_VERSION = 5.0', 'SWIFT_VERSION = 6.0', /SWIFT_VERSION/],
    [PAID, 'GCC_OPTIMIZATION_LEVEL = 0', 'GCC_OPTIMIZATION_LEVEL = 1', /settings of the two projects/],
    [PAID, 'SWIFT_ACTIVE_COMPILATION_CONDITIONS = FILES_PLACE', 'SWIFT_ACTIVE_COMPILATION_CONDITIONS = ""', /lacks FILES_PLACE/],
    [FREE, 'SWIFT_ACTIVE_COMPILATION_CONDITIONS = DEBUG', 'SWIFT_ACTIVE_COMPILATION_CONDITIONS = "DEBUG FILES_PLACE"', /App\.xcodeproj mentions FILES_PLACE/],
    [FREE, 'path = config.xml', 'path = "../../FilesKit/config.xml"', /mentions FilesKit/],
    [PAID, 'PRODUCT_BUNDLE_IDENTIFIER = dev.dingding.materialstorage.files;', 'PRODUCT_BUNDLE_IDENTIFIER = dev.dingding.files;', /does not begin with/],
    [PAID, 'PRODUCT_BUNDLE_IDENTIFIER = dev.dingding.materialstorage.live;', 'PRODUCT_BUNDLE_IDENTIFIER = dev.dingding.live;', /does not begin with/],
    [PAID, 'fileRef = F11E5A', 'fileRef = F11E5B', /which is not there/],
    [SHARED, '#if FILES_PLACE', '#if DEBUG', /outside of #if/],
    [ENT, '</array>', '</array><key>keychain-access-groups</key><array/>', /something else than the group/],
  ]) assert.match(change(path, from, to).join('\n'), says);
});

test('the search in a finished app finds the paid part, and leaves the web pages alone', () => {
  const app = mkdtempSync(join(tmpdir(), 'ios-targets-'));
  try {
    mkdirSync(join(app, 'public')); writeFileSync(join(app, 'public', 'page.js'), 'sodium_init FilesKit'); writeFileSync(join(app, 'App'), 'nothing'); assert.equal(found(app).size, 0);
    writeFileSync(join(app, 'App'), Buffer.concat([Buffer.alloc(9), Buffer.from('LibsodiumDRG')])); assert.deepEqual([...found(app).keys()], ['libsodium']);
    writeFileSync(join(app, 'x.plist'), 'group.dev.dingding.materialstorage'); assert.deepEqual([...found(app).keys()].sort(), ['group', 'libsodium']);
  } finally { rmSync(app, { recursive: true, force: true }); }
});
