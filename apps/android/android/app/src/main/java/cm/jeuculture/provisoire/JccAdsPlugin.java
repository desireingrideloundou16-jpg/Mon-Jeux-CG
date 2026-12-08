package cm.jeuculture.provisoire;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Pont publicitaire natif (contrat : apps/game/src/ads/androidBridge.ts).
 *
 * AUCUNE RÉGIE N'EST CHOISIE : `getProvider` renvoie null, le jeu n'expose donc pas le pont et
 * n'affiche aucune publicité. Aucun SDK publicitaire n'est inclus, aucune clé ni identifiant.
 *
 * Pour intégrer la régie retenue (avec l'accord du porteur du projet) :
 * 1. ajouter son SDK dans app/build.gradle (version conforme au programme Familles si
 *    l'audience comprend des enfants) ;
 * 2. PROVIDER = identifiant identique au réglage serveur `ad_platforms.android.provider` ;
 * 3. initialize : appliquer childDirected / underAgeOfConsent / maxAdContentRating /
 *    personalizedAllowed AVANT toute requête, recueillir le consentement (CMP de la régie),
 *    utiliser les identifiants de TEST tant que mode = "test" ;
 * 4. showRewarded : passer sessionId comme « custom data » du rappel serveur signé et ne JAMAIS
 *    créditer de récompense ici (le serveur crédite après vérification) ;
 * 5. showBanner : bannière ancrée en bas, renvoyer sa hauteur en dp ; hideBanner : la retirer.
 */
@CapacitorPlugin(name = "JccAds")
public class JccAdsPlugin extends Plugin {

    /** Régie intégrée dans l'application : null tant qu'aucune n'est choisie. */
    private static final String PROVIDER = null;

    @PluginMethod
    public void getProvider(PluginCall call) {
        JSObject r = new JSObject();
        r.put("provider", PROVIDER);
        call.resolve(r);
    }

    @PluginMethod
    public void initialize(PluginCall call) {
        JSObject r = new JSObject();
        r.put("ok", false);
        call.resolve(r);
    }

    @PluginMethod
    public void showRewarded(PluginCall call) {
        JSObject r = new JSObject();
        r.put("outcome", "unavailable");
        r.put("started", false);
        call.resolve(r);
    }

    @PluginMethod
    public void showInterstitial(PluginCall call) {
        JSObject r = new JSObject();
        r.put("outcome", "unavailable");
        call.resolve(r);
    }

    @PluginMethod
    public void showBanner(PluginCall call) {
        JSObject r = new JSObject();
        r.put("shown", false);
        r.put("heightDp", 0);
        call.resolve(r);
    }

    @PluginMethod
    public void hideBanner(PluginCall call) {
        call.resolve();
    }
}
