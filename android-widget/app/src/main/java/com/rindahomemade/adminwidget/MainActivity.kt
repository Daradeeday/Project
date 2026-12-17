package com.rindahomemade.adminwidget

import android.app.Activity
import android.os.Bundle
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class MainActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val store = SessionStore(this)
        val layout = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(48, 64, 48, 32) }
        val title = TextView(this).apply { text = "🍪 RINDA HOMEMADE\nเข้าสู่ระบบวิดเจ็ทผู้ดูแล"; textSize = 22f }
        val password = EditText(this).apply { hint = "รหัสผ่านผู้ดูแล"; inputType = 129 }
        val status = TextView(this)
        val login = Button(this).apply { text = "เข้าสู่ระบบ" }
        layout.addView(title)
        layout.addView(password, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        layout.addView(login)
        layout.addView(status)
        setContentView(layout)
        login.setOnClickListener {
            login.isEnabled = false
            status.text = "กำลังตรวจสอบ..."
            lifecycleScope.launch {
                val success = withContext(Dispatchers.IO) {
                    runCatching { AdminApi.login(password.text.toString(), store) }.getOrDefault(false)
                }
                login.isEnabled = true
                status.text = if (success) "เข้าสู่ระบบแล้ว สามารถเพิ่มวิดเจ็ทบนหน้าจอหลักได้" else "เข้าสู่ระบบไม่สำเร็จ กรุณาตรวจสอบรหัสผ่าน"
                if (success) RindaWidgetProvider.refresh(this@MainActivity)
            }
        }
    }
}
