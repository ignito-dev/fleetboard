package dev.ignito.fleetboard

import android.app.Activity
import android.app.UiModeManager
import android.content.res.Configuration
import android.graphics.Color
import android.os.*
import android.view.*
import android.view.inputmethod.InputMethodManager
import android.webkit.*
import android.widget.*
import java.util.concurrent.Executors

class MainActivity : Activity() {
    private val preferences by lazy { getSharedPreferences("display", MODE_PRIVATE) }
    private val tv by lazy {
        getSystemService(UiModeManager::class.java).currentModeType == Configuration.UI_MODE_TYPE_TELEVISION ||
            packageManager.hasSystemFeature("amazon.hardware.fire_tv")
    }
    private val network = Executors.newSingleThreadExecutor()
    private val ui = Handler(Looper.getMainLooper())
    private lateinit var wall: WebView
    private lateinit var panel: View
    private lateinit var status: TextView
    private lateinit var field: EditText
    private lateinit var connect: Button
    private lateinit var search: Button
    private lateinit var manual: Button
    private lateinit var save: Button
    private lateinit var forget: Button
    private var candidate: String? = null
    private var current: String? = null
    private var generation = 0
    private var failed = false
    private val retry = Runnable { current?.let { openWall(it) } }

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        setContentView(R.layout.main)
        wall = findViewById(R.id.wall)
        panel = findViewById(R.id.panel)
        status = findViewById(R.id.status)
        field = findViewById(R.id.address)
        connect = findViewById(R.id.connect)
        search = findViewById(R.id.search)
        manual = findViewById(R.id.manual)
        save = findViewById(R.id.save)
        forget = findViewById(R.id.forget)
        wall.setBackgroundColor(Color.rgb(10, 10, 11))
        wall.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mediaPlaybackRequiresUserGesture = true
        }
        wall.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, url: String): Boolean =
                !url.startsWith("$current/")

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) unavailable()
            }

            override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, error: WebResourceResponse) {
                if (request.isForMainFrame) unavailable()
            }

            override fun onPageFinished(view: WebView, url: String) {
                if (!failed && url.startsWith("$current/") && panel.visibility == View.GONE) {
                    preferences.edit().putString("hub", current).apply()
                    CookieManager.getInstance().flush()
                }
            }
        }
        connect.setOnClickListener { candidate?.let { openWall(it) } }
        search.setOnClickListener { discover() }
        manual.setOnClickListener {
            showPanel("Enter the hub address, including its port.", null, true)
            field.requestFocus()
            getSystemService(InputMethodManager::class.java).showSoftInput(field, 0)
        }
        save.setOnClickListener {
            val url = origin(field.text.toString().trim())
            if (url != null) openWall(url) else field.error = "Enter an HTTP or HTTPS address and port."
        }
        field.setOnEditorActionListener { _, _, _ -> save.performClick() }
        forget.setOnClickListener {
            current = null
            preferences.edit().remove("hub").apply()
            wall.stopLoading()
            wall.loadUrl("about:blank")
            wall.clearHistory()
            field.text.clear()
            WebStorage.getInstance().deleteAllData()
            CookieManager.getInstance().removeAllCookies { CookieManager.getInstance().flush() }
            discover()
        }
        wall.setOnLongClickListener { menu(); true }
        preferences.getString("hub", null)?.let { openWall(it) } ?: discover()
    }

    private fun showPanel(message: String, url: String?, typing: Boolean = false) {
        generation++
        ui.removeCallbacks(retry)
        candidate = url
        wall.visibility = View.GONE
        panel.visibility = View.VISIBLE
        status.text = if (url == null) message else "$message\n$url"
        connect.visibility = if (url != null) View.VISIBLE else View.GONE
        search.visibility = if (typing) View.GONE else View.VISIBLE
        manual.visibility = search.visibility
        field.visibility = if (typing) View.VISIBLE else View.GONE
        save.visibility = field.visibility
        forget.visibility = if (!typing && current != null) View.VISIBLE else View.GONE
        if (url != null) connect.requestFocus() else if (!typing) search.requestFocus()
    }

    private fun discover() {
        showPanel("Looking for Fleetboard on this network…", null)
        val attempt = generation
        network.execute {
            val url = runCatching { findHub() }.getOrNull()
            runOnUiThread {
                if (generation != attempt || isDestroyed) return@runOnUiThread
                if (url != null) showPanel("Found a hub. Check the address before connecting.", url)
                else showPanel("No hub found. Check Wi-Fi or enter the address.", null)
            }
        }
    }

    private fun menu() = showPanel("Hub settings", current)

    private fun openWall(url: String) {
        generation++
        ui.removeCallbacks(retry)
        getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(field.windowToken, 0)
        current = url
        failed = false
        panel.visibility = View.GONE
        wall.visibility = View.VISIBLE
        wall.requestFocus()
        wall.loadUrl(url + if (tv) "/?tv" else "/")
    }

    private fun unavailable() {
        if (current == null || panel.visibility != View.GONE) return
        failed = true
        showPanel("Waiting for the hub. Retrying in 5 seconds…", current)
        ui.postDelayed(retry, 5000)
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
        if (keyCode == KeyEvent.KEYCODE_MENU || keyCode == KeyEvent.KEYCODE_SETTINGS) {
            menu()
            return true
        }
        return super.onKeyDown(keyCode, event)
    }

    override fun onBackPressed() {
        when {
            panel.visibility == View.GONE || field.visibility == View.VISIBLE -> menu()
            else -> finish()
        }
    }

    @Suppress("DEPRECATION")
    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_FULLSCREEN or
            View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
    }

    override fun onPause() {
        CookieManager.getInstance().flush()
        wall.onPause()
        super.onPause()
    }

    override fun onResume() { super.onResume(); wall.onResume() }

    override fun onDestroy() {
        generation++
        network.shutdownNow()
        ui.removeCallbacksAndMessages(null)
        wall.destroy()
        super.onDestroy()
    }
}
