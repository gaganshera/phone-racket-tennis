package tennis.racket

import java.nio.ByteBuffer

/** The Mac and this phone's shared details, from the pairing code. */
data class Pairing(val address: String, val port: Int, val key: ByteArray, val player: Int) {
    fun toLink() = "racket://$address:$port/?k=${key.joinToString("") { "%02x".format(it) }}&p=$player"

    companion object {
        private val LINK = Regex("""^racket://([0-9a-zA-Z.\-]+):(\d{1,5})/\?k=([0-9a-fA-F]{16})&p=([12])$""")

        fun parse(link: String?): Pairing? {
            val (address, port, key, player) = LINK.find(link?.trim() ?: return null)?.destructured ?: return null
            if (port.toInt() !in 1..65535) return null
            return Pairing(address, port.toInt(), key.chunked(2).map { it.toInt(16).toByte() }.toByteArray(), player.toInt())
        }
    }
}

/** The message format of `shared/messages.ts`. Change both together, and raise VERSION. */
object Messages {
    private const val VERSION: Byte = 1
    const val HEADER_BYTES = 19
    const val READING_BYTES = 32
    const val READINGS_PER_MESSAGE = 8

    const val MOTION = 1
    const val CLOCK_ANSWER = 2
    const val HELLO = 3
    const val CLOCK_QUESTION = 4
    const val BUZZ = 5
    const val WELCOME = 6

    fun header(into: ByteBuffer, kind: Int, pairing: Pairing, device: Int, run: Int): ByteBuffer {
        into.clear()
        return into.put('R'.code.toByte()).put('T'.code.toByte()).put(VERSION).put(kind.toByte())
            .put(pairing.key).put(pairing.player.toByte()).putInt(device).putShort(run.toShort())
    }

    /** The kind of a message meant for this phone, or 0. Leaves `from` at the start of its body. */
    fun read(from: ByteBuffer, pairing: Pairing, device: Int, run: Int): Int {
        if (from.remaining() < HEADER_BYTES) return 0
        if (from.get() != 'R'.code.toByte() || from.get() != 'T'.code.toByte() || from.get() != VERSION) return 0
        val kind = from.get().toInt()
        val key = ByteArray(8).also { from.get(it) }
        val player = from.get().toInt()
        val meant = key.contentEquals(pairing.key) && player == pairing.player && from.getInt() == device && from.getShort() == run.toShort()
        return if (meant) kind else 0
    }
}
