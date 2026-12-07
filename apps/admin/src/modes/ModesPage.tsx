import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useT, type AdminMessageKey } from '../i18n';
import { modesOpen, type ModesStatus } from './admin';

const DUEL_STATUSES = ['pending', 'active', 'completed', 'declined', 'expired'] as const;

/**
 * Section « Modes de jeu » (lecture seule, modérateur et plus) : règles enregistrées sur le
 * serveur pour le défi du jour, le quiz par catégorie et les duels, questions du défi du jour
 * et activité. Les règles se décident hors de l'interface (§21) ; non définies → mode fermé.
 */
export function ModesPage() {
  const t = useT();
  const tf = (key: AdminMessageKey, p: Record<string, string | number>) => t(key).replace(/\{(\w+)\}/g, (m, n: string) => (n in p ? String(p[n]) : m));
  const { adapter } = useAuth();
  const [status, setStatus] = useState<ModesStatus | null | 'error'>(null);
  useEffect(() => {
    adapter.modes.status().then(setStatus, () => setStatus('error'));
  }, [adapter]);

  const undef = t('modes.undefined');
  const v = (n: number | null) => (n === null ? undef : String(n));
  const reward = (xp: number, coins: number) =>
    xp || coins ? [coins ? tf('modes.coins', { n: coins }) : null, xp ? tf('modes.xp', { n: xp }) : null].filter(Boolean).join(', ') : t('modes.noReward');
  const state = (open: boolean) => <span className={open ? 'badge badge-active' : 'badge badge-draft'}>{t(open ? 'modes.open' : 'modes.closed')}</span>;

  if (status === null) return <main className="card wide"><h1>{t('modes.title')}</h1><p className="muted">{t('modes.loading')}</p></main>;
  if (status === 'error')
    return <main className="card wide"><h1>{t('modes.title')}</h1><p className="form-error" role="alert">{t('modes.unavailable')}</p></main>;
  const open = modesOpen(status);
  return (
    <main className="card wide">
      <h1>{t('modes.title')}</h1>
      <p className="muted">{t('modes.intro')}</p>

      <section className="card" aria-labelledby="modes-daily">
        <h2 id="modes-daily">{t('modes.daily.title')} {state(open.daily)}</h2>
        <ul className="checklist">
          <li>{tf('modes.questions', { n: v(status.daily.questionCount) })}</li>
          <li>{status.timezone ? tf('modes.daily.tz', { tz: status.timezone }) : t('modes.daily.tzOff')}</li>
          <li>{tf('modes.reward', { reward: reward(status.daily.rewardXp, status.daily.rewardCoins) })}</li>
        </ul>
        <p className="muted">{t('modes.daily.draw')}</p>
        {status.today && (
          <>
            <h3>{tf('modes.daily.today', { day: status.today, n: status.todayPlayers })}</h3>
            {status.todayQuestions.length ? (
              <table>
                <thead><tr><th>#</th><th>{t('modes.daily.prompt')}</th><th>{t('modes.daily.category')}</th><th>{t('modes.daily.difficulty')}</th><th>{t('modes.daily.status')}</th></tr></thead>
                <tbody>
                  {status.todayQuestions.map((q, i) => (
                    <tr key={q.id}><td>{i + 1}</td><td>{q.promptFr}</td><td>{q.categoryKey ?? '—'}</td><td>{q.difficulty ?? '—'}</td><td>{q.status}</td></tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="muted">{t('modes.daily.notDrawn')}</p>
            )}
          </>
        )}
      </section>

      <section className="card" aria-labelledby="modes-category">
        <h2 id="modes-category">{t('modes.category.title')} {state(open.category)}</h2>
        <ul className="checklist">
          <li>{tf('modes.questions', { n: v(status.category.questionCount) })}</li>
          <li>{status.category.passThreshold ? tf('modes.category.threshold', { n: status.category.passThreshold }) : t('modes.category.noThreshold')}</li>
        </ul>
      </section>

      <section className="card" aria-labelledby="modes-duel">
        <h2 id="modes-duel">{t('modes.duel.title')} {state(open.duel)}</h2>
        <ul className="checklist">
          <li>{tf('modes.questions', { n: v(status.duel.questionCount) })}</li>
          <li>{tf('modes.duel.expiry', { n: v(status.duel.expiryHours) })}</li>
          <li>{tf('modes.duel.maxPending', { n: v(status.duel.maxPending) })}</li>
          <li>{tf('modes.duel.win', { reward: reward(status.duel.winXp, status.duel.winCoins) })}</li>
          <li>{t('modes.duel.tieBreak')}</li>
        </ul>
        <h3>{t('modes.duel.counts')}</h3>
        <ul className="checklist">
          {DUEL_STATUSES.map((s) => (
            <li key={s}>{tf(`modes.duel.status.${s}`, { n: status.duels[s] ?? 0 })}</li>
          ))}
        </ul>
      </section>
    </main>
  );
}
