package cm.jeuculture.provisoire;

import static org.junit.Assert.assertNull;

import java.lang.reflect.Field;
import org.junit.Test;

/** Aucune régie intégrée : le pont publicitaire ne doit déclarer aucun fournisseur. */
public class JccAdsPluginTest {

    @Test
    public void noAdProviderIsIntegrated() throws Exception {
        Field f = JccAdsPlugin.class.getDeclaredField("PROVIDER");
        f.setAccessible(true);
        assertNull(f.get(null));
    }
}
