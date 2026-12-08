#!/usr/bin/env node
/**
 * BACKEND LOCAL UNIQUE (développement uniquement) — remplace `supabase start` sur une machine
 * sans Docker. Une seule base PostgreSQL (PGlite, sur disque dans .localdb/) partagée par le jeu
 * ET le back-office, exposée avec le sous-ensemble du protocole Supabase qu'ils utilisent :
 *
 *   /auth/v1     inscription, connexion par mot de passe, session, déconnexion (GoTrue)
 *   /rest/v1     lecture / écriture des tables et fonctions SQL (PostgREST)
 *   /storage/v1  envoi et lecture des fichiers (Storage)
 *
 * Toutes les requêtes s'exécutent sous le rôle `anon` ou `authenticated` avec auth.uid() fixé :
 * RLS, droits de colonnes, déclencheurs et fonctions `security definer` font foi, exactement
 * comme sur Supabase. Aucune clé privilégiée n'existe. Écoute UNIQUEMENT sur 127.0.0.1.
 *
 *   node scripts/local-backend/server.mjs            démarre (port 54329)
 *   node scripts/local-backend/server.mjs --reset    supprime .localdb puis redémarre à neuf
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { bootstrap, checkPassword, createAccount, hashPassword, repoRoot, runner } from './bootstrap.mjs';

export const DEFAULT_PORT = 54329;
/** Clé publique FACTICE attendue par les clients (aucun pouvoir particulier). */
export const LOCAL_PUBLISHABLE_KEY = 'sb_publishable_local_dev_only';
const TOKEN_TTL = 3600;
const MAX_BODY = 10 * 1024 * 1024;
const IDENT = /^[a-z_][a-z0-9_]*$/;
/** Compartiments et préfixes autorisés (mêmes règles que les politiques storage des migrations). */
const BUCKETS = { destinations: 'destinations/', questions: 'questions/', collections: 'collections/' };

const b64url = (b) => Buffer.from(b).toString('base64url');

class HttpError extends Error {
  constructor(status, body) {
    super(typeof body === 'string' ? body : body.message ?? body.msg);
    this.status = status;
    this.body = body;
  }
}
const authError = (status, code, msg) => new HttpError(status, { code, error_code: code, msg });
const restError = (status, code, message, details = null, hint = null) => new HttpError(status, { code, message, details, hint });

/** Erreur PostgreSQL → réponse PostgREST (le message contient le code métier lu par les clients). */
function pgError(e, authenticated) {
  const code = e.code ?? '';
  const status = code === '42501' ? (authenticated ? 403 : 401) : code === '23505' || code === '23503' ? 409 : code === '42P01' || code === '42883' ? 404 : 400;
  return restError(status, code, e.message, e.detail ?? null, e.hint ?? null);
}

export async function startLocalBackend({ dataDir = null, port = DEFAULT_PORT, host = '127.0.0.1', log = console.log } = {}) {
  if (dataDir) mkdirSync(dataDir, { recursive: true });
  const db = await PGlite.create(dataDir ? join(dataDir, 'pgdata') : undefined);
  const boot = await bootstrap(db);
  const run = runner(db);

  // Secret de signature des jetons : propre à cette base locale.
  const secretFile = dataDir ? join(dataDir, 'jwt-secret') : null;
  const secret = secretFile && existsSync(secretFile) ? readFileSync(secretFile, 'utf8') : randomBytes(32).toString('hex');
  if (secretFile && !existsSync(secretFile)) writeFileSync(secretFile, secret);

  // --- Jetons -----------------------------------------------------------------------------
  const sign = (payload) => {
    const head = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const body = b64url(JSON.stringify(payload));
    return `${head}.${body}.${createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url')}`;
  };
  async function verify(token) {
    const [head, body, sig] = String(token ?? '').split('.');
    if (!head || !body || !sig) return null;
    const expected = createHmac('sha256', secret).update(`${head}.${body}`).digest();
    const given = Buffer.from(sig, 'base64url');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (p.exp * 1000 < Date.now()) return null;
    const live = (await db.query('select 1 from devlocal.sessions where id = $1 and user_id = $2', [p.session_id, p.sub])).rows.length;
    return live ? p : null;
  }
  async function userJson(id) {
    const u = (await db.query('select id, email, email_confirmed_at from auth.users where id = $1', [id])).rows[0];
    if (!u) return null;
    const at = new Date(u.email_confirmed_at ?? Date.now()).toISOString();
    return {
      id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, phone: '',
      email_confirmed_at: at, confirmed_at: at, last_sign_in_at: new Date().toISOString(),
      app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {}, identities: [],
      created_at: at, updated_at: at, is_anonymous: false,
    };
  }
  async function newSession(userId) {
    const refresh = randomBytes(24).toString('base64url');
    const [{ id }] = (await db.query('insert into devlocal.sessions (user_id, refresh) values ($1, $2) returning id', [userId, refresh])).rows;
    await db.syncToFs();
    const user = await userJson(userId);
    const now = Math.floor(Date.now() / 1000);
    return {
      access_token: sign({ sub: userId, email: user.email, role: 'authenticated', aud: 'authenticated', session_id: id, iat: now, exp: now + TOKEN_TTL }),
      token_type: 'bearer', expires_in: TOKEN_TTL, expires_at: now + TOKEN_TTL, refresh_token: refresh, user,
    };
  }
  const bearer = (req) => (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
  /** Utilisateur de la requête (null = anon). Un jeton invalide (autre que la clé publique) est refusé. */
  async function caller(req) {
    const token = bearer(req);
    if (!token || token === LOCAL_PUBLISHABLE_KEY || token === req.headers.apikey) return null;
    const p = await verify(token);
    if (!p) throw restError(401, 'PGRST301', 'JWT expired or invalid');
    return p;
  }

  // --- Auth (GoTrue) ----------------------------------------------------------------------
  async function auth(req, url, path, body) {
    const email = String(body?.email ?? '').trim().toLowerCase();
    if (path === '/signup' && req.method === 'POST') {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw authError(400, 'validation_failed', 'Unable to validate email address: invalid format');
      if (String(body.password ?? '').length < 8) throw authError(422, 'weak_password', 'Password should be at least 8 characters.');
      if ((await db.query('select 1 from devlocal.credentials where email = $1', [email])).rows.length) throw authError(422, 'user_already_exists', 'User already registered');
      const id = await db.transaction((tx) => createAccount(tx, email, body.password));
      return newSession(id); // adresse considérée comme vérifiée (aucun e-mail en local)
    }
    if (path === '/token' && req.method === 'POST') {
      const grant = url.searchParams.get('grant_type');
      if (grant === 'password') {
        const row = (await db.query('select user_id, password_hash from devlocal.credentials where email = $1', [email])).rows[0];
        if (!row || !(await checkPassword(String(body.password ?? ''), row.password_hash))) throw authError(400, 'invalid_credentials', 'Invalid login credentials');
        return newSession(row.user_id);
      }
      if (grant === 'refresh_token') {
        const row = (await db.query('delete from devlocal.sessions where refresh = $1 returning user_id', [String(body.refresh_token ?? '')])).rows[0];
        if (!row) throw authError(400, 'refresh_token_not_found', 'Invalid Refresh Token: Refresh Token Not Found');
        return newSession(row.user_id);
      }
      throw authError(400, 'unsupported_grant_type', 'Unsupported grant type');
    }
    if (path === '/user') {
      const p = await verify(bearer(req));
      if (!p) throw authError(401, 'bad_jwt', 'invalid JWT: unable to parse or verify signature');
      if (req.method === 'PUT' && body?.password) {
        if (String(body.password).length < 8) throw authError(422, 'weak_password', 'Password should be at least 8 characters.');
        await db.query('update devlocal.credentials set password_hash = $2 where user_id = $1', [p.sub, await hashPassword(body.password)]);
      }
      return userJson(p.sub);
    }
    if (path === '/logout' && req.method === 'POST') {
      const p = await verify(bearer(req));
      if (p) {
        const scope = url.searchParams.get('scope') ?? 'global';
        if (scope === 'others') await db.query('delete from devlocal.sessions where user_id = $1 and id <> $2', [p.sub, p.session_id]);
        else if (scope === 'local') await db.query('delete from devlocal.sessions where id = $1', [p.session_id]);
        else await db.query('delete from devlocal.sessions where user_id = $1', [p.sub]);
        await db.syncToFs();
      }
      return null;
    }
    // Aucun e-mail n'est envoyé par le backend local : réponse neutre, comme Supabase.
    if (path === '/recover' && req.method === 'POST') return {};
    if (path === '/settings') return { external: { email: true, google: false }, disable_signup: false, mailer_autoconfirm: true };
    if (path === '/authorize') {
      throw new HttpError(501, { code: 'provider_disabled', error_code: 'provider_disabled', msg: 'Connexion Google indisponible avec le backend local.' });
    }
    throw authError(404, 'not_found', 'Not found');
  }

  // --- REST (PostgREST) ---------------------------------------------------------------------
  const ident = (c) => {
    if (!IDENT.test(c)) throw restError(400, 'PGRST100', `Identifiant non pris en charge : ${c}`);
    return c;
  };
  function columns(select) {
    if (!select || select === '*') return '_t.*';
    return select.split(',').map((c) => `_t.${ident(c.trim())}`).join(', ');
  }
  function where(params, values) {
    const out = [];
    for (const [key, raw] of params) {
      if (['select', 'order', 'limit', 'offset', 'columns', 'on_conflict'].includes(key)) continue;
      const col = `_t.${ident(key)}`;
      const dot = raw.indexOf('.');
      const op = raw.slice(0, dot);
      const val = raw.slice(dot + 1);
      const add = (v) => (values.push(v), `$${values.length}`);
      const cmp = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' }[op];
      if (cmp) out.push(`${col} ${cmp} ${add(val)}`);
      else if (op === 'is') {
        if (!['null', 'true', 'false'].includes(val)) throw restError(400, 'PGRST100', `Filtre is invalide : ${val}`);
        out.push(`${col} is ${val}`);
      } else if (op === 'like' || op === 'ilike') out.push(`${col}::text ${op} ${add(val.replace(/\*/g, '%'))}`);
      else if (op === 'in') {
        const items = (val.replace(/^\(|\)$/g, '').match(/"((?:[^"\\]|\\.)*)"|[^,]+/g) ?? []).map((s) => s.replace(/^"|"$/g, ''));
        out.push(`${col}::text = any(${add(items)}::text[])`);
      } else throw restError(400, 'PGRST100', `Opérateur non pris en charge : ${op}`);
    }
    return out.length ? `where ${out.join(' and ')}` : '';
  }
  function orderBy(order) {
    if (!order) return '';
    return (
      'order by ' +
      order
        .split(',')
        .map((part) => {
          const [col, ...mods] = part.split('.');
          return [`_t.${ident(col)}`, mods.includes('desc') ? 'desc' : 'asc', mods.includes('nullsfirst') ? 'nulls first' : mods.includes('nullslast') ? 'nulls last' : '']
            .join(' ')
            .trim();
        })
        .join(', ')
    );
  }
  const wantsObject = (req) => (req.headers.accept ?? '').includes('application/vnd.pgrst.object+json');
  function shape(req, rows) {
    if (!wantsObject(req)) return rows;
    if (!Array.isArray(rows)) return rows;
    if (rows.length !== 1) throw restError(406, 'PGRST116', 'JSON object requested, multiple (or no) rows returned', `The result contains ${rows.length} rows`);
    return rows[0];
  }

  async function rest(req, res, url, path, body, who) {
    const uid = who?.sub ?? null;
    const exec = async (sql, params) => {
      try {
        return await run(uid, sql, params);
      } catch (e) {
        throw pgError(e, !!uid);
      }
    };
    const p = url.searchParams;

    if (path.startsWith('/rpc/')) {
      const fn = ident(path.slice(5));
      const args = body && typeof body === 'object' ? body : {};
      const found = (
        await db.query(
          `select p.proargnames as names, p.proargtypes::regtype[]::text[] as types, p.proretset as set, t.typtype, t.typname
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace join pg_type t on t.oid = p.prorettype
           where n.nspname = 'public' and p.proname = $1`,
          [fn],
        )
      ).rows.find((f) => Object.keys(args).every((k) => (f.names ?? []).includes(k)));
      if (!found) throw restError(404, 'PGRST202', `Could not find the function public.${fn} with the given arguments`);
      const named = Object.keys(args).map((k) => {
        const type = found.types[found.names.indexOf(k)];
        const v = `($1::jsonb -> ${`'${ident(k)}'`})`;
        const expr = /^jsonb?$/.test(type) ? `${v}::${type}` : type.endsWith('[]') ? `(select array_agg(x) from jsonb_array_elements_text(${v}) x)::${type}` : `($1::jsonb ->> '${k}')::${type}`;
        return `${k} => ${expr}`;
      });
      const call = `public.${fn}(${named.join(', ')})`;
      const composite = found.typtype === 'c';
      const sql = found.typname === 'void'
        ? `select ${call} is null as r`
        : found.set
          ? `select coalesce(json_agg(${composite ? 'r' : 'r.v'}), '[]'::json) as r from ${call} as r${composite ? '' : '(v)'}`
          : composite
            ? `select to_json(r) as r from ${call} r`
            : `select to_json(${call}) as r`;
      const [row] = await exec(sql, named.length ? [JSON.stringify(args)] : []);
      return { status: 200, json: found.typname === 'void' ? null : shape(req, row.r) };
    }

    const table = `public.${ident(path.slice(1))}`;
    const values = [];
    if (req.method === 'GET' || req.method === 'HEAD') {
      const w = where(p, values);
      const lim = p.get('limit') ? `limit ${Number(p.get('limit')) | 0}` : '';
      const off = p.get('offset') ? `offset ${Number(p.get('offset')) | 0}` : '';
      const [row] = await exec(`select coalesce(json_agg(q), '[]'::json) as r from (select ${columns(p.get('select'))} from ${table} _t ${w} ${orderBy(p.get('order'))} ${lim} ${off}) q`, values);
      const headers = {};
      if (/count=exact/.test(req.headers.prefer ?? '')) {
        const [c] = await exec(`select count(*)::int as n from ${table} _t ${where(p, [])}`, values.slice(0, values.length));
        headers['Content-Range'] = `0-${Math.max(0, row.r.length - 1)}/${c.n}`;
      }
      return { status: 200, json: shape(req, row.r), headers };
    }

    const minimal = !/return=representation/.test(req.headers.prefer ?? '');
    const ret = minimal ? '' : `returning ${columns(p.get('select'))}`;
    const wrap = (sql) => (minimal ? sql : `with w as (${sql}) select coalesce(json_agg(w), '[]'::json) as r from w`);
    let rows;
    if (req.method === 'POST') {
      const list = Array.isArray(body) ? body : [body];
      const cols = [...new Set(list.flatMap((r) => Object.keys(r ?? {})))].map(ident);
      if (!cols.length) throw restError(400, 'PGRST102', 'Empty or invalid json');
      values.push(JSON.stringify(list));
      rows = await exec(
        wrap(`insert into ${table} as _t (${cols.join(', ')}) select ${cols.map((c) => `_b.${c}`).join(', ')} from json_populate_recordset(null::${table}, $1::json) _b ${ret}`),
        values,
      );
    } else if (req.method === 'PATCH') {
      const cols = Object.keys(body ?? {}).map(ident);
      if (!cols.length) throw restError(400, 'PGRST102', 'Empty or invalid json');
      values.push(JSON.stringify(body));
      const w = where(p, values);
      rows = await exec(
        wrap(`update ${table} as _t set ${cols.map((c) => `${c} = _b.${c}`).join(', ')} from json_populate_record(null::${table}, $1::json) _b ${w} ${ret}`),
        values,
      );
    } else if (req.method === 'DELETE') {
      const w = where(p, values);
      rows = await exec(wrap(`delete from ${table} as _t ${w} ${ret}`), values);
    } else throw restError(405, 'PGRST000', 'Method not allowed');
    if (minimal) return { status: req.method === 'POST' ? 201 : 204, json: undefined };
    return { status: req.method === 'POST' ? 201 : 200, json: shape(req, rows[0].r) };
  }

  // --- Storage ----------------------------------------------------------------------------
  // Liens signés (migration 0027 : compartiments médias privés). Mêmes règles que les politiques
  // de lecture storage : équipe éditoriale (modérateur et plus) ou média publié et autorisé.
  const signature = (bucket, name, exp) => createHmac('sha256', secret).update(`storage:${bucket}/${name}:${exp}`).digest('base64url');
  const signedPath = (bucket, name, seconds) => {
    const exp = Math.floor(Date.now() / 1000) + Math.min(Math.max(Number(seconds) || 60, 1), 7 * 24 * 3600);
    const enc = name.split('/').map(encodeURIComponent).join('/');
    return `/object/sign/${bucket}/${enc}?token=${exp}.${signature(bucket, name, exp)}`;
  };
  async function mayRead(who, bucket, name) {
    if (!BUCKETS[bucket] || !name.startsWith(BUCKETS[bucket]) || name.includes('..')) return false;
    // Visiteur : has_admin_role n'est pas exécutable par anon, seul le média publié compte.
    const check = who ? `select public.has_admin_role('moderator') or public.media_is_public($1, $2) as ok` : 'select public.media_is_public($1, $2) as ok';
    const [{ ok }] = await run(who?.sub ?? null, check, [bucket, name]);
    if (!ok) return false;
    return (await db.query('select 1 from devlocal.storage where bucket = $1 and path = $2', [bucket, name])).rows.length > 0;
  }
  const notFound = () => new HttpError(400, { statusCode: '404', error: 'not_found', message: 'Object not found' });
  const jsonBody = (raw) => {
    try {
      return raw?.length ? JSON.parse(raw.toString('utf8')) : {};
    } catch {
      throw new HttpError(400, { statusCode: '400', error: 'invalid', message: 'Invalid JSON' });
    }
  };

  async function storage(req, path, raw, who) {
    const signOne = path.match(/^\/object\/sign\/([a-z_]+)\/(.+)$/);
    if (signOne && req.method === 'GET') {
      const [, bucket, encoded] = signOne;
      const name = decodeURIComponent(encoded);
      const token = new URL(req.url, 'http://local').searchParams.get('token') ?? '';
      const [exp, sig] = token.split('.');
      const expected = exp ? signature(bucket, name, exp) : '';
      const good = Boolean(exp && sig) && Number(exp) > Date.now() / 1000 && sig.length === expected.length && timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
      if (!good) throw new HttpError(400, { statusCode: '400', error: 'InvalidSignature', message: 'Invalid or expired signature' });
      const f = (await db.query('select content_type, data from devlocal.storage where bucket = $1 and path = $2', [bucket, name])).rows[0];
      if (!f) throw notFound();
      return { status: 200, raw: Buffer.from(f.data), contentType: f.content_type };
    }
    if (signOne && req.method === 'POST') {
      const [, bucket, encoded] = signOne;
      const name = decodeURIComponent(encoded);
      if (!(await mayRead(who, bucket, name))) throw notFound();
      return { status: 200, json: { signedURL: signedPath(bucket, name, jsonBody(raw).expiresIn) } };
    }
    const signMany = path.match(/^\/object\/sign\/([a-z_]+)$/);
    if (signMany && req.method === 'POST') {
      const bucket = signMany[1];
      const body = jsonBody(raw);
      const paths = Array.isArray(body.paths) ? body.paths.slice(0, 1000).map(String) : [];
      const out = [];
      for (const name of paths) {
        out.push((await mayRead(who, bucket, name))
          ? { path: name, signedURL: signedPath(bucket, name, body.expiresIn), error: null }
          : { path: name, signedURL: null, error: 'Either the object does not exist or you do not have access to it' });
      }
      return { status: 200, json: out };
    }
    const pub = path.match(/^\/object\/public\/([a-z_]+)\/(.+)$/);
    // Compartiments médias privés : aucune lecture par adresse publique (comme Supabase).
    if (pub && BUCKETS[pub[1]]) throw new HttpError(400, { statusCode: '404', error: 'Bucket not found', message: 'Bucket not found' });
    if (pub && req.method === 'GET') {
      const f = (await db.query('select content_type, data from devlocal.storage where bucket = $1 and path = $2', [pub[1], decodeURIComponent(pub[2])])).rows[0];
      if (!f) throw new HttpError(404, { statusCode: '404', error: 'not_found', message: 'Object not found' });
      return { status: 200, raw: Buffer.from(f.data), contentType: f.content_type };
    }
    const up = path.match(/^\/object\/([a-z_]+)\/(.+)$/);
    if (up && (req.method === 'POST' || req.method === 'PUT')) {
      const [, bucket, encoded] = up;
      const name = decodeURIComponent(encoded);
      const deny = () => new HttpError(403, { statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' });
      if (!who || !BUCKETS[bucket] || !name.startsWith(BUCKETS[bucket]) || name.includes('..')) throw deny();
      const [{ ok }] = await run(who.sub, `select public.has_admin_role('admin') as ok`);
      if (!ok) throw deny();
      let bytes = raw;
      let type = req.headers['content-type'] ?? 'application/octet-stream';
      if (type.startsWith('multipart/form-data')) {
        const form = await new Request('http://local/', { method: 'POST', headers: { 'content-type': type }, body: raw }).formData();
        const file = [...form.values()].find((v) => typeof v !== 'string');
        if (!file) throw new HttpError(400, { statusCode: '400', error: 'invalid', message: 'No file' });
        bytes = Buffer.from(await file.arrayBuffer());
        type = file.type || 'application/octet-stream';
      }
      const upsert = req.headers['x-upsert'] === 'true';
      const exists = (await db.query('select 1 from devlocal.storage where bucket = $1 and path = $2', [bucket, name])).rows.length;
      if (exists && !upsert) throw new HttpError(409, { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' });
      await db.query(
        `insert into devlocal.storage (bucket, path, content_type, owner, data) values ($1, $2, $3, $4, $5)
         on conflict (bucket, path) do update set content_type = excluded.content_type, data = excluded.data`,
        [bucket, name, type, who.sub, bytes],
      );
      await db.syncToFs();
      return { status: 200, json: { Key: `${bucket}/${name}`, Id: name } };
    }
    throw new HttpError(404, { statusCode: '404', error: 'not_found', message: 'Not found' });
  }

  // --- HTTP -------------------------------------------------------------------------------
  const allowedOrigin = (o) => (o && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o) ? o : null);
  const server = createServer(async (req, res) => {
    const origin = allowedOrigin(req.headers.origin);
    const cors = origin
      ? {
          'Access-Control-Allow-Origin': origin,
          Vary: 'Origin',
          'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] ?? '*',
          'Access-Control-Expose-Headers': 'Content-Range, X-Supabase-Api-Version',
        }
      : {};
    const send = (status, payload, headers = {}) => {
      res.writeHead(status, { ...cors, ...headers });
      res.end(payload);
    };
    try {
      if (req.headers.origin && !origin) return send(403, 'Origine refusée (backend local : localhost uniquement).');
      if (req.method === 'OPTIONS') return send(204, '');
      const chunks = [];
      let size = 0;
      for await (const c of req) {
        size += c.length;
        if (size > MAX_BODY) throw new HttpError(413, { message: 'Payload too large' });
        chunks.push(c);
      }
      const raw = Buffer.concat(chunks);
      const url = new URL(req.url, `http://${req.headers.host}`);
      const json = () => (raw.length && !(req.headers['content-type'] ?? '').startsWith('multipart/') ? JSON.parse(raw.toString('utf8')) : null);

      let out;
      if (url.pathname === '/' || url.pathname === '/health') {
        out = { status: 200, json: { service: 'backend local (développement)', database: dataDir ? 'disque' : 'mémoire', migrations: boot.applied } };
      } else if (url.pathname.startsWith('/auth/v1')) {
        const data = await auth(req, url, url.pathname.slice(8), json());
        out = { status: data === null ? 204 : 200, json: data ?? undefined };
      } else if (url.pathname.startsWith('/rest/v1')) {
        out = await rest(req, res, url, url.pathname.slice(8), json(), await caller(req));
      } else if (url.pathname.startsWith('/storage/v1')) {
        const who = url.pathname.startsWith('/storage/v1/object/public/') ? null : await caller(req);
        out = await storage(req, url.pathname.slice(11), raw, who);
      } else throw new HttpError(404, { message: 'Not found' });

      if (out.raw) return send(out.status, out.raw, { 'Content-Type': out.contentType, ...(out.headers ?? {}) });
      if (out.json === undefined) return send(out.status, '', out.headers ?? {});
      send(out.status, JSON.stringify(out.json), { 'Content-Type': 'application/json; charset=utf-8', ...(out.headers ?? {}) });
    } catch (e) {
      if (e instanceof HttpError) return send(e.status, JSON.stringify(e.body), { 'Content-Type': 'application/json' });
      if (e instanceof SyntaxError) return send(400, JSON.stringify({ code: 'PGRST102', message: 'Invalid JSON' }), { 'Content-Type': 'application/json' });
      log(`Erreur interne : ${e?.stack ?? e}`);
      send(500, JSON.stringify({ code: 'XX000', message: 'Erreur interne du backend local' }), { 'Content-Type': 'application/json' });
    }
  });
  await new Promise((r) => server.listen(port, host, r));
  const actualPort = server.address().port;
  return {
    url: `http://${host}:${actualPort}`,
    db,
    boot,
    async close() {
      await new Promise((r) => server.close(r));
      await db.close();
    },
  };
}

// --- Ligne de commande ------------------------------------------------------------------
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const dataDir = join(repoRoot, '.localdb');
  if (process.argv.includes('--reset')) {
    if (existsSync(dataDir)) {
      console.log(`Suppression de la base locale de développement : ${dataDir}`);
      rmSync(dataDir, { recursive: true, force: true });
    }
    if (process.argv.includes('--only')) process.exit(0);
  }
  const t0 = Date.now();
  console.log('Backend local : préparation de la base (migrations du dépôt)…');
  const b = await startLocalBackend({ dataDir });
  console.log(`✓ Backend local prêt en ${((Date.now() - t0) / 1000).toFixed(1)} s sur ${b.url}`);
  console.log(b.boot.created ? '  Base créée.' : `  Base existante${b.boot.applied.length ? ` ; migrations appliquées : ${b.boot.applied.join(', ')}` : ''}.`);
  console.log('  Comptes de test : scripts/local-backend/dev-accounts.json');
  console.log('  Jeu : npm run dev:game:local   ·   Back-office : npm run dev:admin:local');
  const stop = async () => {
    await b.close();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
