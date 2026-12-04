import { describe, expect, it } from 'vitest';
import { SupabaseQuizApi, withNetworkRetry } from './quizApi';

/** Client Supabase factice : enregistre les appels RPC. */
function fakeClient(reply: (fn: string, args: unknown) => { data?: unknown; error?: unknown }) {
  const calls: [string, unknown][] = [];
  const client = {
    rpc: async (fn: string, args: unknown) => {
      calls.push([fn, args]);
      return { data: null, error: null, ...reply(fn, args) };
    },
  };
  return { client: client as never, calls };
}

describe('accès au moteur de quiz', () => {
  it('n’envoie que des intentions : ni temps, ni score, ni résultat', async () => {
    const { client, calls } = fakeClient(() => ({ data: {} }));
    const api = new SupabaseQuizApi(client);
    await api.startAdventure('d1', 'r1');
    await api.next('a1');
    await api.answer('a1', 2, 'o3');
    await api.answer('a1', 3, null);
    expect(calls).toEqual([
      ['quiz_start_adventure', { p_destination_id: 'd1', p_request_id: 'r1' }],
      ['quiz_next_question', { p_attempt_id: 'a1' }],
      ['quiz_submit_answer', { p_attempt_id: 'a1', p_position: 2, p_option_id: 'o3' }],
      ['quiz_submit_answer', { p_attempt_id: 'a1', p_position: 3, p_option_id: null }],
    ]);
  });

  it('les refus du serveur sont transmis', async () => {
    const { client } = fakeClient(() => ({ error: { message: 'no_lives' } }));
    await expect(new SupabaseQuizApi(client).startAdventure('d', 'r')).rejects.toMatchObject({ message: 'no_lives' });
  });
});

describe('reprise après coupure réseau', () => {
  const noSleep = { sleep: async () => {} };

  it('répète la même requête après une erreur réseau', async () => {
    let n = 0;
    const r = await withNetworkRetry(async () => {
      if (++n < 3) throw new TypeError('Failed to fetch');
      return 'ok';
    }, noSleep);
    expect([r, n]).toEqual(['ok', 3]);
  });

  it('ne répète jamais un refus métier', async () => {
    let n = 0;
    await expect(
      withNetworkRetry(async () => {
        n++;
        throw { message: 'invalid_option' };
      }, noSleep),
    ).rejects.toMatchObject({ message: 'invalid_option' });
    expect(n).toBe(1);
  });

  it('abandonne après le nombre d’essais prévu', async () => {
    let n = 0;
    await expect(
      withNetworkRetry(async () => {
        n++;
        throw new TypeError('Failed to fetch');
      }, { ...noSleep, attempts: 2 }),
    ).rejects.toBeInstanceOf(TypeError);
    expect(n).toBe(2);
  });
});
