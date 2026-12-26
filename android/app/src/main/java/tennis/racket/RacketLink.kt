package tennis.racket

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiManager
import android.os.BatteryManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.Process
import android.os.SystemClock
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import org.json.JSONObject
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.SocketTimeoutException
import java.nio.ByteBuffer
import kotlin.math.abs
import kotlin.random.Random

enum class LinkState { SEARCHING, CONNECTED, TAKEN }

/** Sends every gyroscope reading to the Mac the moment it arrives, and answers what the Mac asks. */
class RacketLink(private val context: Context, private val pairing: Pairing, private val device: Int, private var claim: Boolean) {
    private val sensors = context.getSystemService(SensorManager::class.java)
    private val gyroscope: Sensor? = sensors.getDefaultSensor(Sensor.TYPE_GYROSCOPE)
    private val accelerometer: Sensor? = sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)
    private val connectivity = context.getSystemService(ConnectivityManager::class.java)
    private val vibrator = if (Build.VERSION.SDK_INT >= 31) context.getSystemService(VibratorManager::class.java).defaultVibrator
        else @Suppress("DEPRECATION") context.getSystemService(Vibrator::class.java)
    private val wifiLock = context.applicationContext.getSystemService(WifiManager::class.java)
        .createWifiLock(WifiManager.WIFI_MODE_FULL_LOW_LATENCY, "racket").apply { setReferenceCounted(false) }

    /** New each time sending starts, so the Mac knows the reading numbers began again. */
    private val run = Random.nextInt(0x10000)
    private val sensorThread = HandlerThread("sensors", Process.THREAD_PRIORITY_URGENT_DISPLAY)
    private var receiveThread: Thread? = null
    @Volatile private var socket: DatagramSocket? = null
    @Volatile private var open = false
    @Volatile private var lastHeard = 0L
    @Volatile private var taken = false
    @Volatile private var target: InetAddress? = null
    /** True if sensor times count sleep, as Android says they should. Some phones use the clock that stops in sleep. */
    @Volatile private var countsSleep = true

    val missingSensor get() = gyroscope == null || accelerometer == null
    val state get() = when {
        SystemClock.elapsedRealtime() - lastHeard > 1500 -> LinkState.SEARCHING
        taken -> LinkState.TAKEN
        else -> LinkState.CONNECTED
    }

    private val listener = object : SensorEventListener {
        private val recent = ByteArray(Messages.READING_BYTES * Messages.READINGS_PER_MESSAGE)
        private val message = ByteBuffer.allocate(Messages.HEADER_BYTES + 5 + recent.size)
        private val acceleration = FloatArray(3)
        private var haveAcceleration = false
        private var count = 0

        override fun onSensorChanged(event: SensorEvent) {
            if (event.sensor.type == Sensor.TYPE_ACCELEROMETER) {
                event.values.copyInto(acceleration, 0, 0, 3)
                haveAcceleration = true
                return
            }
            if (!haveAcceleration) return
            if (count % 200 == 0) {
                countsSleep = abs(SystemClock.elapsedRealtimeNanos() - event.timestamp) <= abs(System.nanoTime() - event.timestamp)
            }
            val size = Messages.READING_BYTES
            recent.copyInto(recent, 0, size)
            ByteBuffer.wrap(recent, recent.size - size, size).apply {
                putLong(event.timestamp)
                for (i in 0..2) putFloat(event.values[i])
                for (i in 0..2) putFloat(acceleration[i])
            }
            val filled = minOf(count + 1, Messages.READINGS_PER_MESSAGE)
            Messages.header(message, Messages.MOTION, pairing, device, run)
                .putInt(count).put(filled.toByte()).put(recent, recent.size - filled * size, filled * size)
            count++
            send(message)
        }

        override fun onAccuracyChanged(sensor: Sensor, accuracy: Int) = Unit
    }

    /** Sends through Wi-Fi even if the phone prefers mobile data. */
    private val wifi = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            runCatching { socket?.let(network::bindSocket) }
        }
    }

    private val hello = object : Runnable {
        override fun run() {
            sayHello()
            handler.postDelayed(this, if (state == LinkState.CONNECTED) 2000 else 400)
        }
    }
    private lateinit var handler: Handler

    fun start() {
        if (open || missingSensor) return
        open = true
        socket = DatagramSocket().apply { soTimeout = 1000 }
        wifiLock.acquire()
        connectivity.registerNetworkCallback(NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).build(), wifi)
        sensorThread.start()
        handler = Handler(sensorThread.looper)
        // Exactly 200 a second from both phones, so they are treated alike. The 0 means: never save readings up.
        sensors.registerListener(listener, accelerometer, 5000, 0, handler)
        sensors.registerListener(listener, gyroscope, 5000, 0, handler)
        handler.post(hello)
        receiveThread = Thread(::receive, "receive").apply { priority = Thread.MAX_PRIORITY; start() }
    }

    fun stop() {
        if (!open) return
        open = false
        sensors.unregisterListener(listener)
        handler.removeCallbacksAndMessages(null)
        sensorThread.quitSafely()
        socket?.close()
        runCatching { connectivity.unregisterNetworkCallback(wifi) }
        if (wifiLock.isHeld) wifiLock.release()
    }

    private fun sayHello() {
        val battery = context.getSystemService(BatteryManager::class.java).getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
        val info = JSONObject()
            .put("model", "${Build.MANUFACTURER} ${Build.MODEL}").put("android", Build.VERSION.RELEASE).put("battery", battery)
            .put("gyroscope", gyroscope!!.name).put("accelerometer", accelerometer!!.name)
            .put("gyroscopeRange", gyroscope.maximumRange.toDouble()).put("accelerometerRange", accelerometer.maximumRange.toDouble())
            .put("claim", claim).toString().toByteArray()
        send(Messages.header(ByteBuffer.allocate(Messages.HEADER_BYTES + info.size), Messages.HELLO, pairing, device, run).put(info))
    }

    /** Never called on the main thread. A lost message is fine; the next one repeats it. */
    private fun send(message: ByteBuffer) {
        runCatching {
            val to = target ?: InetAddress.getByName(pairing.address).also { target = it }
            socket?.send(DatagramPacket(message.array(), message.position(), to, pairing.port))
        }
    }

    private fun receive() {
        Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_DISPLAY)
        val packet = DatagramPacket(ByteArray(512), 512)
        val answer = ByteBuffer.allocate(Messages.HEADER_BYTES + 12)
        var lastBuzz = -1
        while (open) {
            try {
                packet.length = 512
                socket?.receive(packet) ?: return
                val body = ByteBuffer.wrap(packet.data, 0, packet.length)
                when (Messages.read(body, pairing, device, run)) {
                    Messages.CLOCK_QUESTION -> {
                        val now = if (countsSleep) SystemClock.elapsedRealtimeNanos() else System.nanoTime()
                        send(Messages.header(answer, Messages.CLOCK_ANSWER, pairing, device, run).putInt(body.getInt()).putLong(now))
                    }
                    Messages.BUZZ -> {
                        // Sent three times in case one is lost. Buzz once.
                        val id = body.getInt()
                        if (id != lastBuzz) {
                            lastBuzz = id
                            val length = (body.getShort().toLong() and 0xffff).coerceIn(1, 1000)
                            vibrator.vibrate(VibrationEffect.createOneShot(length, (body.get().toInt() and 0xff).coerceIn(1, 255)))
                        }
                    }
                    Messages.WELCOME -> {
                        taken = body.get().toInt() != 1
                        if (!taken) claim = false
                    }
                    else -> continue
                }
                lastHeard = SystemClock.elapsedRealtime()
            } catch (_: SocketTimeoutException) {
            } catch (_: Exception) {
                if (open) SystemClock.sleep(50)
            }
        }
    }
}
