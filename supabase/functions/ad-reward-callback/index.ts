// Fonction Edge : rappel serveur-à-serveur de la régie publicitaire (récompense vérifiée).
//
// AUCUNE régie n'est choisie : le registre VERIFIERS est vide, la fonction répond donc 503 à
// toute requête et n'écrit rien. Quand la régie sera choisie (avec l'accord du porteur du
// projet), ajouter UN adaptateur qui vérifie la signature selon SA documentation officielle,
// puis le déclarer dans VERIFIERS. Ne jamais accepter un rappel non signé, ne jamais simuler
// une publicité vue.
//
// Web et Android (migration 0030) : une régie par plateforme, éventuellement différente. Chaque
// régie appelle SA propre adresse : `.../ad-reward-callback?provider=<id>`. La plateforme n'est
// pas lue dans le rappel : le serveur la déduit de la séance et refuse une régie qui n'est pas
// celle de la plateforme de cette séance (`ad_record_verification`).
//
// Secrets (jamais versionnés, saisis avec `supabase secrets set`) :
//   AD_PROVIDERS                    régies autorisées, séparées par des virgules (ex. « a,b »)
//   AD_CALLBACK_SECRET_<ID>         secret de la régie <ID> (majuscules, - → _), si sa méthode
//                                   de vérification en exige un (certaines utilisent des clés
//                                   publiques publiées par la régie, sans secret partagé)
//   AD_PROVIDER, AD_CALLBACK_SECRET anciens noms (une seule régie), toujours acceptés
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY  fournis automatiquement par Supabase
//
// Déploiement : `supabase functions deploy ad-reward-callback --no-verify-jwt` (la régie
// n'a pas de jeton Supabase ; l'authenticité vient de la signature). Non déployée.
import { createClient } from 'npm:@supabase/supabase-js@2';

/** Résultat d'un rappel authentifié : identifiant d'événement de la régie et séance du jeu. */
export interface VerifiedCallback {
  eventId: string;
  sessionId: string;
}

/** Adaptateur d'une régie : retourne null si la signature ou le contenu sont invalides. */
export interface AdCallbackVerifier {
  readonly provider: string;
  /** false : vérification par clés publiques de la régie (aucun secret partagé). */
  readonly requiresSecret: boolean;
  verify(request: Request, secret: string): Promise<VerifiedCallback | null>;
}

/** Registre des régies prises en charge. VIDE : aucune régie choisie. */
const VERIFIERS: Record<string, AdCallbackVerifier> = {};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** Régies autorisées par les secrets du projet (liste vide : fonction fermée). */
function allowedProviders(): string[] {
  const list = (Deno.env.get('AD_PROVIDERS') ?? '').split(',').map((p) => p.trim()).filter(Boolean);
  const legacy = Deno.env.get('AD_PROVIDER')?.trim();
  return legacy && !list.includes(legacy) ? [...list, legacy] : list;
}

function secretFor(provider: string): string {
  const key = `AD_CALLBACK_SECRET_${provider.toUpperCase().replace(/[^A-Z0-9]/g, '_')}`;
  const own = Deno.env.get(key);
  if (own) return own;
  return Deno.env.get('AD_PROVIDER')?.trim() === provider ? (Deno.env.get('AD_CALLBACK_SECRET') ?? '') : '';
}

Deno.serve(async (request) => {
  const allowed = allowedProviders();
  const asked = new URL(request.url).searchParams.get('provider') ?? (allowed.length === 1 ? allowed[0] : '');
  const provider = allowed.includes(asked) ? asked : '';
  const verifier = provider ? VERIFIERS[provider] : undefined;
  const secret = provider ? secretFor(provider) : '';
  if (!provider || !verifier || (verifier.requiresSecret && !secret)) return json(503, { error: 'provider_not_configured' });
  if (request.method !== 'GET' && request.method !== 'POST') return json(405, { error: 'method_not_allowed' });

  const verified = await verifier.verify(request, secret).catch(() => null);
  if (!verified || !UUID.test(verified.sessionId) || !verified.eventId || verified.eventId.length > 200) {
    return json(401, { error: 'invalid_signature' });
  }
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });
  const { data, error } = await admin.rpc('ad_record_verification', {
    p_provider: provider,
    p_event_id: verified.eventId,
    p_session_id: verified.sessionId,
  });
  // Journal minimal : aucun identifiant de joueur, seulement le résultat.
  if (error) {
    console.warn(JSON.stringify({ fn: 'ad-reward-callback', outcome: 'refused', code: error.message }));
    return json(409, { error: 'refused' });
  }
  console.log(JSON.stringify({ fn: 'ad-reward-callback', outcome: data?.duplicate ? 'duplicate' : 'recorded' }));
  return json(200, { ok: true });
});
