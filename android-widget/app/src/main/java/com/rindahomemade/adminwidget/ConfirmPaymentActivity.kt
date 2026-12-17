package com.rindahomemade.adminwidget

import android.app.Activity
import android.app.AlertDialog
import android.os.Bundle
import android.widget.Toast
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class ConfirmPaymentActivity : Activity() {
    companion object { const val EXTRA_PAYMENT_ID = "payment_id" }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val paymentId = intent.getStringExtra(EXTRA_PAYMENT_ID)
        if (paymentId.isNullOrBlank()) {
            finish()
            return
        }
        AlertDialog.Builder(this)
            .setTitle("ยืนยันการรับชำระเงิน")
            .setMessage("รายการชำระเงิน $paymentId\n\nโปรดยืนยันว่าตรวจสอบบัญชีธนาคารแล้ว และได้รับเงินจริงครบตามยอด ก่อนดำเนินการ")
            .setNegativeButton("กลับ") { _, _ -> finish() }
            .setPositiveButton("ยืนยันว่าได้รับเงินจริง") { _, _ -> submitConfirmation(paymentId) }
            .setOnCancelListener { finish() }
            .show()
    }

    private fun submitConfirmation(paymentId: String) {
        val cookie = SessionStore(this).read()
        if (cookie.isNullOrBlank()) {
            Toast.makeText(this, "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่", Toast.LENGTH_LONG).show()
            finish()
            return
        }
        lifecycleScope.launch {
            val result = withContext(Dispatchers.IO) {
                runCatching { AdminApi.confirmPayment(cookie, paymentId) }
            }
            result.onSuccess { response ->
                val message = if (response.optBoolean("telegramNotified", true))
                    "ยืนยันการชำระเงินแล้ว" else "ยืนยันแล้ว แต่ส่ง Telegram ไม่สำเร็จ"
                Toast.makeText(this@ConfirmPaymentActivity, message, Toast.LENGTH_LONG).show()
                RindaWidgetProvider.refresh(this@ConfirmPaymentActivity)
            }.onFailure {
                Toast.makeText(this@ConfirmPaymentActivity, it.message ?: "ยืนยันไม่สำเร็จ", Toast.LENGTH_LONG).show()
            }
            finish()
        }
    }
}
