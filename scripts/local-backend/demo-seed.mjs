/**
 * DONNÉES DE DÉMONSTRATION du backend local (PGlite) — jamais importées dans Supabase.
 *
 * But : pouvoir jouer une partie COMPLÈTE en local alors qu'aucune destination réelle n'est
 * encore publiable (Yaoundé reste en brouillon tant que ses coordonnées et ses questions n'ont
 * pas été vérifiées par une personne).
 *
 * Garanties :
 *  - la destination est explicitement FICTIVE (nom, résumé, source « démonstration ») et ne
 *    contient AUCUNE information géographique ou culturelle ; son point est arbitraire (choisi
 *    dans le contour du Centre uniquement pour satisfaire la règle de publication) ;
 *  - les questions portent sur les RÈGLES DU JEU (valeurs de configuration du serveur), pas sur
 *    le Cameroun : rien n'est présenté comme un fait réel ; chacune est préfixée « [DÉMO] » ;
 *  - elles sont écrites comme les données de test du dépôt (supabase/tests) : statut publié pour
 *    que le moteur puisse les servir, notes « fixture de démonstration » ;
 *  - tout passe par les règles serveur réelles (déclencheurs, publication), exécutées par un
 *    compte d'administration local sans mot de passe (impossible de s'y connecter).
 */

export const DEMO_SLUG = 'demo-locale-fictive';
export const DEMO_ADMIN_EMAIL = 'admin-demo@local.invalid';
export const DEMO_NOTE = 'DÉMO LOCALE — fixture de démonstration du backend PGlite du jeu. Jamais importée dans Supabase.';
/** Point ARBITRAIRE (sans signification) situé dans le contour réel du Centre. */
export const DEMO_POINT = { latitude: 4.5, longitude: 12.0 };

/** Questions sur les règles par défaut du serveur (contrôlées par supabase/tests/local_demo.test.ts). */
/** @type {{format: string, difficulty: string, prompt: [string, string], options: [string, string][], correct: number, explanation: [string, string], fact: [string, string]}[]} */
export const DEMO_QUESTIONS = [
  {
    format: 'mcq',
    difficulty: 'easy',
    prompt: ['[DÉMO] Combien de vies un joueur peut-il avoir au maximum ?', '[DEMO] What is the maximum number of lives a player can have?'],
    options: [['3', '3'], ['2', '2'], ['5', '5'], ['10', '10']],
    correct: 0,
    explanation: ['Règle du prototype : 3 vies au maximum.', 'Prototype rule: at most 3 lives.'],
    fact: ['Une mauvaise réponse ou un délai dépassé coûte une vie.', 'A wrong answer or a timeout costs one life.'],
  },
  {
    format: 'mcq',
    difficulty: 'easy',
    prompt: ['[DÉMO] Combien de questions compte une partie du mode aventure ?', '[DEMO] How many questions are there in an adventure game?'],
    options: [['3', '3'], ['5', '5'], ['10', '10'], ['20', '20']],
    correct: 1,
    explanation: ['Une destination se joue en 5 questions.', 'A destination is played in 5 questions.'],
    fact: ['Les questions sont choisies par le serveur, en évitant celles déjà vues.', 'Questions are picked by the server, avoiding those already seen.'],
  },
  {
    format: 'mcq',
    difficulty: 'easy',
    prompt: ['[DÉMO] Combien de bonnes réponses faut-il pour réussir une destination ?', '[DEMO] How many correct answers are needed to pass a destination?'],
    options: [['2', '2'], ['3', '3'], ['4', '4'], ['5', '5']],
    correct: 2,
    explanation: ['Il faut au moins 4 bonnes réponses sur 5.', 'At least 4 correct answers out of 5 are needed.'],
    fact: ['Un sans-faute peut rapporter un bonus.', 'A perfect score can earn a bonus.'],
  },
  {
    format: 'mcq',
    difficulty: 'easy',
    prompt: ['[DÉMO] Combien de secondes le joueur a-t-il pour une question facile ?', '[DEMO] How many seconds does a player have for an easy question?'],
    options: [['15', '15'], ['20', '20'], ['30', '30'], ['60', '60']],
    correct: 2,
    explanation: ['Facile : 30 secondes ; moyenne : 20 ; difficile : 15.', 'Easy: 30 seconds; medium: 20; hard: 15.'],
    fact: ['Le chronomètre fait foi côté serveur : changer l’heure de l’appareil ne donne pas de temps en plus.', 'The server clock is authoritative: changing the device time gives no extra time.'],
  },
  {
    format: 'mcq',
    difficulty: 'medium',
    prompt: ['[DÉMO] Combien de points de base rapporte une question moyenne ?', '[DEMO] How many base points is a medium question worth?'],
    options: [['100', '100'], ['200', '200'], ['300', '300'], ['500', '500']],
    correct: 1,
    explanation: ['Facile : 100 points ; moyenne : 200 ; difficile : 300.', 'Easy: 100 points; medium: 200; hard: 300.'],
    fact: ['Le score est calculé uniquement par le serveur.', 'The score is computed by the server only.'],
  },
  {
    format: 'true_false',
    difficulty: 'easy',
    prompt: ['[DÉMO] Vrai ou faux : cette destination de démonstration existe réellement.', '[DEMO] True or false: this demo destination really exists.'],
    options: [['Faux', 'False'], ['Vrai', 'True']],
    correct: 0,
    explanation: ['Faux : elle est fictive et n’existe que dans la base locale de démonstration.', 'False: it is fictional and only exists in the local demo database.'],
    fact: ['Les vraies destinations ne sont publiées qu’après vérification humaine de leurs sources, coordonnées et questions.', 'Real destinations are published only after human verification of their sources, coordinates and questions.'],
  },
];

/** Applique les données de démonstration (idempotent : rien n'est fait si la destination existe). */
/** @param {(uid: string | null, sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>} run */
export async function applyDemoSeed(run) {
  const existing = await run(null, 'select 1 from public.destinations where slug = $1', [DEMO_SLUG]);
  if (existing.length) return;

  const adminRow = await run(null, 'insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [DEMO_ADMIN_EMAIL]);
  const admin = String(adminRow[0].id);
  await run(null, `insert into public.admin_members (user_id, role, status) values ($1, 'admin', 'active')`, [admin]);

  const source = String(
    (
      await run(
        admin,
        `insert into public.content_sources (kind, title, notes) values ('other', $1, $2) returning id`,
        ['DÉMONSTRATION — données fictives du backend local (jamais en production)', DEMO_NOTE],
      )
    )[0].id,
  );
  const dest = String(
    (
      await run(
        admin,
        `insert into public.destinations (slug, region_code, categories, name_fr, name_en, summary_fr, summary_en,
           overview_fr, overview_en, latitude, longitude, coordinates_source_id, coordinates_verified, on_map)
         values ($1, 'CE', '{tourist_site}', 'Démo — destination fictive', 'Demo — fictional destination', $2, $3, $4, $5, $6, $7, $8, true, true)
         returning id`,
        [
          DEMO_SLUG,
          'Destination FICTIVE du backend local de démonstration : elle sert uniquement à tester une partie complète.',
          'FICTIONAL destination of the local demo backend: it is only used to test a complete game.',
          'Aucune information réelle : le point sur la carte est arbitraire et les questions portent sur les règles du jeu.',
          'No real information: the map point is arbitrary and the questions are about the game rules.',
          DEMO_POINT.latitude,
          DEMO_POINT.longitude,
          source,
        ],
      )
    )[0].id,
  );
  await run(admin, `insert into public.destination_sources (destination_id, source_id, topic) values ($1, $2, 'general'), ($1, $2, 'coordinates')`, [dest, source]);
  await run(admin, `update public.destinations set status = 'published' where id = $1`, [dest]);

  for (const q of DEMO_QUESTIONS) {
    const id = String(
      (
        await run(
          admin,
          `insert into public.questions (format, difficulty, category_key, destination_id, origin, prompt_fr, prompt_en,
             explanation_fr, explanation_en, fact_fr, fact_en, editor_notes)
           values ($1, $2, 'culture', $3, 'human', $4, $5, $6, $7, $8, $9, $10) returning id`,
          [q.format, q.difficulty, dest, q.prompt[0], q.prompt[1], q.explanation[0], q.explanation[1], q.fact[0], q.fact[1], DEMO_NOTE],
        )
      )[0].id,
    );
    for (const [i, [fr, en]] of q.options.entries()) {
      await run(admin, 'insert into public.question_options (question_id, position, label_fr, label_en, is_correct) values ($1, $2, $3, $4, $5)', [
        id,
        i + 1,
        fr,
        en,
        i === q.correct,
      ]);
    }
    await run(admin, 'insert into public.question_sources (question_id, source_id) values ($1, $2)', [id, source]);
    for (const s of ['in_review', 'validated', 'published']) await run(admin, 'update public.questions set status = $2 where id = $1', [id, s]);
  }
}
