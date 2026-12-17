package com.rindahomemade.adminwidget

import android.app.Activity
import android.app.AlertDialog
import android.graphics.BitmapFactory
import android.os.Bundle
import android.util.Base64
import android.view.ViewGroup
import android.widget.Button
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class ConfirmPaymentActivity : Activity() {
    companion object {
        const val EXTRA_PAYMENT_ID = "payment_id"
        const val EXTRA_ORDER_ID = "order_id"
        const val EXTRA_TOTAL = "total"
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val paymentId = intent.getStringExtra(EXTRA_PAYMENT_ID)
        if (paymentId.isNullOrBlank()) { finish(); return }
        val orderId = intent.getStringExtra(EXTRA_ORDER_ID) ?: "-"
        val total = intent.getStringExtra(EXTRA_TOTAL) ?: "-"
        val cookie = SessionStore(this).read()
        if (cookie.isNullOrBlank()) {
            Toast.makeText(this, "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่", Toast.LENGTH_LONG).show()
            finish()
            return
        }

        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(32, 32, 32, 32)
        }
        val heading = TextView(this).apply {
            text = "ตรวจสอบการชำระเงิน\n$orderId\nยอดรวม: ฿$total"
            textSize = 20f
        }
        val hint = TextView(this).apply {
            text = "ตรวจสอบสลิปและยอดเงินในบัญชีธนาคารของร้านก่อนกดยืนยัน"
            textSize = 14f
        }
        val slip = ImageView(this).apply {
            adjustViewBounds = true
            scaleType = ImageView.ScaleType.FIT_CENTER
            contentDescription = "สลิปการชำระเงิน"
        }
        val confirm = Button(this).apply { text = "ยืนยันว่าได้รับเงินจริง"; isEnabled = false }
        val status = TextView(this).apply { text = "กำลังโหลดสลิป..." }
        content.addView(heading)
        content.addView(hint)
        content.addView(status)
        content.addView(slip, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        content.addView(confirm)
        setContentView(ScrollView(this).apply { addView(content) })

        lifecycleScope.launch {
            val result = withContext(Dispatchers.IO) {
                runCatching { AdminApi.slipBase64(cookie, paymentId) }
            }
            result.onSuccess { (mime, encoded) ->
                val bytes = runCatching { Base64.decode(encoded, Base64.DEFAULT) }.getOrNull()
                val bitmap = bytes?.let { BitmapFactory.decodeByteArray(it, 0, it.size) }
                if (bitmap != null) {
                    slip.setImageBitmap(bitmap)
                    status.text = "โหลดสลิปแล้ว · กรุณาตรวจสอบกับรายการเงินจริง"
                    confirm.isEnabled = true
                } else {
                    status.text = "ไม่สามารถแสดงไฟล์สลิปชนิดนี้ได้ ($mime)"
                }
            }.onFailure {
                status.text = it.message ?: "โหลดสลิปไม่สำเร็จ"
            }
        }

        confirm.setOnClickListener {
            AlertDialog.Builder(this)
                .setTitle("ยืนยันการรับชำระเงิน")
                .setMessage("ยืนยันว่าได้ตรวจสอบบัญชีธนาคารและได้รับเงินจริงครบ ฿$total สำหรับ $orderId แล้วใช่หรือไม่?")
                .setNegativeButton("กลับ", null)
                .setPositiveButton("ยืนยันรับเงิน") { _, _ -> submitConfirmation(cookie, paymentId) }
                .show()
        }
    }

    private fun submitConfirmation(cookie: String, paymentId: String) {
        lifecycleScope.launch {
            val result = withContext(Dispatchers.IO) {
                runCatching { AdminApi.confirmPayment(cookie, paymentId) }
            }
            result.onSuccess { response ->
                val message = if (response.optBoolean("telegramNotified", true))
                    "ยืนยันการชำระเงินแล้ว" else "ยืนยันแล้ว แต่ส่ง Telegram ไม่สำเร็จ"
                Toast.makeText(this@ConfirmPaymentActivity, message, Toast.LENGTH_LONG).show()
                RindaWidgetProvider.refresh(this@ConfirmPaymentActivity)
                finish()
            }.onFailure {
                Toast.makeText(this@ConfirmPaymentActivity, it.message ?: "ยืนยันไม่สำเร็จ", Toast.LENGTH_LONG).show()
            }
        }
    }
}
