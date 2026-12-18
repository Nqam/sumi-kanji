package com.nqam.sumikanji

import android.annotation.SuppressLint
import android.app.Dialog
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Message
import android.provider.OpenableColumns
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.browser.customtabs.CustomTabColorSchemeParams
import androidx.browser.customtabs.CustomTabsClient
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewAssetLoader
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean

class MainActivity : AppCompatActivity() {

    private lateinit var rootContainer: FrameLayout
    private lateinit var webView: WebView
    private lateinit var assetLoader: WebViewAssetLoader
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    private val prefs by lazy { getSharedPreferences("sumi_backup_prefs", Context.MODE_PRIVATE) }

    private var pendingOpenCallbackId: String? = null
    private var pendingCreateCallbackId: String? = null
    private var pendingCreateJson: String? = null
    private var webFileChooserCallback: ValueCallback<Array<Uri>>? = null
    private var pendingOAuthCallbackId: String? = null
    private var pendingOAuthState: String? = null
    private var oauthInFlight = false
    private var pendingOAuthTimeoutRunnable: Runnable? = null
    private val apkDownloadInFlight = AtomicBoolean(false)

    private val openDocumentLauncher =
        registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
            val cbId = pendingOpenCallbackId
            pendingOpenCallbackId = null
            if (cbId == null) return@registerForActivityResult

            if (uri == null) {
                dispatchCallback(cbId, false, errorJson("Выбор файла отменён"))
                return@registerForActivityResult
            }

            try {
                takePersistableRwPermission(uri)
                val name = resolveDisplayName(uri)
                saveBackupUri(uri, name)
                val content = readTextFromUri(uri)
                val res = JSONObject()
                    .put("fileName", name)
                    .put("content", content ?: JSONObject.NULL)
                dispatchCallback(cbId, true, res.toString())
            } catch (e: Exception) {
                dispatchCallback(cbId, false, errorJson(e.message ?: "Не удалось прочитать файл"))
            }
        }

    private val createDocumentLauncher =
        registerForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
            val cbId = pendingCreateCallbackId
            val json = pendingCreateJson
            pendingCreateCallbackId = null
            pendingCreateJson = null
            if (cbId == null) return@registerForActivityResult

            if (uri == null) {
                dispatchCallback(cbId, false, errorJson("Создание файла отменено"))
                return@registerForActivityResult
            }

            try {
                takePersistableRwPermission(uri)
                val name = resolveDisplayName(uri)
                saveBackupUri(uri, name)
                if (json != null) {
                    writeTextToUri(uri, json)
                }
                val res = JSONObject().put("fileName", name)
                dispatchCallback(cbId, true, res.toString())
            } catch (e: Exception) {
                dispatchCallback(cbId, false, errorJson(e.message ?: "Не удалось создать файл"))
            }
        }

    private val webFileChooserLauncher =
        registerForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
            val cb = webFileChooserCallback
            webFileChooserCallback = null
            cb?.onReceiveValue(uris.toTypedArray())
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)

        // Lock phones (< 600dp smallest width) to portrait; allow rotation on tablets
        val smallestWidthDp = resources.configuration.smallestScreenWidthDp
        requestedOrientation = if (smallestWidthDp < 600) {
            ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        } else {
            ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        }

        val isNightMode =
            (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
                Configuration.UI_MODE_NIGHT_YES
        rootContainer = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor(if (isNightMode) "#131316" else "#FAF8F5"))
        }
        webView = WebView(this)
        rootContainer.addView(
            webView,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        )
        setContentView(rootContainer)

        ViewCompat.setOnApplyWindowInsetsListener(rootContainer) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            v.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, ime.bottom))
            insets
        }

        assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        configureWebView()
        setupBackNavigation()
        handleOAuthIntent(intent)

        webView.loadUrl("https://appassets.androidplatform.net/sumi-kanji/index.html")
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleOAuthIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        val expectedCbId = pendingOAuthCallbackId
        if (oauthInFlight && expectedCbId != null) {
            pendingOAuthTimeoutRunnable?.let { rootContainer.removeCallbacks(it) }
            val runnable = Runnable {
                if (oauthInFlight && pendingOAuthCallbackId == expectedCbId) {
                    pendingOAuthCallbackId = null
                    pendingOAuthState = null
                    oauthInFlight = false
                    pendingOAuthTimeoutRunnable = null
                    dispatchCallback(expectedCbId, false, errorJson("Вход в Google отменён"))
                }
            }
            pendingOAuthTimeoutRunnable = runnable
            rootContainer.postDelayed(runnable, 1000L)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = false
            allowContentAccess = true
            mediaPlaybackRequiresUserGesture = false
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
            setSupportMultipleWindows(true)
            javaScriptCanOpenWindowsAutomatically = true
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            // Remove "; wv" token so Google OAuth works cleanly inside popup WebViews
            userAgentString = userAgentString.replace("; wv", "")
        }

        webView.addJavascriptInterface(SumiJsBridge(), "SumiAndroid")

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest
            ): WebResourceResponse? {
                return assetLoader.shouldInterceptRequest(request.url)
            }

            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest
            ): Boolean {
                val uri = request.url
                val host = uri.host ?: return false
                if (host == "appassets.androidplatform.net") {
                    return false
                }
                openExternalBrowser(uri.toString())
                return true
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView,
                filePathCallback: ValueCallback<Array<Uri>>,
                fileChooserParams: FileChooserParams
            ): Boolean {
                webFileChooserCallback?.onReceiveValue(null)
                webFileChooserCallback = filePathCallback
                return try {
                    webFileChooserLauncher.launch(arrayOf("application/json", "*/*"))
                    true
                } catch (_: Exception) {
                    webFileChooserCallback = null
                    filePathCallback.onReceiveValue(null)
                    false
                }
            }

            override fun onCreateWindow(
                view: WebView,
                isDialog: Boolean,
                isUserGesture: Boolean,
                resultMsg: Message?
            ): Boolean {
                val transport = resultMsg?.obj as? WebView.WebViewTransport ?: return false
                val popupDialog = Dialog(this@MainActivity, android.R.style.Theme_DeviceDefault_NoActionBar)
                val popupWebView = WebView(this@MainActivity).apply {
                    settings.javaScriptEnabled = true
                    settings.domStorageEnabled = true
                    settings.userAgentString = view.settings.userAgentString
                }
                popupWebView.webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(
                        popupView: WebView,
                        req: WebResourceRequest
                    ): Boolean {
                        val host = req.url.host ?: ""
                        // Keep Google OAuth & auth hosts inside popup; send unrelated links to external browser
                        return if (
                            host == "google.com" ||
                            host.endsWith(".google.com") ||
                            host == "googleapis.com" ||
                            host.endsWith(".googleapis.com") ||
                            host == "gstatic.com" ||
                            host.endsWith(".gstatic.com") ||
                            host == "appassets.androidplatform.net"
                        ) {
                            false
                        } else {
                            openExternalBrowser(req.url.toString())
                            popupDialog.dismiss()
                            true
                        }
                    }
                }
                popupWebView.webChromeClient = object : WebChromeClient() {
                    override fun onCloseWindow(window: WebView?) {
                        popupDialog.dismiss()
                    }
                }
                popupDialog.setContentView(popupWebView)
                popupDialog.setOnDismissListener {
                    popupWebView.destroy()
                }
                popupDialog.show()
                transport.webView = popupWebView
                resultMsg.sendToTarget()
                return true
            }
        }
    }

    private fun setupBackNavigation() {
        // Intercept left/right edge-swipe back gestures for in-app navigation without exiting the app
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    webView.evaluateJavascript(
                        "window.__sumiHandleBack && window.__sumiHandleBack();",
                        null
                    )
                }
            }
        })
    }

    private fun takePersistableRwPermission(uri: Uri) {
        val flags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
        try {
            contentResolver.takePersistableUriPermission(uri, flags)
        } catch (_: SecurityException) {
            try {
                contentResolver.takePersistableUriPermission(
                    uri,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION
                )
            } catch (_: SecurityException) {
                // ignore
            }
        }
    }

    private fun saveBackupUri(uri: Uri, name: String) {
        prefs.edit()
            .putString("backup_uri", uri.toString())
            .putString("backup_name", name)
            .apply()
    }

    private fun getSavedBackupUri(): Uri? {
        val raw = prefs.getString("backup_uri", null) ?: return null
        return Uri.parse(raw)
    }

    private fun hasPersistedPermission(uri: Uri): Boolean {
        val persisted = contentResolver.persistedUriPermissions
        return persisted.any { it.uri == uri && it.isReadPermission && it.isWritePermission }
    }

    private fun resolveDisplayName(uri: Uri): String {
        contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
            ?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (idx >= 0) {
                        val name = cursor.getString(idx)
                        if (!name.isNullOrBlank()) return name
                    }
                }
            }
        return uri.lastPathSegment?.substringAfterLast('/') ?: "sumi-kanji-backup.json"
    }

    private fun readTextFromUri(uri: Uri): String? {
        return contentResolver.openInputStream(uri)?.bufferedReader(Charsets.UTF_8)?.use {
            it.readText()
        }
    }

    private fun writeTextToUri(uri: Uri, content: String) {
        contentResolver.openOutputStream(uri, "wt")?.bufferedWriter(Charsets.UTF_8)?.use {
            it.write(content)
        } ?: throw IllegalStateException("Не удалось открыть файл для записи")
    }

    private fun openExternalBrowser(url: String) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
        } catch (_: Exception) {
            // ignore
        }
    }

    private fun handleOAuthIntent(intent: Intent?) {
        val data = intent?.data ?: return
        if (data.scheme != "sumikanji" || data.host != "oauth-callback") return

        pendingOAuthTimeoutRunnable?.let { rootContainer.removeCallbacks(it) }
        pendingOAuthTimeoutRunnable = null
        val cbId = pendingOAuthCallbackId
        val expectedState = pendingOAuthState
        pendingOAuthCallbackId = null
        pendingOAuthState = null
        oauthInFlight = false
        if (cbId == null) return

        val returnedState = data.getQueryParameter("state")
        if (!expectedState.isNullOrEmpty() && returnedState != expectedState) {
            dispatchCallback(cbId, false, errorJson("Несовпадение параметра безопасности OAuth (state)"))
            return
        }

        val fragmentParams = parseFragmentParams(data.encodedFragment)
        val accessToken = data.getQueryParameter("access_token") ?: fragmentParams["access_token"]
        val expiresIn = (data.getQueryParameter("expires_in") ?: fragmentParams["expires_in"])
            ?.toIntOrNull() ?: 3600
        val error = data.getQueryParameter("error") ?: fragmentParams["error"]

        if (!accessToken.isNullOrBlank()) {
            val res = JSONObject()
                .put("accessToken", accessToken)
                .put("expiresIn", expiresIn)
            dispatchCallback(cbId, true, res.toString())
        } else {
            val msg = when (error) {
                null, "", "cancelled", "access_denied" -> "Авторизация Google Диска отменена"
                else -> "Ошибка Google OAuth: $error"
            }
            dispatchCallback(cbId, false, errorJson(msg))
        }
    }

    private fun parseFragmentParams(encodedFragment: String?): Map<String, String> {
        if (encodedFragment.isNullOrBlank()) return emptyMap()
        val map = mutableMapOf<String, String>()
        for (pair in encodedFragment.split('&')) {
            val idx = pair.indexOf('=')
            if (idx > 0) {
                val k = Uri.decode(pair.substring(0, idx))
                val v = Uri.decode(pair.substring(idx + 1))
                map[k] = v
            }
        }
        return map
    }

    private fun dispatchCallback(callbackId: String, ok: Boolean, payloadJson: String) {
        val cbLiteral = JSONObject.quote(callbackId)
        val payloadLiteral = JSONObject.quote(payloadJson)
        runOnUiThread {
            if (isDestroyed || isFinishing) return@runOnUiThread
            webView.evaluateJavascript(
                "window.__sumiAndroidCallback && window.__sumiAndroidCallback($cbLiteral, $ok, $payloadLiteral);",
                null
            )
        }
    }

    private fun dispatchUpdateProgress(progress: Int, status: String, message: String? = null) {
        val statusLiteral = JSONObject.quote(status)
        val msgLiteral = if (message != null) JSONObject.quote(message) else "undefined"
        runOnUiThread {
            if (isDestroyed || isFinishing) return@runOnUiThread
            webView.evaluateJavascript(
                "window.__sumiUpdateProgress && window.__sumiUpdateProgress($progress, $statusLiteral, $msgLiteral);",
                null
            )
        }
    }

    private fun errorJson(message: String): String {
        return JSONObject().put("error", message).toString()
    }

    override fun onDestroy() {
        pendingOAuthTimeoutRunnable?.let { rootContainer.removeCallbacks(it) }
        pendingOAuthTimeoutRunnable = null
        scope.cancel()
        webView.destroy()
        super.onDestroy()
    }

    inner class SumiJsBridge {

        @JavascriptInterface
        fun getAppVersion(): String {
            return try {
                val pInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    packageManager.getPackageInfo(
                        packageName,
                        PackageManager.PackageInfoFlags.of(0)
                    )
                } else {
                    @Suppress("DEPRECATION")
                    packageManager.getPackageInfo(packageName, 0)
                }
                pInfo.versionName ?: "1.0.0"
            } catch (_: Exception) {
                "1.0.0"
            }
        }

        @JavascriptInterface
        fun setSystemBarTheme(isDark: Boolean) {
            runOnUiThread {
                val bgColor = Color.parseColor(if (isDark) "#131316" else "#FAF8F5")
                rootContainer.setBackgroundColor(bgColor)
                val controller = WindowInsetsControllerCompat(window, window.decorView)
                controller.isAppearanceLightStatusBars = !isDark
                controller.isAppearanceLightNavigationBars = !isDark
            }
        }

        @JavascriptInterface
        fun checkBackupFile(): String {
            val uri = getSavedBackupUri()
            val name = prefs.getString("backup_name", "") ?: ""
            if (uri == null || !hasPersistedPermission(uri)) {
                return JSONObject().put("status", "none").put("fileName", "").toString()
            }
            return JSONObject().put("status", "granted").put("fileName", name).toString()
        }

        @JavascriptInterface
        fun readBackupFile(): String {
            val uri = getSavedBackupUri() ?: return ""
            if (!hasPersistedPermission(uri)) return ""
            val name = prefs.getString("backup_name", "") ?: resolveDisplayName(uri)
            return try {
                val content = readTextFromUri(uri)
                JSONObject()
                    .put("fileName", name)
                    .put("content", content ?: JSONObject.NULL)
                    .toString()
            } catch (_: Exception) {
                ""
            }
        }

        @JavascriptInterface
        fun writeBackupFile(jsonContent: String): String {
            val uri = getSavedBackupUri() ?: return ""
            if (!hasPersistedPermission(uri)) return ""
            val name = prefs.getString("backup_name", "") ?: resolveDisplayName(uri)
            return try {
                writeTextToUri(uri, jsonContent)
                JSONObject().put("fileName", name).toString()
            } catch (e: Exception) {
                JSONObject().put("error", e.message ?: "Ошибка записи файла").toString()
            }
        }

        @JavascriptInterface
        fun clearBackupFile() {
            prefs.edit().remove("backup_uri").remove("backup_name").apply()
        }

        @JavascriptInterface
        fun pickOpenBackupFile(callbackId: String) {
            runOnUiThread {
                pendingOpenCallbackId?.let {
                    dispatchCallback(it, false, errorJson("Выбор файла отменён"))
                }
                pendingOpenCallbackId = callbackId
                openDocumentLauncher.launch(arrayOf("application/json", "*/*"))
            }
        }

        @JavascriptInterface
        fun pickCreateBackupFile(callbackId: String, jsonContent: String, suggestedName: String) {
            runOnUiThread {
                pendingCreateCallbackId?.let {
                    dispatchCallback(it, false, errorJson("Создание файла отменено"))
                }
                pendingCreateCallbackId = callbackId
                pendingCreateJson = jsonContent
                createDocumentLauncher.launch(suggestedName.ifBlank { "sumi-kanji-backup.json" })
            }
        }

        @JavascriptInterface
        fun openExternalUrl(url: String) {
            runOnUiThread {
                openExternalBrowser(url)
            }
        }

        @JavascriptInterface
        fun startGoogleOAuth(callbackId: String, clientId: String) {
            runOnUiThread {
                pendingOAuthTimeoutRunnable?.let { rootContainer.removeCallbacks(it) }
                pendingOAuthTimeoutRunnable = null
                pendingOAuthCallbackId?.let {
                    dispatchCallback(it, false, errorJson("Вход в Google перезапущен"))
                }
                val state = UUID.randomUUID().toString()
                pendingOAuthCallbackId = callbackId
                pendingOAuthState = state
                oauthInFlight = true
                val bridgeUri = Uri.parse("https://nqam.github.io/sumi-kanji/oauth-bridge.html")
                    .buildUpon()
                    .appendQueryParameter("client_id", clientId.trim())
                    .appendQueryParameter("state", state)
                    .build()
                try {
                    val customTabsPkg = CustomTabsClient.getPackageName(this@MainActivity, null)
                    val colorParams = CustomTabColorSchemeParams.Builder()
                        .setToolbarColor(Color.parseColor("#FAF8F5"))
                        .build()
                    val customTabsIntent = CustomTabsIntent.Builder()
                        .setShowTitle(true)
                        .setDefaultColorSchemeParams(colorParams)
                        .build()
                    if (!customTabsPkg.isNullOrBlank()) {
                        customTabsIntent.intent.setPackage(customTabsPkg)
                    }
                    customTabsIntent.launchUrl(this@MainActivity, bridgeUri)
                } catch (e: Exception) {
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, bridgeUri))
                    } catch (fallbackErr: Exception) {
                        pendingOAuthCallbackId = null
                        pendingOAuthState = null
                        oauthInFlight = false
                        dispatchCallback(
                            callbackId,
                            false,
                            errorJson(fallbackErr.message ?: e.message ?: "Не удалось открыть браузер")
                        )
                    }
                }
            }
        }

        @JavascriptInterface
        fun downloadAndInstallApk(callbackId: String, apkUrl: String, fileName: String) {
            if (!apkDownloadInFlight.compareAndSet(false, true)) {
                dispatchCallback(callbackId, false, errorJson("Загрузка обновления уже выполняется"))
                return
            }
            scope.launch {
                try {
                    val apkFile = withContext(Dispatchers.IO) {
                        val updatesDir = File(cacheDir, "updates").apply { mkdirs() }
                        updatesDir.listFiles()?.forEach { f ->
                            if (f.isFile) f.delete()
                        }
                        val safeName = fileName.replace(Regex("[^a-zA-Z0-9._-]"), "_").ifBlank { "sumi-update.apk" }
                        val targetFile = File(updatesDir, safeName)
                        val partFile = File(updatesDir, "$safeName.part")

                        var currentUrl = apkUrl
                        var conn: HttpURLConnection? = null
                        var redirects = 0
                        while (redirects < 6) {
                            conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                                instanceFollowRedirects = true
                                connectTimeout = 15000
                                readTimeout = 30000
                                setRequestProperty("User-Agent", "SumiKanji-Android")
                            }
                            val code = conn.responseCode
                            if (code in 300..399) {
                                val location = conn.getHeaderField("Location")
                                conn.disconnect()
                                conn = null
                                if (location.isNullOrBlank()) {
                                    throw IllegalStateException("Пустой редирект при загрузке APK")
                                }
                                currentUrl = URL(URL(currentUrl), location).toString()
                                redirects += 1
                            } else {
                                break
                            }
                        }

                        val activeConn = conn ?: throw IllegalStateException("Слишком много редиректов при загрузке APK")
                        if (activeConn.responseCode !in 200..299) {
                            val code = activeConn.responseCode
                            activeConn.disconnect()
                            throw IllegalStateException("HTTP $code при загрузке APK")
                        }

                        val totalBytes = activeConn.contentLengthLong
                        var downloaded = 0L
                        var lastPct = -1

                        try {
                            activeConn.inputStream.use { input ->
                                FileOutputStream(partFile).use { output ->
                                    val buffer = ByteArray(16 * 1024)
                                    while (true) {
                                        coroutineContext.ensureActive()
                                        val read = input.read(buffer)
                                        if (read <= 0) break
                                        output.write(buffer, 0, read)
                                        downloaded += read
                                        val pct = if (totalBytes > 0) {
                                            ((downloaded * 100) / totalBytes).toInt().coerceIn(0, 100)
                                        } else {
                                            -1
                                        }
                                        if (pct != lastPct) {
                                            lastPct = pct
                                            dispatchUpdateProgress(pct, "downloading")
                                        }
                                    }
                                }
                            }
                        } finally {
                            activeConn.disconnect()
                        }

                        if (targetFile.exists()) targetFile.delete()
                        if (!partFile.renameTo(targetFile)) {
                            partFile.delete()
                            throw IllegalStateException("Не удалось сохранить файл APK")
                        }
                        targetFile
                    }

                    dispatchUpdateProgress(100, "installing")
                    val contentUri = FileProvider.getUriForFile(
                        this@MainActivity,
                        "${packageName}.fileprovider",
                        apkFile
                    )
                    val installIntent = Intent(Intent.ACTION_VIEW).apply {
                        setDataAndType(contentUri, "application/vnd.android.package-archive")
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                    startActivity(installIntent)
                    dispatchCallback(callbackId, true, "{}")
                } catch (e: Exception) {
                    val msg = e.message ?: "Не удалось загрузить обновление"
                    dispatchUpdateProgress(0, "error", msg)
                    dispatchCallback(callbackId, false, errorJson(msg))
                } finally {
                    apkDownloadInFlight.set(false)
                }
            }
        }
    }
}
