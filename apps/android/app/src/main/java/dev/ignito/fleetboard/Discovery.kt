package dev.ignito.fleetboard

import android.os.Build
import android.os.SystemClock
import org.json.JSONObject
import java.net.*
import java.util.UUID

internal fun origin(value: String): String? = runCatching {
    val url = URI(if ("://" in value) value else "http://$value")
    require(url.scheme in listOf("http", "https") && url.host != null && url.userInfo == null)
    require(url.port == -1 || url.port in 1..65535)
    require(url.path in listOf("", "/") && url.query == null && url.fragment == null)
    val defaultPort = if (url.scheme == "https") 443 else 80
    val port = if (url.port == -1 || url.port == defaultPort) "" else ":${url.port}"
    url.scheme + "://" + url.host.lowercase() + port
}.getOrNull()

// NAT on the Android emulator doesn't forward LAN broadcasts. Use the host
// alias for the same read-only locator that TVs without UDP use.
private fun emulatorHub(): String? = runCatching {
    val request = URL("http://10.0.2.2:18787/.well-known/fleetboard").openConnection() as HttpURLConnection
    try {
        request.connectTimeout = 1500
        request.readTimeout = 1500
        request.instanceFollowRedirects = false
        val result = JSONObject(request.inputStream.bufferedReader().use { it.readText() })
        require(result.getInt("fleetboard") == 1)
        origin("http://10.0.2.2:" + result.getInt("port"))
    } finally { request.disconnect() }
}.getOrNull()

internal fun findHub(): String? {
    if (Build.HARDWARE in listOf("ranchu", "goldfish")) emulatorHub()?.let { return it }
    val challenge = UUID.randomUUID().toString().replace("-", "").take(16)
    val query = "FLEETBOARD FIND 1 $challenge".toByteArray()
    val expected = Regex("FLEETBOARD 1 $challenge ([0-9]{1,5})")
    val targets = mutableSetOf(InetAddress.getByName("255.255.255.255"))
    runCatching {
        for (network in NetworkInterface.getNetworkInterfaces()) {
            if (network.isUp && !network.isLoopback) {
                network.interfaceAddresses.mapNotNullTo(targets) { it.broadcast }
            }
        }
    }
    DatagramSocket().use { socket ->
        socket.broadcast = true
        repeat(3) {
            for (target in targets) {
                runCatching { socket.send(DatagramPacket(query, query.size, target, 8787)) }
            }
            val until = SystemClock.elapsedRealtime() + 1100
            while (!Thread.interrupted()) {
                val remaining = until - SystemClock.elapsedRealtime()
                if (remaining <= 0) break
                socket.soTimeout = remaining.toInt()
                val packet = DatagramPacket(ByteArray(80), 80)
                try { socket.receive(packet) } catch (_: SocketTimeoutException) { break }
                if (packet.port != 8787 || packet.address !is Inet4Address) continue
                val match = expected.matchEntire(String(packet.data, 0, packet.length)) ?: continue
                origin("http://${packet.address.hostAddress}:${match.groupValues[1]}")?.let { return it }
            }
        }
    }
    return null
}
