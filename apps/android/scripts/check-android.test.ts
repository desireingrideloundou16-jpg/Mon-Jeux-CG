import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
// @ts-expect-error module JavaScript sans déclarations de types
import { checkAndroid, scanText, zipTextEntries } from './check-android.mjs';
// @ts-expect-error module JavaScript sans déclarations de types
import { appIdentity, PROVISIONAL_APP_ID } from '../app.config.mjs';

/** Archive zip minimale (comme un APK) : une entrée compressée et une stockée. */
function zip(files: Record<string, string>) {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  Object.entries(files).forEach(([name, text], i) => {
    const raw = Buffer.from(text);
    const method = i % 2 === 0 ? 8 : 0;
    const data = method === 8 ? deflateRawSync(raw) : raw;
    const n = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(method, 10);
    c.writeUInt32LE(data.length, 20);
    c.writeUInt32LE(raw.length, 24);
    c.writeUInt16LE(n.length, 28);
    c.writeUInt32LE(offset, 42);
    locals.push(local, n, data);
    central.push(c, n);
    offset += 30 + n.length + data.length;
  });
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

describe('application Android : contrôles sans Java ni SDK', () => {
  it('projet actuel conforme : jeu embarqué, permissions minimales, aucune régie, aucun secret', () => {
    const { problems } = checkAndroid();
    expect(problems).toEqual([]);
  });

  it('détecte secrets, identifiants publicitaires, backend local et code du mode simulé', () => {
    expect(scanText('a.js', 'const id = "ca-app-pub-3940256099942544/5224354917"')).toEqual(['a.js : identifiant publicitaire AdMob']);
    expect(scanText('b.js', 'fetch("http://127.0.0.1:54329/rest")')).toEqual(['b.js : backend local']);
    expect(scanText('c.js', 'x = "mock-player"')).toEqual(['c.js : code du mode simulé ou données de démonstration']);
    expect(scanText('d.js', `k = "sb_secret_${'a'.repeat(30)}"`)[0]).toContain('clé secrète Supabase');
    expect(scanText('e.js', 'rien à signaler')).toEqual([]);
  });

  it('lit le contenu d’un APK / AAB (zip) pour le contrôler', () => {
    const entries = zipTextEntries(zip({ 'assets/public/index.js': 'ca-app-pub-1234567890123456', 'res/x.xml': '<x/>', 'image.png': '\u0000' }));
    expect(entries.map((e: { name: string }) => e.name)).toEqual(['assets/public/index.js', 'res/x.xml']);
    expect(scanText('apk!assets/public/index.js', entries[0].text)).toHaveLength(1);
  });

  it('identité provisoire configurable et validée', () => {
    expect(appIdentity({})).toEqual({ appId: PROVISIONAL_APP_ID, appName: 'Jeu Cameroun (provisoire)' });
    expect(appIdentity({ JCC_ANDROID_APP_ID: 'org.exemple.jeu', JCC_ANDROID_APP_NAME: 'Mon jeu' })).toEqual({ appId: 'org.exemple.jeu', appName: 'Mon jeu' });
    expect(() => appIdentity({ JCC_ANDROID_APP_ID: 'Pas-Valide' })).toThrow(/invalide/);
    expect(() => appIdentity({ JCC_ANDROID_APP_ID: 'unseulsegment' })).toThrow(/invalide/);
  });
});
