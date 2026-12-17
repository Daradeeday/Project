package com.rindahomemade.adminwidget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.view.View
import android.widget.RemoteViews
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import java.util.concurrent.TimeUnit

data class WidgetPayment(val paymentId: String, val orderId: String, val total: String)

class RindaWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        ids.forEach { id -> manager.updateAppWidget(id, loadingView(context)) }
        schedulePeriodic(context)
        refresh(context)
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        if (intent.action == ACTION_REFRESH) refresh(context)
    }

    companion object {
        const val ACTION_REFRESH = "com.rindahomemade.adminwidget.REFRESH"
        private val rowLayouts = intArrayOf(R.id.widget_item_1, R.id.widget_item_2, R.id.widget_item_3)
        private val rowTexts = intArrayOf(R.id.widget_item_1_text, R.id.widget_item_2_text, R.id.widget_item_3_text)
        private val rowButtons = intArrayOf(R.id.widget_item_1_button, R.id.widget_item_2_button, R.id.widget_item_3_button)

        fun schedulePeriodic(context: Context) {
            val request = PeriodicWorkRequestBuilder<WidgetRefreshWorker>(15, TimeUnit.MINUTES).build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                "rinda-widget-periodic-refresh", ExistingPeriodicWorkPolicy.KEEP, request
            )
        }

        fun refresh(context: Context) {
            val request = OneTimeWorkRequestBuilder<WidgetRefreshWorker>().build()
            WorkManager.getInstance(context).enqueueUniqueWork("rinda-widget-refresh", ExistingWorkPolicy.REPLACE, request)
        }

        fun loadingView(context: Context): RemoteViews {
            val views = RemoteViews(context.packageName, R.layout.rinda_widget)
            views.setTextViewText(R.id.widget_summary, "กำลังโหลดรายการ...")
            rowLayouts.forEach { views.setViewVisibility(it, View.GONE) }
            val refreshIntent = Intent(context, RindaWidgetProvider::class.java).setAction(ACTION_REFRESH)
            val pending = PendingIntent.getBroadcast(context, 10, refreshIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            views.setOnClickPendingIntent(R.id.widget_refresh, pending)
            return views
        }

        fun render(context: Context, summary: String, items: List<WidgetPayment>) {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(ComponentName(context, RindaWidgetProvider::class.java))
            ids.forEach { id ->
                val views = loadingView(context)
                views.setTextViewText(R.id.widget_summary, summary)
                items.take(3).forEachIndexed { index, item ->
                    views.setViewVisibility(rowLayouts[index], View.VISIBLE)
                    views.setTextViewText(rowTexts[index], "${item.orderId}\nยอดรวม ฿${item.total}")
                    val intent = Intent(context, ConfirmPaymentActivity::class.java)
                        .putExtra(ConfirmPaymentActivity.EXTRA_PAYMENT_ID, item.paymentId)
                        .putExtra(ConfirmPaymentActivity.EXTRA_ORDER_ID, item.orderId)
                        .putExtra(ConfirmPaymentActivity.EXTRA_TOTAL, item.total)
                    val pending = PendingIntent.getActivity(context, item.paymentId.hashCode(), intent,
                        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
                    views.setOnClickPendingIntent(rowButtons[index], pending)
                }
                manager.updateAppWidget(id, views)
            }
        }
    }
}
