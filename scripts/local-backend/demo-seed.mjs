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
 *    compte d'administration local sans mot de passe (impossible de s'y connecter) ;
 *  - séparation des responsabilités (migration 0031) : les questions sont rédigées par un
 *    AUTEUR de démonstration, les deux avis obligatoires donnés par un RELECTEUR de démonstration,
 *    la validation et la publication faites par le compte d'administration de démonstration :
 *    trois comptes distincts, tous sans mot de passe (impossible de s'y connecter).
 */

export const DEMO_SLUG = 'demo-locale-fictive';
export const DEMO_ADMIN_EMAIL = 'admin-demo@local.invalid';
/** Auteur FICTIF des questions de démonstration (sans mot de passe, impossible de s'y connecter). */
export const DEMO_AUTHOR_EMAIL = 'auteur-demo@local.invalid';
/** Relecteur FICTIF (avis obligatoires) des questions de démonstration, sans mot de passe. */
export const DEMO_REVIEWER_EMAIL = 'relecteur-demo@local.invalid';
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

/**
 * Compte de démonstration (créé seulement s'il manque, sans mot de passe).
 * @param {(uid: string | null, sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>} run
 */
async function demoMember(run, email, role) {
  const row = (await run(null, 'select id from auth.users where email = $1', [email]))[0];
  if (row) return String(row.id);
  const id = String((await run(null, 'insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [email]))[0].id);
  await run(null, `insert into public.admin_members (user_id, role, status) values ($1, $2::public.admin_role, 'active')`, [id, role]);
  return id;
}
/** Auteur de démonstration : distinct du relecteur et du compte qui valide. */
const demoAuthor = (run) => demoMember(run, DEMO_AUTHOR_EMAIL, 'admin');

/**
 * Circuit éditorial réel (migration 0031) : soumission par l'auteur, avis factuel et bilingue du
 * relecteur, puis validation et publication par le compte d'administration de démonstration.
 * @param {(uid: string | null, sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>} run
 */
async function demoValidateAndPublish(run, author, admin, id) {
  await run(author, `update public.questions set status = 'in_review' where id = $1`, [id]);
  const version = Number((await run(null, 'select version from public.questions where id = $1', [id]))[0].version);
  const reviewer = await demoMember(run, DEMO_REVIEWER_EMAIL, 'moderator');
  for (const kind of ['factual', 'bilingual']) {
    await run(reviewer, `select public.admin_add_editorial_review($1, $2, $3, 'approved', $4)`, [id, version, kind, 'Fixture de démonstration du backend local.']);
  }
  for (const s of ['validated', 'published']) await run(admin, 'update public.questions set status = $2 where id = $1', [id, s]);
}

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

  const author = await demoAuthor(run);
  for (const q of DEMO_QUESTIONS) {
    const id = String(
      (
        await run(
          author,
          `insert into public.questions (format, difficulty, category_key, destination_id, origin, prompt_fr, prompt_en,
             explanation_fr, explanation_en, fact_fr, fact_en, editor_notes)
           values ($1, $2, 'culture', $3, 'human', $4, $5, $6, $7, $8, $9, $10) returning id`,
          [q.format, q.difficulty, dest, q.prompt[0], q.prompt[1], q.explanation[0], q.explanation[1], q.fact[0], q.fact[1], DEMO_NOTE],
        )
      )[0].id,
    );
    for (const [i, [fr, en]] of q.options.entries()) {
      await run(author, 'insert into public.question_options (question_id, position, label_fr, label_en, is_correct) values ($1, $2, $3, $4, $5)', [
        id,
        i + 1,
        fr,
        en,
        i === q.correct,
      ]);
    }
    await run(author, 'insert into public.question_sources (question_id, source_id) values ($1, $2)', [id, source]);
    await demoValidateAndPublish(run, author, admin, id);
  }
}

/**
 * Missions de DÉMONSTRATION (titres « [DÉMO] », refusés par la base hors du backend local,
 * migration 0012). Récompenses PROPOSÉES, non validées. Idempotent.
 */
export const DEMO_MISSIONS = [
  { period: 'daily', metric: 'correct_answers', target: 3, title_fr: '[DÉMO] Donner 3 bonnes réponses aujourd’hui', title_en: '[DEMO] Give 3 correct answers today', reward_coins: 20, reward_items: {} },
  { period: 'weekly', metric: 'destinations_completed', target: 1, title_fr: '[DÉMO] Réussir 1 destination cette semaine', title_en: '[DEMO] Complete 1 destination this week', reward_coins: 50, reward_items: { fifty_fifty: 1 } },
];
export async function applyDemoMissions(run) {
  if ((await run(null, `select 1 from public.missions where title_fr like '[DÉMO]%' limit 1`)).length) return;
  const admin = (await run(null, 'select id from auth.users where email = $1', [DEMO_ADMIN_EMAIL]))[0];
  if (!admin) return;
  for (const m of DEMO_MISSIONS) {
    await run(
      String(admin.id),
      `insert into public.missions (period, metric, target, title_fr, title_en, reward_coins, reward_items, is_active)
       values ($1, $2, $3, $4, $5, $6, $7::jsonb, true)`,
      [m.period, m.metric, m.target, m.title_fr, m.title_en, m.reward_coins, JSON.stringify(m.reward_items)],
    );
  }
}

/**
 * Tournoi de DÉMONSTRATION (nom « [DÉMO] », refusé par la base hors du backend local,
 * migration 0015) : un tournoi ouvert 7 jours est recréé quand le précédent est terminé.
 * Récompenses PROPOSÉES, non validées.
 */
export async function applyDemoTournament(run) {
  if ((await run(null, `select 1 from public.tournaments where name_fr like '[DÉMO]%' and ends_at > now() limit 1`)).length) return;
  const admin = (await run(null, 'select id from auth.users where email = $1', [DEMO_ADMIN_EMAIL]))[0];
  if (!admin) return;
  await run(
    String(admin.id),
    `insert into public.tournaments (kind, name_fr, name_en, description_fr, description_en, question_count, starts_at, ends_at, is_published, rewards)
     values ('tournament', '[DÉMO] Tournoi de la semaine', '[DEMO] Weekly tournament',
             'Tournoi de démonstration du backend local : mêmes questions pour tous, une seule partie.',
             'Local backend demo tournament: same questions for everyone, a single game.',
             5, now() - interval '1 hour', now() + interval '7 days', true, $1::jsonb)`,
    [JSON.stringify([{ rank_from: 1, rank_to: 1, coins: 100, items: { hint: 1 } }, { rank_from: 2, rank_to: 3, coins: 50 }, { rank_from: 4, rank_to: 10, coins: 20 }])],
  );
}

/**
 * Collections, défis collectifs et questions de mini-jeux de DÉMONSTRATION (« [DÉMO] »,
 * refusés par la base hors du backend local, migrations 0012 et 0018). Les questions
 * portent sur les règles et les écrans du jeu, ou sur le point ARBITRAIRE de la
 * destination fictive (sa région, Centre, est contrôlée par la base). Idempotent.
 */
const MQ = (key, category, prompt, options, correct, explanation) => ({ key, category, prompt, options, correct, explanation });
export const DEMO_MINIGAME_QUESTIONS = [
  MQ('mystery_map', 'geography', ['[DÉMO] Quelle destination est marquée sur la carte ?', '[DEMO] Which destination is marked on the map?'],
    [['Démo — destination fictive', 'Demo — fictional destination'], ['Aucune : le point est vide', 'None: the point is empty'], ['Le centre exact du pays', 'The exact centre of the country'], ['Une destination réelle publiée', 'A real published destination']], 0,
    ['Le point est celui de la destination fictive du backend local.', 'The point is the local backend fictional destination.']),
  MQ('mystery_map', 'geography', ['[DÉMO] Dans quelle région se trouve le point affiché ?', '[DEMO] In which region is the displayed point?'],
    [['Centre', 'Centre'], ['Littoral', 'Littoral'], ['Nord', 'North'], ['Est', 'East']], 0,
    ['Le serveur vérifie que le point est dans le contour de la région Centre.', 'The server checks that the point lies within the Centre region outline.']),
  MQ('mystery_map', 'geography', ['[DÉMO] Le point affiché est-il au nord ou au sud de l’équateur ?', '[DEMO] Is the displayed point north or south of the equator?'],
    [['Au nord', 'North'], ['Au sud', 'South'], ['Sur l’équateur', 'On the equator'], ['Hors du pays', 'Outside the country']], 0,
    ['Le Cameroun est entièrement au nord de l’équateur.', 'Cameroon lies entirely north of the equator.']),
  MQ('who_am_i', 'culture', ['[DÉMO] Qui suis-je ? Je reviens toutes les 30 minutes et on ne peut pas m’avoir plus de 3 fois.', '[DEMO] Who am I? I come back every 30 minutes and you cannot have more than 3 of me.'],
    [['Une vie', 'A life'], ['Un indice', 'A hint'], ['Un Quiz Coin', 'A Quiz Coin'], ['Un niveau', 'A level']], 0,
    ['Les vies se rechargent toutes les 30 minutes, 3 au maximum.', 'Lives regenerate every 30 minutes, 3 at most.']),
  MQ('who_am_i', 'culture', ['[DÉMO] Qui suis-je ? J’élimine deux mauvaises propositions.', '[DEMO] Who am I? I remove two wrong options.'],
    [['L’aide 50/50', 'The 50/50 aid'], ['L’indice', 'The hint'], ['Le chronomètre', 'The timer'], ['La vie', 'The life']], 0,
    ['L’aide 50/50 retire deux propositions fausses.', 'The 50/50 aid removes two wrong options.']),
  MQ('who_am_i', 'culture', ['[DÉMO] Qui suis-je ? On me gagne en jouant et je sers uniquement à acheter des vies et des aides.', '[DEMO] Who am I? You earn me by playing and I can only buy lives and aids.'],
    [['Les Quiz Coins', 'Quiz Coins'], ['L’expérience', 'Experience'], ['Les cartes', 'Cards'], ['Les ligues', 'Leagues']], 0,
    ['Les Quiz Coins n’achètent que des vies et des aides.', 'Quiz Coins only buy lives and aids.']),
  MQ('chronology', 'culture', ['[DÉMO] Dans une partie, qu’arrive-t-il en premier ?', '[DEMO] In a game, what happens first?'],
    [['La question s’affiche', 'The question is shown'], ['La correction', 'The correction'], ['Le résultat final', 'The final result'], ['La récompense', 'The reward']], 0,
    ['Question, réponse, correction, puis résultat.', 'Question, answer, correction, then result.']),
  MQ('chronology', 'culture', ['[DÉMO] Que faut-il faire avant de jouer une première destination ?', '[DEMO] What must be done before playing a first destination?'],
    [['Créer son profil', 'Create a profile'], ['Recevoir une récompense', 'Receive a reward'], ['Lire la correction', 'Read the correction'], ['Terminer une partie', 'Finish a game']], 0,
    ['Le profil (pseudonyme et région) est créé avant de jouer.', 'The profile (pseudonym and region) is created before playing.']),
  MQ('chronology', 'culture', ['[DÉMO] Quelle étape vient en dernier dans une partie ?', '[DEMO] Which step comes last in a game?'],
    [['Le résultat final', 'The final result'], ['La première question', 'The first question'], ['Le choix de la destination', 'Choosing the destination'], ['Le premier compte à rebours', 'The first countdown']], 0,
    ['Le résultat s’affiche une fois toutes les questions jouées.', 'The result is shown once all questions are played.']),
  MQ('flags_symbols', 'culture', ['[DÉMO] Sur la carte du jeu, quel symbole indique la position du joueur ?', '[DEMO] On the game map, which symbol shows the player position?'],
    [['Un point animé', 'An animated dot'], ['Un véhicule', 'A vehicle'], ['Un personnage', 'A character'], ['Un drapeau', 'A flag']], 0,
    ['La position est un simple point animé.', 'The position is a simple animated dot.']),
  MQ('flags_symbols', 'culture', ['[DÉMO] Dans la boutique, que symbolise le 50/50 ?', '[DEMO] In the shop, what does 50/50 stand for?'],
    [['Une aide qui retire deux propositions', 'An aid that removes two options'], ['Une vie', 'A life'], ['Une réduction de prix', 'A price discount'], ['Un duel', 'A duel']], 0,
    ['50/50 : deux propositions fausses sont retirées.', '50/50: two wrong options are removed.']),
  MQ('flags_symbols', 'culture', ['[DÉMO] Que signifie l’indication « 3/3 » à côté des vies ?', '[DEMO] What does “3/3” next to lives mean?'],
    [['Toutes les vies sont disponibles', 'All lives are available'], ['Trois parties gagnées', 'Three games won'], ['Trois questions restantes', 'Three questions left'], ['Le niveau 3', 'Level 3']], 0,
    ['Vies actuelles / vies maximum.', 'Current lives / maximum lives.']),
];

export async function applyDemoExtras(run) {
  const adminRow = (await run(null, 'select id from auth.users where email = $1', [DEMO_ADMIN_EMAIL]))[0];
  const destRow = (await run(null, 'select id from public.destinations where slug = $1', [DEMO_SLUG]))[0];
  if (!adminRow || !destRow) return;
  const admin = String(adminRow.id);
  const dest = String(destRow.id);

  if (!(await run(null, `select 1 from public.collections where key = 'demo_collection'`)).length) {
    await run(admin, `insert into public.collections (key, title_fr, title_en, description_fr, description_en, reward_xp, reward_coins, reward_items, is_published)
      values ('demo_collection', '[DÉMO] Collection de démonstration', '[DEMO] Demo collection',
              'Collection FICTIVE du backend local : elle montre le déblocage des cartes par le jeu.',
              'FICTIONAL local backend collection: it shows how cards are unlocked by playing.', 40, 60, '{"hint": 1}', true)`);
    const cards = [
      ['demo_carte_niveau', '[DÉMO] Carte du premier pas', '[DEMO] First step card', 'level_reached', null, 1, 'culture_region', 'common', null],
      ['demo_carte_culture', '[DÉMO] Carte des bonnes réponses', '[DEMO] Correct answers card', 'category_correct', 'culture', 3, 'culture_region', 'rare', 'culture'],
      ['demo_carte_destination', '[DÉMO] Carte de la destination fictive', '[DEMO] Fictional destination card', 'destination_completed', dest, 1, 'monument_site', 'epic', 'geography'],
    ];
    for (const [i, [key, fr, en, kind, ref, count, type, rarity, cat]] of cards.entries()) {
      await run(admin, `insert into public.collection_cards (key, collection_key, name_fr, name_en, description_fr, description_en, unlock_kind, unlock_ref, unlock_count,
          card_type, rarity, category_key, region_code, sort_order)
        values ($1, 'demo_collection', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'CE', $12)`, [
        key, fr, en,
        'Carte FICTIVE de démonstration : aucune information historique réelle. Les vraies cartes sont rédigées et sourcées par l’équipe.',
        'FICTIONAL demo card: no real historical information. Real cards are written and sourced by the team.',
        kind, ref, count, type, rarity, cat, i,
      ]);
    }
  }

  // Séries quotidiennes (décision du 08/12/2026) : les paliers référencent les VRAIS badges de la
  // migration 0029, créés inactifs ; en local, ils sont activés comme le fera le script de préproduction.
  // L'ancienne carte « DÉMO » du calendrier et les anciens badges « DÉMO » ne sont plus créés ; ceux
  // d'une base locale existante sont désactivés (jamais supprimés : des joueurs de test peuvent les détenir).
  await run(admin, `update public.badges set is_active = true where key in ('serie_7_jours', 'serie_15_jours', 'serie_30_jours') and not is_active`);
  await run(admin, `update public.badges set is_active = false where key in ('demo_serie_7', 'demo_trophee_15', 'demo_badge_30') and is_active`);

  if (!(await run(null, `select 1 from public.collective_challenges where title_fr like '[DÉMO]%' and ends_at > now() limit 1`)).length) {
    await run(admin, `insert into public.collective_challenges (title_fr, title_en, description_fr, description_en, metric, target, region_code, min_contribution, reward_xp, reward_coins, starts_at, ends_at, is_published)
      values ('[DÉMO] Défi national : 30 bonnes réponses', '[DEMO] National challenge: 30 correct answers',
              'Défi de démonstration : tous les joueurs contribuent. Récompense pour chaque participant ayant donné au moins 1 bonne réponse.',
              'Demo challenge: every player contributes. Reward for each participant with at least 1 correct answer.',
              'correct_answers', 30, null, 1, 30, 40, now() - interval '1 hour', now() + interval '7 days', true),
             ('[DÉMO] Défi du Centre : 5 parties', '[DEMO] Centre challenge: 5 games',
              'Défi régional de démonstration : seuls les joueurs du Centre contribuent.',
              'Regional demo challenge: only Centre players contribute.',
              'attempts_played', 5, 'CE', 1, 20, 25, now() - interval '1 hour', now() + interval '7 days', true)`);
  }

  if (!(await run(null, `select 1 from public.minigame_questions limit 1`)).length) {
    const source = String((await run(null, `select id from public.content_sources where title like 'DÉMONSTRATION%' limit 1`))[0].id);
    const author = await demoAuthor(run);
    for (const q of DEMO_MINIGAME_QUESTIONS) {
      const id = String((await run(author,
        `insert into public.questions (format, difficulty, category_key, destination_id, region_code, origin, prompt_fr, prompt_en,
           explanation_fr, explanation_en, fact_fr, fact_en, editor_notes)
         values ('mcq', 'easy', $1, $2, case when $2::uuid is null then 'CE' end, 'human', $3, $4, $5, $6, $5, $6, $7) returning id`,
        [q.category, q.key === 'mystery_map' ? dest : null, q.prompt[0], q.prompt[1], q.explanation[0], q.explanation[1], DEMO_NOTE]))[0].id);
      for (const [i, [fr, en]] of q.options.entries()) {
        await run(author, 'insert into public.question_options (question_id, position, label_fr, label_en, is_correct) values ($1, $2, $3, $4, $5)', [id, i + 1, fr, en, i === q.correct]);
      }
      await run(author, 'insert into public.question_sources (question_id, source_id) values ($1, $2)', [id, source]);
      await demoValidateAndPublish(run, author, admin, id);
      await run(admin, 'insert into public.minigame_questions (minigame_key, question_id) values ($1, $2)', [q.key, id]);
    }
  }
}
