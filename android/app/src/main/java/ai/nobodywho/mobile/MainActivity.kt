package ai.nobodywho.mobile
import android.content.Intent
import android.os.Bundle
import java.io.File
import org.json.JSONObject
import com.swmansion.rnscreens.fragment.restoration.RNScreensFragmentFactory
import expo.modules.ReactActivityDelegateWrapper

import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

class MainActivity : ReactActivity() {

  /**
   * react-native-screens: screen fragments can't be restored from saved state. When Android
   * recreates the activity (config change while backgrounded, or process death) the
   * FragmentManager would otherwise re-instantiate ScreenStackFragment and crash; the factory
   * swaps in self-removing placeholders and React re-renders the navigation tree.
   */
  override fun onCreate(savedInstanceState: Bundle?) {
    supportFragmentManager.fragmentFactory = RNScreensFragmentFactory()
    writeDemoLaunchArguments(intent)
    super.onCreate(savedInstanceState)
  }

  /**
   * Store screenshots: Maestro's `launchApp: arguments` arrive as intent extras, which JS can't
   * read. Copy the `demo*` ones to filesDir/demo-launch.json (the documents directory of
   * expo-file-system), where services/demo picks them up once. JS ignores the file anywhere but
   * on an emulator.
   */
  private fun writeDemoLaunchArguments(intent: Intent?) {
    val extras = intent?.extras ?: return
    val demo = JSONObject()
    for (key in extras.keySet()) {
      if (key.startsWith("demo")) {
        demo.put(key, extras.getString(key) ?: continue)
      }
    }
    if (demo.length() > 0) {
      runCatching { File(filesDir, "demo-launch.json").writeText(demo.toString()) }
    }
  }

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "reffen"

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
      ReactActivityDelegateWrapper(this, BuildConfig.IS_NEW_ARCHITECTURE_ENABLED, DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled))
}
