package com.edustride.app.util

import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import android.widget.Toast
import androidx.core.content.FileProvider
import com.edustride.app.data.model.FeeLedgerDto
import com.edustride.app.data.model.StudentDto
import java.io.File
import java.io.FileOutputStream

object PdfReceiptGenerator {

    fun generateAndShareReceipt(
        context: Context,
        student: StudentDto,
        ledger: FeeLedgerDto?
    ) {
        try {
            val doc = PdfDocument()
            val pageInfo = PdfDocument.PageInfo.Builder(595, 842, 1).create() // A4 72dpi
            val page = doc.startPage(pageInfo)
            val canvas = page.canvas

            val bgPaint = Paint().apply { color = Color.parseColor("#FFFFFF") }
            canvas.drawRect(0f, 0f, 595f, 842f, bgPaint)

            // Header Banner
            val headerPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.parseColor("#0F172A") }
            canvas.drawRoundRect(RectF(28f, 28f, 567f, 136f), 16f, 16f, headerPaint)

            val accentBar = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.parseColor("#06B6D4") }
            canvas.drawRoundRect(RectF(28f, 130f, 567f, 136f), 4f, 4f, accentBar)

            val titlePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.WHITE
                textSize = 24f
                typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
            }
            val subHeaderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.parseColor("#94A3B8")
                textSize = 11f
            }
            val badgePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.parseColor("#10B981")
                textSize = 11f
                typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
                textAlign = Paint.Align.RIGHT
            }

            canvas.drawText("EduStride", 48f, 70f, titlePaint)
            canvas.drawText("OFFICIAL TUITION FEE RECEIPT & LEDGER STATEMENT", 48f, 92f, subHeaderPaint)
            canvas.drawText("Issued IST: ${IstTime.formatDisplayDate(IstTime.todayIso())}", 48f, 114f, subHeaderPaint)

            val receiptNo = "ES-${IstTime.currentYear()}-${student.rollNumber.ifBlank { "00" }}-${(System.currentTimeMillis() % 10000).toString().padStart(4, '0')}"
            canvas.drawText("VERIFIED DIGITAL RECEIPT", 547f, 66f, badgePaint)
            val receiptPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.WHITE
                textSize = 11f
                typeface = Typeface.MONOSPACE
                textAlign = Paint.Align.RIGHT
            }
            canvas.drawText(receiptNo, 547f, 88f, receiptPaint)
            canvas.drawText("Academic Year ${ledger?.year ?: IstTime.currentYear()}", 547f, 110f, receiptPaint)

            // Student Details Card
            val cardPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.parseColor("#F8FAFC") }
            val borderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.parseColor("#CBD5E1")
                style = Paint.Style.STROKE
                strokeWidth = 1f
            }
            val infoRect = RectF(28f, 156f, 567f, 250f)
            canvas.drawRoundRect(infoRect, 12f, 12f, cardPaint)
            canvas.drawRoundRect(infoRect, 12f, 12f, borderPaint)

            val labelPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.parseColor("#64748B")
                textSize = 10f
                typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
            }
            val valPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.parseColor("#0F172A")
                textSize = 13f
                typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
            }

            canvas.drawText("STUDENT NAME", 46f, 180f, labelPaint)
            canvas.drawText(student.name, 46f, 198f, valPaint)
            canvas.drawText("GUARDIAN", 46f, 220f, labelPaint)
            canvas.drawText(student.parentName.orEmpty().ifBlank { "—" }, 46f, 236f, valPaint)

            canvas.drawText("CLASS & ROLL", 310f, 180f, labelPaint)
            canvas.drawText("Class ${student.classLevel}  •  Roll #${student.rollNumber}", 310f, 198f, valPaint)
            canvas.drawText("MONTHLY TUITION", 310f, 220f, labelPaint)
            canvas.drawText(if (student.isFreeTier) "Free Tier Scholarship" else "₹${student.monthlyFee.toInt()} / month", 310f, 236f, valPaint)

            // Table Header
            var y = 278f
            val tblHeadPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.parseColor("#1E293B") }
            canvas.drawRoundRect(RectF(28f, y, 567f, y + 28f), 8f, 8f, tblHeadPaint)
            val thText = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.WHITE
                textSize = 10.5f
                typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
            }
            canvas.drawText("MONTH", 46f, y + 18f, thText)
            canvas.drawText("STATUS", 180f, y + 18f, thText)
            canvas.drawText("METHOD", 300f, y + 18f, thText)
            canvas.drawText("RECEIPT ID", 395f, y + 18f, thText)
            canvas.drawText("PAID (INR)", 500f, y + 18f, thText)

            y += 34f
            val rowText = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.parseColor("#1E293B")
                textSize = 11f
            }
            val monoText = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.parseColor("#334155")
                textSize = 10.5f
                typeface = Typeface.MONOSPACE
            }
            val dividerPaint = Paint().apply {
                color = Color.parseColor("#E2E8F0")
                strokeWidth = 0.8f
            }

            val months = ledger?.months.orEmpty()
            var totalPaid = 0.0
            var totalExpected = 0.0
            months.forEachIndexed { idx, m ->
                totalPaid += m.amountPaid
                totalExpected += if (student.isFreeTier) 0.0 else student.monthlyFee
                if (idx % 2 == 1) {
                    canvas.drawRect(28f, y - 4f, 567f, y + 24f, cardPaint)
                }
                val statusColor = when {
                    m.status.equals("Paid", true) -> Color.parseColor("#059669")
                    m.status.startsWith("Partial", true) -> Color.parseColor("#D97706")
                    else -> Color.parseColor("#DC2626")
                }
                val stPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                    color = statusColor
                    textSize = 10.5f
                    typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
                }
                canvas.drawText(m.monthName, 46f, y + 14f, rowText)
                canvas.drawText(m.status, 180f, y + 14f, stPaint)
                canvas.drawText(m.transactionMethod.orEmpty().ifBlank { "—" }, 300f, y + 14f, rowText)
                canvas.drawText(m.receiptId.orEmpty().ifBlank { "—" }.take(14), 395f, y + 14f, monoText)
                canvas.drawText("₹${m.amountPaid.toInt()}", 505f, y + 14f, monoText)
                canvas.drawLine(28f, y + 24f, 567f, y + 24f, dividerPaint)
                y += 28f
            }

            if (ledger != null && (ledger.arrearsBalance > 0 || ledger.arrearsStatus != "None")) {
                val arrearsStatusColor = when (ledger.arrearsStatus) {
                    "Cleared", "Waived" -> Color.parseColor("#059669")
                    "Pending" -> Color.parseColor("#D97706")
                    else -> Color.parseColor("#64748B")
                }
                val arrStatusPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                    color = arrearsStatusColor
                    textSize = 10.5f
                    typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
                }
                if (ledger.arrearsStatus != "Waived") {
                    totalExpected += ledger.arrearsBalance
                }
                if (ledger.arrearsStatus == "Pending" || ledger.arrearsStatus == "Cleared") {
                    totalPaid += ledger.arrearsPaid
                }
                canvas.drawRect(28f, y - 4f, 567f, y + 24f, cardPaint)
                canvas.drawText("Prior Arrears", 46f, y + 14f, rowText)
                canvas.drawText(ledger.arrearsStatus, 180f, y + 14f, arrStatusPaint)
                canvas.drawText(ledger.arrearsTransactionMethod.orEmpty().ifBlank { "—" }, 300f, y + 14f, rowText)
                canvas.drawText(ledger.arrearsReceiptId.orEmpty().ifBlank { "—" }.take(14), 395f, y + 14f, monoText)
                canvas.drawText("₹${ledger.arrearsPaid.toInt()}/₹${ledger.arrearsBalance.toInt()}", 495f, y + 14f, monoText)
                canvas.drawLine(28f, y + 24f, 567f, y + 24f, dividerPaint)
                y += 28f
            }

            // Summary Box
            y += 16f
            val sumRect = RectF(28f, y, 567f, y + 66f)
            canvas.drawRoundRect(sumRect, 12f, 12f, cardPaint)
            canvas.drawRoundRect(sumRect, 12f, 12f, borderPaint)

            val outstanding = (totalExpected - totalPaid).coerceAtLeast(0.0)
            canvas.drawText("TOTAL COLLECTED", 46f, y + 24f, labelPaint)
            val paidBig = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.parseColor("#059669")
                textSize = 18f
                typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
            }
            canvas.drawText("₹${totalPaid.toInt()}", 46f, y + 48f, paidBig)

            canvas.drawText("OUTSTANDING BALANCE", 240f, y + 24f, labelPaint)
            val dueBig = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = if (outstanding > 0) Color.parseColor("#DC2626") else Color.parseColor("#059669")
                textSize = 18f
                typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
            }
            canvas.drawText("₹${outstanding.toInt()}", 240f, y + 48f, dueBig)

            canvas.drawText("STANDING", 440f, y + 24f, labelPaint)
            canvas.drawText(
                if (student.isFreeTier) "EXEMPT" else if (outstanding <= 0) "SETTLED" else "ACTIVE DUE",
                440f,
                y + 46f,
                valPaint
            )

            // Footer
            val footerPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.parseColor("#94A3B8")
                textSize = 9.5f
                textAlign = Paint.Align.CENTER
            }
            canvas.drawText(
                "Generated natively by EduStride Android v3.0 • Digitally Verified Academic Ledger • edustride.in",
                297.5f,
                812f,
                footerPaint
            )

            doc.finishPage(page)

            val safeName = student.name.replace(Regex("[^A-Za-z0-9]"), "_").take(24)
            val file = File(context.cacheDir, "EduStride_Receipt_${safeName}_${ledger?.year ?: IstTime.currentYear()}.pdf")
            FileOutputStream(file).use { out -> doc.writeTo(out) }
            doc.close()

            val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
            val shareIntent = Intent(Intent.ACTION_SEND).apply {
                type = "application/pdf"
                putExtra(Intent.EXTRA_STREAM, uri)
                putExtra(Intent.EXTRA_SUBJECT, "EduStride Fee Receipt — ${student.name}")
                putExtra(Intent.EXTRA_TEXT, "Official EduStride Tuition Fee Receipt for ${student.name} (Class ${student.classLevel}, Roll #${student.rollNumber}).")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            context.startActivity(Intent.createChooser(shareIntent, "Share Official Fee Receipt"))
        } catch (e: Exception) {
            Toast.makeText(context, "Could not generate PDF receipt: ${e.message}", Toast.LENGTH_SHORT).show()
        }
    }
}
