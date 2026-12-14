/**
 * For the CI jobs that install a test app from the local Verdaccio registry (test/verdaccio-apps).
 *
 * Each of these apps has a package-lock.json for its third-party packages, so that a new release of one of them
 * isn't pulled into the job automatically. The Aurelia packages are not in the lock file: the job has to test the
 * build that it just published.
 *
 *   node scripts/verdaccio-app.cjs lock <app folder>
 *     Writes the app's package-lock.json, without the Aurelia packages. If they were in it, npm would replace them
 *     during the job's install, and could then resolve the third-party dependencies below a replaced package again.
 *
 *   node scripts/verdaccio-app.cjs pin <app folder>
 *     Run before the install, and after `npm run bump-version:dev`. Sets every Aurelia dependency in the app's
 *     package.json to the version in the root package.json, which is the version that the bump wrote and that
 *     `npm run publish:dev` published. npm then installs the Aurelia packages at that version and takes every other
 *     package from the lock file, unless the published build needs one that the lock file doesn't have, or has only
 *     at a version that the build doesn't accept.
 *
 *   node scripts/verdaccio-app.cjs verify <app folder>
 *     Run after the install. Checks that every Aurelia package in the app's node_modules has that version.
 *
 * Exit code 0 = done
 * Exit code 1 = wrong arguments, a lock file that is missing or has Aurelia packages, no Aurelia dependencies or
 *               packages found, or a package at a different version
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');

const [command, appFolder] = process.argv.slice(2);
if (!['lock', 'pin', 'verify'].includes(command) || appFolder === undefined) {
  console.error('Usage: node scripts/verdaccio-app.cjs <lock|pin|verify> <app folder>');
  process.exit(1);
}

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const writeJson = (file, json) => fs.writeFileSync(file, `${JSON.stringify(json, null, 2)}\n`);
const isAurelia = name => name === 'aurelia' || name.startsWith('@aurelia/');
// The keys of a lock file are folders: 'node_modules/@aurelia/kernel', 'node_modules/a/node_modules/b'.
const aureliaEntries = lock => Object.keys(lock.packages)
  .filter(key => isAurelia(key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length)));
const lockFile = path.join(appFolder, 'package-lock.json');

if (command === 'lock') {
  // npm resolves in a folder that has only the package.json. With a node_modules folder next to it, npm 10 writes
  // a lock file that lacks the packages of other platforms.
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'verdaccio-app-'));
  try {
    fs.copyFileSync(path.join(appFolder, 'package.json'), path.join(folder, 'package.json'));
    execSync('npm install --package-lock-only --ignore-scripts --no-audit --no-fund', { cwd: folder, stdio: 'inherit' });
    const lock = readJson(path.join(folder, 'package-lock.json'));
    const removed = aureliaEntries(lock);
    for (const key of removed) {
      delete lock.packages[key];
    }
    writeJson(lockFile, lock);
    console.log(`${lockFile}: ${Object.keys(lock.packages).length - 1} packages, without ${removed.length} Aurelia packages`);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
} else if (command === 'pin') {
  if (!fs.existsSync(lockFile) || aureliaEntries(readJson(lockFile)).length > 0) {
    console.error(`${lockFile} is missing or has Aurelia packages. Write it with:`);
    console.error(`  node scripts/verdaccio-app.cjs lock ${appFolder}`);
    process.exit(1);
  }
  const version = readJson(path.join(__dirname, '..', 'package.json')).version;
  const file = path.join(appFolder, 'package.json');
  const pkg = readJson(file);
  let count = 0;
  for (const key of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    for (const name of Object.keys(pkg[key] ?? {})) {
      if (isAurelia(name)) {
        console.log(`${name}: ${pkg[key][name]} -> ${version}`);
        pkg[key][name] = version;
        count++;
      }
    }
  }
  if (count === 0) {
    console.error(`${file} has no Aurelia dependencies.`);
    process.exit(1);
  }
  writeJson(file, pkg);
} else {
  const version = readJson(path.join(__dirname, '..', 'package.json')).version;
  const installed = [];
  const visited = new Set();
  // Walks every nested node_modules folder, because npm installs a second version of a package inside the
  // node_modules folder of the package that needs it.
  const collect = nodeModules => {
    if (!fs.existsSync(nodeModules) || visited.has(fs.realpathSync(nodeModules))) {
      return;
    }
    visited.add(fs.realpathSync(nodeModules));
    for (const entry of fs.readdirSync(nodeModules)) {
      const folders = entry.startsWith('@')
        ? fs.readdirSync(path.join(nodeModules, entry)).map(name => path.join(nodeModules, entry, name))
        : [path.join(nodeModules, entry)];
      for (const folder of folders) {
        const manifest = path.join(folder, 'package.json');
        if (!fs.existsSync(manifest)) {
          continue;
        }
        const pkg = readJson(manifest);
        if (isAurelia(pkg.name ?? '')) {
          installed.push({ name: pkg.name, version: pkg.version, folder });
        }
        collect(path.join(folder, 'node_modules'));
      }
    }
  };
  collect(path.join(appFolder, 'node_modules'));

  const wrong = installed.filter(pkg => pkg.version !== version);
  if (installed.length === 0 || wrong.length > 0) {
    console.error(installed.length === 0
      ? `No Aurelia packages found in ${path.join(appFolder, 'node_modules')}.`
      : `These packages don't match the published build (${version}):`);
    for (const pkg of wrong) {
      console.error(`  ${pkg.name} ${pkg.version} in ${pkg.folder}`);
    }
    process.exit(1);
  }
  console.log(`Every Aurelia package is at ${version}: ${[...new Set(installed.map(pkg => pkg.name))].join(', ')}`);
}
