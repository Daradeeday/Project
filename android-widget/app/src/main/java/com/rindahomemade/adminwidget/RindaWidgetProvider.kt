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
            views.setViewVisibility(R.id.widget_confirm, View.GONE)
            val refreshIntent = Intent(context, RindaWidgetProvider::class.java).setAction(ACTION_REFRESH)
            val pending = PendingIntent.getBroadcast(context, 10, refreshIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            views.setOnClickPendingIntent(R.id.widget_refresh, pending)
            return views
        }

        fun render(context: Context, summary: String, rows: String, firstPaymentId: String? = null, orderId: String? = null, total: String? = null) {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(ComponentName(context, RindaWidgetProvider::class.java))
            ids.forEach { id ->
                val views = loadingView(context)
                views.setTextViewText(R.id.widget_summary, summary)
                views.setTextViewText(R.id.widget_rows, rows)
                if (!firstPaymentId.isNullOrBlank()) {
                    views.setViewVisibility(R.id.widget_confirm, View.VISIBLE)
                    val intent = Intent(context, ConfirmPaymentActivity::class.java)
                        .putExtra(ConfirmPaymentActivity.EXTRA_PAYMENT_ID, firstPaymentId)
                        .putExtra(ConfirmPaymentActivity.EXTRA_ORDER_ID, orderId)
                        .putExtra(ConfirmPaymentActivity.EXTRA_TOTAL, total)
                    val pending = PendingIntent.getActivity(context, firstPaymentId.hashCode(), intent,
                        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
                    views.setOnClickPendingIntent(R.id.widget_confirm, pending)
                } else {
                    views.setViewVisibility(R.id.widget_confirm, View.GONE)
                }
                manager.updateAppWidget(id, views)
            }
        }
    }
}
