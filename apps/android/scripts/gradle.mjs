// Lance une tâche Gradle de l'application Android, après vérification des outils.
// Usage : node scripts/gradle.mjs <assembleDebug|bundleRelease|assembleRelease|...>
// N'installe et ne télécharge rien lui-même (le wrapper Gradle télécharge Gradle et les
// dépendances Android au PREMIER build : à lancer seulement une fois les outils autorisés).
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const android = resolve(here, '../android');
const task = process.argv[2];
if (!task) {
  console.error('Tâche Gradle attendue (ex. assembleDebug, bundleRelease)');
  process.exit(1);
}
const problems = [];
const java = spawnSync('java', ['-version'], { encoding: 'utf8' });
const version = /version "(\d+)/.exec(`${java.stderr ?? ''}${java.stdout ?? ''}`)?.[1];
if (java.error || !version) problems.push('Java introuvable : installer un JDK 21 et définir JAVA_HOME.');
else if (Number(version) < 21) problems.push(`Java ${version} trouvé : JDK 21 requis par Capacitor 9.`);
const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
const local = resolve(android, 'local.properties');
if (!sdk && !existsSync(local)) problems.push('SDK Android introuvable : définir ANDROID_HOME (ou sdk.dir dans android/local.properties).');
if (!existsSync(resolve(here, '../www/index.html'))) problems.push('Jeu non construit : lancer d’abord npm run build:staging (ou build:production) -w apps/android.');
if (/Release$/.test(task) && !existsSync(resolve(android, 'keystore.properties')) && !process.env.JCC_ANDROID_KEYSTORE) {
  console.warn('Aucune clé de signature configurée : le build de publication sera NON SIGNÉ (voir android/keystore.properties.example).');
}
if (problems.length) {
  console.error(problems.map((p) => `✗ ${p}`).join('\n'));
  process.exit(1);
}
// Un seul build à la fois, sans démon persistant (machine aux ressources limitées).
const gradlew = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';
execFileSync(gradlew, [task, '--no-daemon', '--max-workers=2'], { cwd: android, stdio: 'inherit', shell: process.platform === 'win32' });
