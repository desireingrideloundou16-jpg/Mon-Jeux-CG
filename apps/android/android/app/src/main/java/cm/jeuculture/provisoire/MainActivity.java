package cm.jeuculture.provisoire;

import android.content.pm.ActivityInfo;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Plugins propres au jeu, enregistrés AVANT l'initialisation du pont Capacitor.
        registerPlugin(JccAdsPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // Orientation : portrait sur téléphone (interface du jeu conçue pour), libre sur tablette
        // (Android 16+ ignore de toute façon les verrous d'orientation sur les grands écrans).
        boolean tablet = getResources().getConfiguration().smallestScreenWidthDp >= 600;
        setRequestedOrientation(tablet ? ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED : ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
    }
}
