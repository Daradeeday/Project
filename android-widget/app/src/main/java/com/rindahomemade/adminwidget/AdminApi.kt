package com.rindahomemade.adminwidget

import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

internal object AdminApi {
    private const val BASE = "https://rinda-homemade.vercel.app"

    fun login(password: String, sessions: SessionStore): Boolean {
        val connection = open("/api/admin/auth", "POST", null)
        connection.setRequestProperty("Content-Type", "application/json")
        connection.doOutput = true
        val body = JSONObject().put("password", password).toString()
        connection.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
        val code = connection.responseCode
        val cookie = connection.getHeaderField("Set-Cookie")?.substringBefore(";")
            ?.takeIf { it.startsWith("rinda_admin_session=") }
        connection.disconnect()
        if (code !in 200..299 || cookie.isNullOrBlank()) return false
        sessions.save(cookie)
        return true
    }

    fun pendingPayments(cookie: String): List<JSONObject> {
        val connection = open("/api/admin/operations?payments=1", "GET", cookie)
        val code = connection.responseCode
        val payload = readBody(connection, code)
        connection.disconnect()
        if (code !in 200..299) throw IllegalStateException("โหลดรายการไม่สำเร็จ")
        val array = payload.optJSONArray("payments") ?: return emptyList()
        return (0 until array.length()).mapNotNull { array.optJSONObject(it) }
            .filter { it.optString("state") == "SLIP_SUBMITTED" }
    }

    fun confirmPayment(cookie: String, paymentId: String): JSONObject {
        val connection = open("/api/admin/operations", "POST", cookie)
        connection.setRequestProperty("Content-Type", "application/json")
        connection.doOutput = true
        val body = JSONObject().put("action", "updatePayment").put("paymentId", paymentId).put("state", "PAID").toString()
        connection.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
        val code = connection.responseCode
        val payload = readBody(connection, code)
        connection.disconnect()
        if (code !in 200..299) throw IllegalStateException(payload.optString("error", "ยืนยันไม่สำเร็จ"))
        return payload
    }

    fun slipBase64(cookie: String, paymentId: String): Pair<String, String> {
        val connection = open("/api/admin/operations", "POST", cookie)
        connection.setRequestProperty("Content-Type", "application/json")
        connection.doOutput = true
        val body = JSONObject().put("action", "getPaymentSlip").put("paymentId", paymentId).toString()
        connection.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
        val code = connection.responseCode
        val payload = readBody(connection, code)
        connection.disconnect()
        if (code !in 200..299) throw IllegalStateException(payload.optString("error", "เปิดสลิปไม่สำเร็จ"))
        return payload.optString("mimeType") to payload.optString("base64")
    }

    private fun open(path: String, method: String, cookie: String?): HttpURLConnection {
        return (URL(BASE + path).openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = 15000
            readTimeout = 20000
            setRequestProperty("Accept", "application/json")
            setRequestProperty("Origin", BASE)
            if (cookie != null) setRequestProperty("Cookie", cookie)
        }
    }

    private fun readBody(connection: HttpURLConnection, code: Int): JSONObject {
        val stream = if (code in 200..299) connection.inputStream else connection.errorStream
        val text = stream?.bufferedReader()?.use { it.readText() } ?: "{}"
        return runCatching { JSONObject(text) }.getOrDefault(JSONObject())
    }
}
