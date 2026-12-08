// Fonction Edge : rappel serveur-à-serveur de la régie publicitaire (récompense vérifiée).
//
// AUCUNE régie n'est choisie : le registre VERIFIERS est vide, la fonction répond donc 503 à
// toute requête et n'écrit rien. Quand la régie sera choisie (avec l'accord du porteur du
// projet), ajouter UN adaptateur qui vérifie la signature selon SA documentation officielle,
// puis le déclarer dans VERIFIERS. Ne jamais accepter un rappel non signé, ne jamais simuler
// une publicité vue.
//
// Secrets (jamais versionnés, saisis avec `supabase secrets set`) :
//   AD_PROVIDER          identifiant de la régie (doit égaler ad_rules.provider en base)
//   AD_CALLBACK_SECRET   secret ou clé de vérification fourni par la régie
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
  verify(request: Request, secret: string): Promise<VerifiedCallback | null>;
}

/** Registre des régies prises en charge. VIDE : aucune régie choisie. */
const VERIFIERS: Record<string, AdCallbackVerifier> = {};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

Deno.serve(async (request) => {
  const provider = Deno.env.get('AD_PROVIDER') ?? '';
  const secret = Deno.env.get('AD_CALLBACK_SECRET') ?? '';
  const verifier = VERIFIERS[provider];
  if (!provider || !secret || !verifier) return json(503, { error: 'provider_not_configured' });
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
