package bo.rindeya.app;

import android.app.Activity;
import android.content.*;
import android.content.pm.*;
import android.graphics.Color;
import android.net.Uri;
import android.os.*;
import android.view.Gravity;
import android.widget.*;
import android.support.customtabs.ICustomTabsCallback;
import android.support.customtabs.ICustomTabsService;
import java.util.List;

/** Opens the official HTTPS PWA in the user's browser using the Custom Tabs/TWA protocol. */
public final class LauncherActivity extends Activity {
  private static final Uri SITE = Uri.parse("https://rindeya-beta.onrender.com/");
  private static final String SERVICE = "android.support.customtabs.action.CustomTabsService";
  private final Handler handler = new Handler(Looper.getMainLooper());
  private boolean bound, launched, left, active = true;
  private TextView status;
  private String provider;
  private final ICustomTabsCallback.Stub callback = new ICustomTabsCallback.Stub() {
    public void onNavigationEvent(int event, Bundle extras) {}
    public void extraCallback(String name, Bundle args) {}
    public Bundle extraCallbackWithResult(String name, Bundle args) { return null; }
    public void onMessageChannelReady(Bundle extras) {}
    public void onPostMessage(String message, Bundle extras) {}
    public void onRelationshipValidationResult(int relation, Uri origin, boolean result, Bundle extras) {}
    public void onActivityResized(int height, int width, Bundle extras) {}
    public void onWarmupCompleted(Bundle extras) {}
    public void onActivityLayout(int l,int t,int r,int b,int state,Bundle extras) {}
    public void onMinimized(Bundle extras) {}
    public void onUnminimized(Bundle extras) {}
  };
  private final Runnable timeout = () -> openBrowser();
  private final ServiceConnection connection = new ServiceConnection() {
    public void onServiceConnected(ComponentName name, IBinder service) {
      new Thread(() -> {
        boolean ok = false;
        try {
          ICustomTabsService tabs = ICustomTabsService.Stub.asInterface(service);
          tabs.warmup(0L); ok = tabs.newSession(callback);
        } catch (RemoteException | RuntimeException ignored) {}
        final boolean ready = ok;
        handler.post(() -> { if (ready) openTrustedTab(name.getPackageName()); else openBrowser(); });
      }, "RindeYa-browser").start();
    }
    public void onServiceDisconnected(ComponentName name) { openBrowser(); }
  };
  @Override public void onCreate(Bundle state) {
    super.onCreate(state);
    getWindow().setStatusBarColor(0xff245a4f); getWindow().setNavigationBarColor(0xff245a4f);
    LinearLayout layout = new LinearLayout(this);
    layout.setGravity(Gravity.CENTER); layout.setOrientation(LinearLayout.VERTICAL);
    layout.setBackgroundColor(0xff245a4f);
    status = new TextView(this); status.setText("Abriendo RindeYa…");
    status.setTextColor(Color.WHITE); status.setTextSize(19);
    layout.addView(status); setContentView(layout);
    if (state != null && state.getBoolean("opened")) { finish(); return; }
    start();
  }
  private void start() {
    try {
      PackageManager pm = getPackageManager();
      Intent web = new Intent(Intent.ACTION_VIEW, SITE).addCategory(Intent.CATEGORY_BROWSABLE);
      ResolveInfo preferred = pm.resolveActivity(web, PackageManager.MATCH_DEFAULT_ONLY);
      List<ResolveInfo> candidates = pm.queryIntentServices(new Intent(SERVICE), 0);
      if (preferred != null && preferred.activityInfo != null) {
        String p = preferred.activityInfo.packageName;
        for (ResolveInfo item : candidates) if (item.serviceInfo != null && p.equals(item.serviceInfo.packageName)) { provider = p; break; }
      }
      if (provider == null && !candidates.isEmpty() && candidates.get(0).serviceInfo != null) provider = candidates.get(0).serviceInfo.packageName;
      if (provider == null) { openBrowser(); return; }
      bound = bindService(new Intent(SERVICE).setPackage(provider), connection, Context.BIND_AUTO_CREATE);
      if (bound) handler.postDelayed(timeout, 3500); else openBrowser();
    } catch (RuntimeException ignored) { openBrowser(); }
  }
  private void openTrustedTab(String browser) {
    if (!active || launched) return;
    handler.removeCallbacks(timeout);
    // Official AndroidX Custom Tabs session binder; browser verifies the site association
    // before displaying a toolbar-free Trusted Web Activity, otherwise uses a Custom Tab.
    Intent intent = new Intent(Intent.ACTION_VIEW, SITE).setPackage(browser);
    Bundle extras = new Bundle();
    extras.putBinder("android.support.customtabs.extra.SESSION", callback.asBinder());
    intent.putExtras(extras);
    intent.putExtra("android.support.customtabs.extra.LAUNCH_AS_TRUSTED_WEB_ACTIVITY", true);
    intent.putExtra("android.support.customtabs.extra.TOOLBAR_COLOR", 0xff245a4f);
    try { launched = true; startActivity(intent); }
    catch (ActivityNotFoundException | SecurityException e) { launched = false; openBrowser(); }
  }
  private void openBrowser() {
    if (!active || launched) return;
    handler.removeCallbacks(timeout);
    try { launched = true; startActivity(new Intent(Intent.ACTION_VIEW, SITE)); }
    catch (ActivityNotFoundException | SecurityException e) {
      launched = false; status.setText("Instala o actualiza un navegador para abrir RindeYa.");
    }
  }
  @Override protected void onPause() { super.onPause(); if (launched) left = true; }
  @Override protected void onResume() { super.onResume(); if (left && launched) finish(); }
  @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); b.putBoolean("opened", launched); }
  @Override protected void onDestroy() {
    active = false; handler.removeCallbacks(timeout);
    if (bound) { try { unbindService(connection); } catch (IllegalArgumentException ignored) {} }
    super.onDestroy();
  }
}
