package com.rindahomemade.adminwidget

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import java.text.NumberFormat
import java.util.Locale

class WidgetRefreshWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val cookie = SessionStore(applicationContext).read()
        if (cookie.isNullOrBlank()) {
            RindaWidgetProvider.render(applicationContext, "กรุณาเข้าสู่ระบบในแอป", "ยังไม่ได้เชื่อมต่อบัญชีผู้ดูแล")
            return Result.success()
        }
        return try {
            val payments = AdminApi.pendingPayments(cookie)
            val money = NumberFormat.getNumberInstance(Locale("th", "TH"))
            val rows = payments.take(3).mapIndexed { index, item ->
                val order = item.optString("orderId", "-")
                val total = money.format(item.optDouble("total", 0.0))
                "${index + 1}. $order  •  ฿$total"
            }.joinToString("\n").ifBlank { "ไม่มีรายการที่รอตรวจสอบ" }
            val firstId = payments.firstOrNull()?.optString("paymentId")
            RindaWidgetProvider.render(applicationContext, "รอตรวจสอบ ${payments.size} รายการ", rows, firstId,
                payments.firstOrNull()?.optString("orderId"), payments.firstOrNull()?.optString("total"))
            Result.success()
        } catch (error: Exception) {
            RindaWidgetProvider.render(applicationContext, "โหลดข้อมูลไม่สำเร็จ · แตะรีเฟรช", "เปิดแอปเพื่อตรวจสอบการเชื่อมต่อ")
            Result.retry()
        }
    }
}
