// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AdminRole } from '@jcc/shared';
import { AuthProvider } from '../auth/AuthContext';
import { MockAuthAdapter } from '../auth/mockAdapter';
import { LocaleContext } from '../i18n';
import { catalogErrorCode, emptyInput } from './catalog';
import { CharactersPage } from './CharactersPage';
import { MockCharacterCatalog } from './mockCatalog';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const flush = () => act(() => new Promise((r) => setTimeout(r, 0)));

describe('catalogue simulé : mêmes refus que le serveur', () => {
  let role: AdminRole | null = 'admin';
  const catalog = () => new MockCharacterCatalog(() => role);
  beforeEach(() => (role = 'admin'));
  const input = { ...emptyInput(), key: 'nouveau', nameFr: 'Nom', nameEn: 'Name' };

  it('création en brouillon, modification, activation, désactivation, journalisées', async () => {
    const c = catalog();
    expect((await c.create(input)).status).toBe('draft');
    await expect(c.setStatus('nouveau', 'active')).rejects.toThrow('avatar_incomplete');
    await c.update({ ...input, imagePath: 'starters/nouveau/p.webp' });
    expect((await c.setStatus('nouveau', 'active')).status).toBe('active');
    expect((await c.setStatus('nouveau', 'inactive')).status).toBe('inactive');
    expect(c.audit.map((a) => a.action)).toEqual(['avatar.created', 'avatar.updated', 'avatar.status_changed', 'avatar.status_changed']);
  });

  it('modérateur et joueur : écriture refusée ; joueur : ne voit que les actifs', async () => {
    const c = catalog();
    await c.create(input);
    for (const r of ['moderator', null] as const) {
      role = r;
      await expect(c.create({ ...input, key: 'autre' })).rejects.toThrow('forbidden');
      await expect(c.setStatus('mock-avatar-1', 'inactive')).rejects.toThrow('forbidden');
    }
    role = 'moderator';
    expect((await c.list()).map((x) => x.key)).toContain('nouveau');
    role = null;
    expect((await c.list()).map((x) => x.key)).not.toContain('nouveau');
  });

  it('dernier personnage de départ actif protégé ; clé unique ; données invalides refusées', async () => {
    const c = catalog();
    await c.setStatus('mock-avatar-1', 'inactive');
    await expect(c.setStatus('mock-avatar-2', 'inactive')).rejects.toThrow('avatar_last_active_starter');
    await c.create(input);
    await expect(c.create(input)).rejects.toThrow('avatar_key_taken');
    await expect(c.create({ ...input, key: 'x', nameEn: '' })).rejects.toThrow('avatar_invalid_name');
  });

  it('portrait : format et poids contrôlés', async () => {
    const c = catalog();
    await expect(c.uploadImage('nouveau', new File(['x'], 'a.svg', { type: 'image/svg+xml' }))).rejects.toThrow('image_type');
    await expect(c.uploadImage('nouveau', new File([new Uint8Array(300 * 1024 + 1)], 'a.webp', { type: 'image/webp' }))).rejects.toThrow('image_too_large');
    expect(await c.uploadImage('nouveau', new File(['x'], 'a.webp', { type: 'image/webp' }))).toMatch(/^starters\/nouveau\/portrait-[a-z0-9]+\.webp$/);
  });

  it('les erreurs serveur sont ramenées à des codes connus, jamais au message brut', () => {
    expect(catalogErrorCode({ message: 'avatar_invalid_status' })).toBe('avatar_invalid_status');
    expect(catalogErrorCode({ message: 'duplicate key value violates unique constraint "x"' })).toBe('unknown');
    expect(catalogErrorCode(new TypeError('Failed to fetch'))).toBe('unknown');
  });
});

describe('page « Personnages » du back-office', () => {
  let container: HTMLElement;
  let root: Root;
  beforeEach(() => {
    document.body.innerHTML = '<div id="root"></div>';
    container = document.getElementById('root')!;
    root = createRoot(container);
  });
  afterEach(() => act(() => root.unmount()));

  async function mount(role: AdminRole | null) {
    const adapter = new MockAuthAdapter();
    await adapter.signIn('admin@example.invalid');
    adapter.setRole(role);
    await act(async () =>
      root.render(
        <LocaleContext.Provider value={{ locale: 'fr', setLocale: () => {} }}>
          <AuthProvider adapter={adapter}>
            <CharactersPage />
          </AuthProvider>
        </LocaleContext.Provider>,
      ),
    );
    await flush();
    return adapter;
  }
  const button = (label: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === label)!;
  const field = (label: string) =>
    [...container.querySelectorAll('label')].find((l) => l.textContent?.startsWith(label))!.querySelector('input, textarea, select') as HTMLInputElement;
  const type = async (el: HTMLInputElement, value: string) => {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!;
    await act(async () => {
      setter.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };

  it('liste les personnages avec statut, et propose l’ajout à un administrateur', async () => {
    await mount('admin');
    expect(container.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(container.textContent).toContain('Personnage fictif 1');
    expect(container.textContent).toContain('Actif');
    expect(button('Ajouter un personnage')).toBeDefined();
  });

  it('modérateur : consultation seule (pas d’ajout, formulaire désactivé)', async () => {
    await mount('moderator');
    expect(button('Ajouter un personnage')).toBeUndefined();
    await act(async () => button('Consulter').click());
    expect(container.querySelector('fieldset')!.disabled).toBe(true);
    expect(button('Enregistrer')).toBeUndefined();
  });

  it('création : validation immédiate, puis brouillon enregistré avec aperçu joueur', async () => {
    const adapter = await mount('admin');
    await act(async () => button('Ajouter un personnage').click());
    await act(async () => button('Enregistrer').click());
    expect(container.textContent).toContain('Identifiant invalide');
    expect(container.textContent).toContain('Nom obligatoire');
    await type(field('Identifiant technique'), 'nouveau_perso');
    await type(field('Nom (français)'), 'Nom FR');
    await type(field('Nom (anglais)'), 'Name EN');
    expect(container.querySelector('aside')!.textContent).toContain('Nom FR');
    expect(container.querySelector('aside')!.textContent).toContain('Name EN');
    await act(async () => button('Enregistrer').click());
    await flush();
    expect(container.textContent).toContain('Personnage enregistré.');
    expect(container.textContent).toContain('Brouillon');
    expect((await adapter.characters.list()).find((c) => c.key === 'nouveau_perso')!.status).toBe('draft');
    // Sans portrait, « Activer » est indisponible.
    expect(button('Activer').disabled).toBe(true);
  });

  it('refus serveur : message traduit, saisie conservée', async () => {
    const adapter = await mount('admin');
    adapter.characters.update = async () => {
      throw new Error('avatar_last_active_starter');
    };
    await act(async () => button('Modifier').click());
    await type(field('Nom (français)'), 'Modifié');
    await act(async () => button('Enregistrer').click());
    await flush();
    expect(container.textContent).toContain('dernier personnage de départ actif');
    expect(field('Nom (français)').value).toBe('Modifié');
  });

  it('erreur réseau au chargement : message et « Réessayer »', async () => {
    const adapter = new MockAuthAdapter();
    let fail = true;
    const real = adapter.characters.list.bind(adapter.characters);
    adapter.characters.list = async () => {
      if (fail) throw new TypeError('Failed to fetch');
      return real();
    };
    await adapter.signIn('a@b.invalid');
    await act(async () =>
      root.render(
        <LocaleContext.Provider value={{ locale: 'fr', setLocale: () => {} }}>
          <AuthProvider adapter={adapter}>
            <CharactersPage />
          </AuthProvider>
        </LocaleContext.Provider>,
      ),
    );
    await flush();
    expect(container.textContent).toContain('Impossible de charger le catalogue.');
    fail = false;
    await act(async () => button('Réessayer').click());
    await flush();
    expect(container.querySelectorAll('tbody tr')).toHaveLength(2);
  });

  it('désactivation d’un personnage actif', async () => {
    const adapter = await mount('admin');
    await act(async () => button('Modifier').click());
    await act(async () => button('Désactiver').click());
    await flush();
    expect(container.textContent).toContain('Personnage désactivé');
    expect((await adapter.characters.list()).find((c) => c.key === 'mock-avatar-1')!.status).toBe('inactive');
  });
});
