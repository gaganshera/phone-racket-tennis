package tennis.racket

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.InputType
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import kotlin.random.Random

private const val HOLD_MS = 1500L

class MainActivity : Activity() {
    private val main = Handler(Looper.getMainLooper())
    private val saved by lazy { getSharedPreferences("racket", MODE_PRIVATE) }
    private var link: RacketLink? = null
    private var pairing: Pairing? = null
    private var justPaired = false

    private lateinit var page: LinearLayout
    private lateinit var title: TextView
    private lateinit var detail: TextView
    private lateinit var buttons: LinearLayout
    private lateinit var change: TextView

    /** Stays the same for this phone, so corrections made for it still apply next time. */
    private val device: Int by lazy {
        saved.getInt("device", 0).takeIf { it != 0 } ?: Random.nextInt(1, Int.MAX_VALUE).also { saved.edit().putInt("device", it).apply() }
    }

    private val refresh = object : Runnable {
        override fun run() {
            show()
            main.postDelayed(this, 250)
        }
    }

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        buildPage()
        pairing = Pairing.parse(saved.getString("link", null))
        if (state == null) openLink(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        openLink(intent)
    }

    private fun openLink(intent: Intent?) {
        if (intent?.action == Intent.ACTION_VIEW) Pairing.parse(intent.dataString)?.let(::pair)
    }

    override fun onResume() {
        super.onResume()
        connect()
        main.post(refresh)
    }

    override fun onPause() {
        super.onPause()
        main.removeCallbacks(refresh)
        disconnect()
    }

    override fun onWindowFocusChanged(focused: Boolean) {
        super.onWindowFocusChanged(focused)
        if (focused) hideBars()
    }

    /** A grip on the edge must not leave the app while playing. */
    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (pairing == null) @Suppress("DEPRECATION") super.onBackPressed()
    }

    private fun pair(found: Pairing) {
        disconnect()
        pairing = found
        justPaired = true
        saved.edit().putString("link", found.toLink()).apply()
        if (hasWindowFocus()) connect()
    }

    private fun connect() {
        val to = pairing ?: return
        if (link != null) return
        link = RacketLink(this, to, device, justPaired).also { it.start() }
        justPaired = false
    }

    private fun disconnect() {
        link?.stop()
        link = null
    }

    private fun show() {
        if (pairing != null && link == null) connect()
        val paired = pairing
        val colour = when (paired?.player) { 1 -> "#C62828"; 2 -> "#1557B0"; else -> "#17324D" }
        val state = link?.state
        page.setBackgroundColor(if (state == LinkState.CONNECTED) Color.parseColor(colour) else Color.parseColor("#17212B"))
        val name = if (paired?.player == 1) "Red" else "Blue"
        title.text = when {
            paired == null -> "Tennis racket"
            link?.missingSensor == true -> "This phone has no gyroscope"
            state == LinkState.CONNECTED -> "$name\nReady"
            state == LinkState.TAKEN -> "$name is taken"
            else -> "$name\nLooking for the Mac…"
        }
        detail.text = when {
            paired == null -> "Scan the code on the Mac's screen."
            state == LinkState.CONNECTED -> "Hold the phone like a racket handle, with a wrist loop."
            state == LinkState.TAKEN -> "Another phone is playing as $name. Scan the code again to take over."
            else -> "Same Wi-Fi? Is the game running?\n${paired.address}:${paired.port}"
        }
        buttons.visibility = if (paired == null) View.VISIBLE else View.GONE
        change.visibility = if (paired == null) View.GONE else View.VISIBLE
    }

    private fun scan() {
        val options = GmsBarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).enableAutoZoom().build()
        GmsBarcodeScanning.getClient(this, options).startScan()
            .addOnSuccessListener { code ->
                Pairing.parse(code.rawValue)?.let(::pair) ?: tell("That isn't a pairing code. Scan one from the Pair page on the Mac.")
            }
            .addOnFailureListener { tell("The scanner couldn't start (${it.message}). It may still be downloading. You can type the address instead.") }
    }

    private fun typeAddress() {
        val field = EditText(this).apply {
            hint = "192.168.1.7:8001 a1b2c3d4e5f60718 1"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD
        }
        AlertDialog.Builder(this).setTitle("Type the line under the code").setView(field)
            .setPositiveButton("Connect") { _, _ ->
                val parts = field.text.trim().split(Regex("\\s+"))
                Pairing.parse(if (parts.size == 3) "racket://${parts[0]}/?k=${parts[1]}&p=${parts[2]}" else field.text.toString())
                    ?.let(::pair) ?: tell("That doesn't look right. Copy the whole line: address, key and player number.")
            }
            .setNegativeButton("Cancel", null).show()
    }

    private fun tell(text: String) {
        AlertDialog.Builder(this).setMessage(text).setPositiveButton("OK", null).show()
    }

    private fun hideBars() {
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false)
            window.insetsController?.apply {
                hide(WindowInsets.Type.systemBars())
                systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            }
        } else @Suppress("DEPRECATION") {
            window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or View.SYSTEM_UI_FLAG_FULLSCREEN or
                View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_LAYOUT_STABLE or
                View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
        }
    }

    @SuppressLint("ClickableViewAccessibility", "SetTextI18n")
    private fun buildPage() {
        val dp = resources.displayMetrics.density
        fun text(size: Float) = TextView(this).apply { textSize = size; setTextColor(Color.WHITE); gravity = Gravity.CENTER }
        title = text(44f)
        detail = text(18f).apply { setPadding(0, (20 * dp).toInt(), 0, (28 * dp).toInt()) }
        buttons = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            addView(Button(context).apply { text = "Scan the code"; setOnClickListener { scan() } })
            addView(Button(context).apply { text = "Type the address"; setOnClickListener { typeAddress() } })
        }
        // Touches from the grip do nothing. Only a long hold here changes the pairing.
        change = text(15f).apply {
            text = "Hold here to pair again"
            alpha = 0.7f
            setPadding((24 * dp).toInt(), (24 * dp).toInt(), (24 * dp).toInt(), (24 * dp).toInt())
            val unpair = Runnable { disconnect(); pairing = null; saved.edit().remove("link").apply(); show() }
            setOnTouchListener { _, event ->
                when (event.actionMasked) {
                    MotionEvent.ACTION_DOWN -> main.postDelayed(unpair, HOLD_MS)
                    MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> main.removeCallbacks(unpair)
                }
                true
            }
        }
        page = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding((28 * dp).toInt(), (48 * dp).toInt(), (28 * dp).toInt(), (48 * dp).toInt())
            addView(title); addView(detail); addView(buttons); addView(change)
        }
        setContentView(page)
    }
}
