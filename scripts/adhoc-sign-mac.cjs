const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const NATIVE_EXTS = new Set(['.node', '.dylib', '.so']);

function run(cmd, args) {
  execFileSync(cmd, args, { stdio: 'inherit' });
}

function walkFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      walkFiles(full, out);
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

function walkBundles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isSymbolicLink() || !entry.isDirectory()) continue;
    const full = path.join(dir, entry.name);
    if (full.endsWith('.framework') || full.endsWith('.app')) {
      walkBundles(full, out);
      out.push(full);
    } else {
      walkBundles(full, out);
    }
  }
  return out;
}

function isMachO(filePath) {
  try {
    const out = execFileSync('file', ['-b', filePath], { encoding: 'utf8' });
    return out.includes('Mach-O');
  } catch {
    return false;
  }
}

function signTarget(target, entitlementsPath, withRuntime) {
  const args = ['--force', '--sign', '-'];
  if (withRuntime) {
    args.push('--options', 'runtime');
  }
  if (entitlementsPath) {
    args.push('--entitlements', entitlementsPath);
  }
  args.push(target);
  run('codesign', args);
}

/**
 * electron-builder afterPack hook:
 * Ad-hoc signs macOS builds inside-out when no Developer ID identity is
 * configured, preventing Gatekeeper from reporting a broken signature as
 * "PgDeck is damaged and can't be opened" on Apple Silicon.
 */
exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') {
    return;
  }

  if (process.env.CSC_LINK || process.env.CSC_NAME) {
    console.log('[adhoc-sign-mac] Developer ID credentials detected; deferring signing to electron-builder.');
    return;
  }

  const appName = `${context.packager.appInfo.productFilename}.app`;
  const appPath = path.join(context.appOutDir, appName);
  const entitlementsPath = path.resolve(__dirname, '..', 'electron', 'entitlements.mac.plist');

  if (!fs.existsSync(appPath)) {
    throw new Error(`[adhoc-sign-mac] Expected app bundle not found: ${appPath}`);
  }
  if (!fs.existsSync(entitlementsPath)) {
    throw new Error(`[adhoc-sign-mac] Entitlements plist not found: ${entitlementsPath}`);
  }

  console.log(`[adhoc-sign-mac] Ad-hoc signing ${appPath} inside-out...`);

  // 1. Sign all native Mach-O binaries (including app.asar.unpacked/*.node)
  const nativeFiles = walkFiles(appPath).filter((f) => NATIVE_EXTS.has(path.extname(f)) && isMachO(f));
  for (const file of nativeFiles) {
    console.log(`[adhoc-sign-mac]   signing binary: ${path.relative(appPath, file)}`);
    signTarget(file, null, false);
  }

  // 2. Sign nested frameworks and helper apps deepest-first
  const nestedBundles = walkBundles(appPath).sort((a, b) => b.length - a.length);
  for (const bundle of nestedBundles) {
    const isHelperApp = bundle.endsWith('.app');
    console.log(`[adhoc-sign-mac]   signing bundle: ${path.relative(appPath, bundle)}`);
    signTarget(bundle, isHelperApp ? entitlementsPath : null, isHelperApp);
  }

  // 3. Sign main app bundle with hardened runtime + entitlements
  console.log(`[adhoc-sign-mac]   signing main app: ${appName}`);
  signTarget(appPath, entitlementsPath, true);

  // 4. Strictly verify signature before packaging DMG/ZIP
  console.log(`[adhoc-sign-mac] Verifying signature for ${appName}...`);
  run('codesign', ['--verify', '--deep', '--strict', '--verbose=2', appPath]);
  console.log('[adhoc-sign-mac] Ad-hoc signing and verification succeeded.');
};
