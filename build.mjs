// Builds the extension into dist/. With --test it builds dist-test/, which differs in two
// ways automated tests need: access to http://localhost and a readable (open) shadow root.
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const isTest = process.argv.includes('--test');
const outdir = isTest ? 'dist-test' : 'dist';

await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
await cp('public', outdir, { recursive: true });

const shared = {
  bundle: true,
  minify: !isTest,
  target: 'chrome121',
  legalComments: 'eof',
  define: { __SHADOW_MODE__: JSON.stringify(isTest ? 'open' : 'closed') },
  outdir,
};

await Promise.all([
  // Always small: Chrome can lose a click on the icon while a big background file is still starting for the first time.
  build({ ...shared, minify: true, format: 'esm', entryPoints: { background: 'src/background.ts' } }),
  build({ ...shared, format: 'esm', entryPoints: { report: 'src/report-page/index.ts', settings: 'src/settings-page/index.ts', dashboard: 'src/dashboard-page/index.ts' } }),
  build({
    ...shared,
    format: 'iife',
    entryPoints: { scanner: 'src/scanner/index.ts', recorder: 'src/recorder.ts', panel: 'src/panel/index.ts', guard: 'src/guard.ts', phone: 'src/phone-page.ts' },
  }),
]);

if (isTest) {
  const path = `${outdir}/manifest.json`;
  const manifest = JSON.parse(await readFile(path, 'utf8'));
  manifest.host_permissions = ['http://localhost/*'];
  await writeFile(path, JSON.stringify(manifest, null, 2));
}

console.log(`Built ${outdir}/`);
