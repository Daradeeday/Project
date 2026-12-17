package com.rindahomemade.adminwidget

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters

class WidgetRefreshWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val cookie = SessionStore(applicationContext).read()
        if (cookie.isNullOrBlank()) {
            RindaWidgetProvider.render(applicationContext, "กรุณาเข้าสู่ระบบในแอป", emptyList())
            return Result.success()
        }
        return try {
            val payments = AdminApi.pendingPayments(cookie)
            val items = payments.take(3).mapNotNull { item ->
                val paymentId = item.optString("paymentId")
                if (paymentId.isBlank()) null else WidgetPayment(
                    paymentId = paymentId,
                    orderId = item.optString("orderId", "-"),
                    total = item.optString("total", "0")
                )
            }
            RindaWidgetProvider.render(applicationContext, "รอตรวจสอบ ${payments.size} รายการ", items)
            Result.success()
        } catch (error: Exception) {
            RindaWidgetProvider.render(applicationContext, "โหลดข้อมูลไม่สำเร็จ · แตะรีเฟรช", emptyList())
            Result.retry()
        }
    }
}
