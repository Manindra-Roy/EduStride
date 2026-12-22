package com.edustride.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.edustride.app.EduStrideApp
import com.edustride.app.data.model.*
import com.edustride.app.data.remote.safeApiCall
import com.edustride.app.ui.AppSessionState
import com.edustride.app.ui.components.*
import com.edustride.app.ui.theme.LocalEduColors
import com.edustride.app.util.IstTime
import com.edustride.app.util.PdfReceiptGenerator
import kotlinx.coroutines.launch
import java.text.NumberFormat
import java.util.Locale

@Composable
fun FeeLedgerScreen(session: AppSessionState) {
    val user = session.user ?: return
    if (user.isStudent) {
        StudentFeeLedgerView(user = user)
    } else {
        StaffFeeLedgerView(session = session, user = user)
    }
}

@Composable
private fun StaffFeeLedgerView(session: AppSessionState, user: UserDto) {
    val c = LocalEduColors.current
    val context = LocalContext.current
    val haptic = LocalHapticFeedback.current
    val app = EduStrideApp.instance
    val api = app.apiClient.api
    val cache = app.cache
    val scope = rememberCoroutineScope()
    val inr = remember { NumberFormat.getCurrencyInstance(Locale("en", "IN")).apply { maximumFractionDigits = 0 } }

    var stats by remember { mutableStateOf<FeeStatsDto?>(null) }
    var students by remember { mutableStateOf<List<StudentDto>>(emptyList()) }
    var search by remember { mutableStateOf("") }
    var classFilter by remember { mutableStateOf("ALL") }
    var showAlumni by remember { mutableStateOf(false) }
    var campusBillingMode by remember { mutableStateOf("prepaid") }
    var isUpdatingBilling by remember { mutableStateOf(false) }
    var chartMode by remember { mutableStateOf("Revenue") } // Revenue vs Status
    var selectedStudent by remember { mutableStateOf<StudentDto?>(null) }
    var adjustTarget by remember { mutableStateOf<Pair<StudentDto, MonthlyFeeDto>?>(null) }
    var feedback by remember { mutableStateOf<Pair<Boolean, String>?>(null) }
    var isRefreshing by remember { mutableStateOf(false) }
    var confettiTick by remember { mutableIntStateOf(0) }
    var sheetRefreshTick by remember { mutableIntStateOf(0) }

    fun loadData() {
        scope.launch {
            isRefreshing = true
            if (!showAlumni) {
                val cached = cache.getCachedStudents("ALL")
                if (cached.isNotEmpty() && students.isEmpty()) students = cached
            }
            if (user.isSuperAdmin) {
                cache.readObject("fee_stats", FeeStatsDto::class.java)?.let { if (stats == null) stats = it }
                safeApiCall { api.getFeeStats() }.onSuccess { resp ->
                    resp.data?.let {
                        stats = it
                        campusBillingMode = it.campusBillingMode
                        cache.saveObject("fee_stats", it)
                    }
                }
            }
            safeApiCall { api.getBillingMode() }.onSuccess { bm ->
                if (bm.billingMode.isNotBlank()) campusBillingMode = bm.billingMode
            }
            val respRes = if (showAlumni) {
                safeApiCall { api.getStudents(classLevel = "GRADUATED", status = "Inactive", includeGraduated = "true", limit = 1000) }
            } else {
                safeApiCall { api.getStudents(classLevel = "ALL", limit = 1000) }
            }
            respRes.onSuccess { resp ->
                resp.campusBillingMode?.takeIf { it.isNotBlank() }?.let { campusBillingMode = it }
                val list = resp.data ?: emptyList()
                students = list
                if (!showAlumni) cache.cacheStudentsForClass("ALL", list)
                selectedStudent?.let { cur -> selectedStudent = list.firstOrNull { it.id == cur.id } }
            }
            isRefreshing = false
        }
    }

    LaunchedEffect(user.id, showAlumni) { loadData() }

    val filtered = remember(students, search, classFilter, showAlumni) {
        students.filter { st ->
            val matchClass = showAlumni || classFilter == "ALL" || st.classLevel.equals(classFilter, true)
            val matchSearch = search.isBlank() || st.name.contains(search, true) || st.rollNumber.contains(search, true)
            matchClass && matchSearch
        }
    }

    Box(modifier = Modifier.fillMaxSize()) {
    EduPullToRefresh(isRefreshing = isRefreshing, onRefresh = { loadData() }) {
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, top = topOverlayPadding() + 6.dp, end = 16.dp, bottom = 108.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item { SectionHeader("Tuition Fee Ledgers", "12-month billing tracker & manual receipt ledger") }

        item {
            FloatingFeedbackBanner(feedback = feedback, onDismiss = { feedback = null })
        }

        if (user.isSuperAdmin) {
            item {
                EduCard {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Campus Billing Cycle", style = MaterialTheme.typography.titleSmall, color = c.textPrimary)
                            Text(
                                if (campusBillingMode == "postpaid") "Postpaid: monthly fee billed after month ends"
                                else "Prepaid: monthly fee billed in advance",
                                style = MaterialTheme.typography.labelSmall,
                                color = c.textMuted
                            )
                        }
                        StatusPill(
                            campusBillingMode.uppercase(),
                            if (campusBillingMode == "postpaid") c.info else c.success,
                            if (campusBillingMode == "postpaid") c.infoBg else c.successBg
                        )
                    }
                    Spacer(Modifier.height(10.dp))
                    EduSegmentedControl(
                        options = listOf("Prepaid", "Postpaid"),
                        selectedIndex = if (campusBillingMode == "postpaid") 1 else 0,
                        onSelect = { idx ->
                            val targetMode = if (idx == 1) "postpaid" else "prepaid"
                            if (targetMode != campusBillingMode && !isUpdatingBilling) {
                                scope.launch {
                                    isUpdatingBilling = true
                                    safeApiCall("Failed to switch billing mode") {
                                        api.updateBillingMode(mapOf("billing_mode" to targetMode))
                                    }.onSuccess {
                                        campusBillingMode = it.billingMode
                                        feedback = true to (it.message ?: "Billing mode switched to ${targetMode.uppercase()}")
                                        loadData()
                                    }.onFailure { feedback = false to (it.message ?: "Error") }
                                    isUpdatingBilling = false
                                }
                            }
                        }
                    )
                }
            }
        }

        if (user.isSuperAdmin && stats != null) {
            val st = stats!!
            val exp = st.totalExpectedRevenue.coerceAtLeast(1.0)
            val rate = (st.actualCollectedRevenue / exp).toFloat().coerceIn(0f, 1f)
            item {
                AtelierVaultCard(contentPadding = 18.dp) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text("ANNUAL TUITION TREASURY", style = MaterialTheme.typography.labelSmall, color = Color(0xFF94A3B8), letterSpacing = 1.4.sp)
                        StatusPill("${(rate * 100).toInt()}% Collected", Color(0xFF34D399), Color(0x2410B981), leadingDot = true)
                    }
                    Spacer(Modifier.height(12.dp))
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.Bottom) {
                        Column {
                            EditorialCurrencyText(amount = st.actualCollectedRevenue, color = Color.White, fontSizeSp = 28f)
                            Text("Collected of ${inr.format(st.totalExpectedRevenue)}", style = MaterialTheme.typography.labelSmall, color = Color(0xFF94A3B8))
                        }
                        Column(horizontalAlignment = Alignment.End) {
                            EditorialCurrencyText(amount = st.outstandingBalance, color = Color(0xFFFB7185), fontSizeSp = 22f)
                            Text(
                                if (st.dueNowCount > 0 || st.notDueYetCount > 0) "${st.dueNowCount} due now • ${st.breakdown.unpaidMonths} due mo"
                                else "${st.breakdown.unpaidMonths} due months",
                                style = MaterialTheme.typography.labelSmall,
                                color = Color(0xFF94A3B8)
                            )
                        }
                    }
                    Spacer(Modifier.height(14.dp))
                    SegmentedLedProgressBar(progress = rate, activeColor = Color(0xFF10B981), segments = 24)
                    if (st.totalArrearsDue > 0) {
                        Spacer(Modifier.height(10.dp))
                        Text(
                            "Prior Session Arrears Pending: ${inr.format(st.totalArrearsDue)}",
                            style = MaterialTheme.typography.labelMedium,
                            color = Color(0xFFFBBF24)
                        )
                    }
                }
            }
            item {
                EduCard {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text("Financial Breakdown", style = MaterialTheme.typography.titleMedium, color = c.textPrimary)
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            EduPillChip("Revenue", chartMode == "Revenue", { chartMode = "Revenue" })
                            EduPillChip("Status", chartMode == "Status", { chartMode = "Status" })
                        }
                    }
                    Spacer(Modifier.height(12.dp))
                    val slices = if (chartMode == "Revenue") {
                        listOf(
                            DonutSlice("Collected", st.actualCollectedRevenue.toFloat(), c.success),
                            DonutSlice("Outstanding", st.outstandingBalance.toFloat(), c.danger)
                        )
                    } else {
                        listOf(
                            DonutSlice("Paid", st.breakdown.paidMonths.toFloat(), c.success),
                            DonutSlice("Partial", st.breakdown.partialMonths.toFloat(), c.warning),
                            DonutSlice("Unpaid", st.breakdown.unpaidMonths.toFloat(), c.danger)
                        )
                    }
                    val pct = if (st.totalExpectedRevenue > 0) ((st.actualCollectedRevenue / st.totalExpectedRevenue) * 100).toInt() else 0
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        DonutChart(slices, "$pct%", "Collected", size = 130.dp)
                        Spacer(Modifier.width(16.dp))
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            slices.forEach { sl ->
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Box(Modifier.size(10.dp).clip(CircleShape).background(sl.color))
                                    Spacer(Modifier.width(8.dp))
                                    Text(
                                        if (chartMode == "Revenue") "${sl.label}: ${inr.format(sl.value.toDouble())}" else "${sl.label}: ${sl.value.toInt()} mo",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = c.textPrimary
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        item {
            SearchInputBar(search, { search = it }, "Search student name or roll...")
            Spacer(Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                EduPillChip("Active Campus", !showAlumni, { showAlumni = false })
                EduPillChip("Graduated / Alumni", showAlumni, { showAlumni = true })
            }
            if (!showAlumni) {
                Spacer(Modifier.height(8.dp))
                FilterChipRow(listOf("ALL") + session.classes, classFilter, { classFilter = it }, labelMapper = { if (it == "ALL") "All Classes" else "Class $it" })
            }
        }

        items(filtered, key = { it.id }) { st ->
            val months = st.ledger?.months.orEmpty()
            EduCard(onClick = { selectedStudent = st }, contentPadding = 14.dp) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(st.name, style = MaterialTheme.typography.titleMedium, color = c.textPrimary)
                        Text("Class ${st.classLevel} • Roll #${st.rollNumber} • ${if (st.isFreeTier) "Free Tier" else "₹${st.monthlyFee.toInt()}/mo"}", style = MaterialTheme.typography.bodySmall, color = c.textMuted)
                    }
                    val statusLabel = if (st.isFreeTier) "Exempt" else (st.feeStatus ?: "Unpaid")
                    val effMode = st.effectiveBillingMode ?: (if (st.feeBillingMode != "inherit") st.feeBillingMode else campusBillingMode)
                    val tint = when {
                        st.isFreeTier -> c.info
                        statusLabel.equals("Paid", true) -> c.success
                        statusLabel.equals("Not Due Yet", true) -> c.info
                        statusLabel.startsWith("Partial", true) -> c.warning
                        else -> c.danger
                    }
                    val paidCount = months.count { it.status.equals("Paid", true) }
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        if (!st.isFreeTier) {
                            StatusPill(
                                if (effMode == "postpaid") "Postpaid" else "Prepaid",
                                if (effMode == "postpaid") c.info else c.textSecondary,
                                if (effMode == "postpaid") c.infoBg else c.surfaceElevated
                            )
                        }
                        if (st.arrearsBalance > 0) {
                            StatusPill("Arrears ₹${st.arrearsBalance.toInt()}", c.warning, c.warning.copy(alpha = 0.14f))
                        }
                        if (!st.isFreeTier && months.isNotEmpty()) {
                            StatusPill("$paidCount/${months.size}", c.textSecondary, c.surfaceElevated)
                        }
                        StatusPill(statusLabel, tint, tint.copy(alpha = 0.14f))
                    }
                }
                if (!st.isFreeTier && months.isNotEmpty()) {
                    Spacer(Modifier.height(12.dp))
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(c.surfaceElevated)
                            .padding(horizontal = 10.dp, vertical = 8.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.Bottom
                    ) {
                        months.forEach { m ->
                            val isPaid = m.status.equals("Paid", true)
                            val isPartial = m.status.startsWith("Partial", true)
                            val barColor = when {
                                isPaid -> c.success
                                isPartial -> c.warning
                                else -> c.surfaceMuted
                            }
                            val barHeight = when {
                                isPaid -> 18.dp
                                isPartial -> 11.dp
                                else -> 5.dp
                            }
                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                Box(
                                    modifier = Modifier.height(20.dp),
                                    contentAlignment = Alignment.BottomCenter
                                ) {
                                    Box(
                                        Modifier
                                            .width(7.dp)
                                            .height(barHeight)
                                            .clip(RoundedCornerShape(4.dp))
                                            .background(barColor)
                                    )
                                }
                                Spacer(Modifier.height(4.dp))
                                Text(
                                    m.monthName.take(1),
                                    style = MaterialTheme.typography.labelSmall,
                                    color = if (isPaid) c.textPrimary else c.textMuted,
                                    fontWeight = if (isPaid) FontWeight.Bold else FontWeight.Normal
                                )
                            }
                        }
                    }
                }
            }
        }
    }
    }
    ConfettiBurstOverlay(triggerKey = confettiTick)
    }

    // Student 12-Month Interactive Heatmap Sheet
    selectedStudent?.let { st ->
        val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
        ModalBottomSheet(
            onDismissRequest = { selectedStudent = null },
            sheetState = sheetState,
            containerColor = c.canvas,
            shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp)
        ) {
            var ledger by remember { mutableStateOf(st.ledger) }
            LaunchedEffect(st.id, sheetRefreshTick) {
                safeApiCall { api.getFeeLedger(st.id) }.onSuccess { it.data?.let { l -> ledger = l } }
            }
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .navigationBarsPadding()
                    .padding(horizontal = 18.dp)
                    .padding(bottom = 24.dp)
            ) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(st.name, style = MaterialTheme.typography.titleLarge, color = c.textPrimary)
                        Text("Class ${st.classLevel} • ${if (st.isFreeTier) "Free Tier Exempt" else "₹${st.monthlyFee.toInt()}/month"} • Tap any month to adjust", style = MaterialTheme.typography.bodySmall, color = c.accent)
                    }
                    IconButton(onClick = { selectedStudent = null }) { Icon(Icons.Default.Close, contentDescription = "Close") }
                }
                Spacer(Modifier.height(14.dp))
                if (st.isFreeTier) {
                    EmptyStateCard(Icons.Default.Verified, "Free Tier Scholarship", "This student is exempt from monthly tuition fees.")
                } else {
                    val effMode = st.effectiveBillingMode ?: (if (st.feeBillingMode != "inherit") st.feeBillingMode else campusBillingMode)
                    EduCard(contentPadding = 12.dp, containerColor = c.surface) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text("Billing Cycle", style = MaterialTheme.typography.labelLarge, color = c.textPrimary)
                            Text(
                                "${effMode.uppercase()}${st.activeBillingMonth?.let { " • Active: $it" } ?: ""}",
                                style = MaterialTheme.typography.labelSmall,
                                color = c.accent
                            )
                        }
                        Spacer(Modifier.height(6.dp))
                        FilterChipRow(
                            items = listOf("inherit", "prepaid", "postpaid"),
                            selected = st.feeBillingMode,
                            onSelect = { chosen ->
                                if (chosen != st.feeBillingMode && !isUpdatingBilling) {
                                    scope.launch {
                                        isUpdatingBilling = true
                                        safeApiCall("Update failed") {
                                            api.updateStudent(st.id, mapOf("fee_billing_mode" to chosen))
                                        }.onSuccess {
                                            feedback = true to "Billing mode set to ${chosen.uppercase()}"
                                            loadData()
                                        }.onFailure { feedback = false to (it.message ?: "Error") }
                                        isUpdatingBilling = false
                                    }
                                }
                            },
                            labelMapper = {
                                when (it) {
                                    "inherit" -> "Campus ($campusBillingMode)"
                                    "postpaid" -> "Postpaid"
                                    else -> "Prepaid"
                                }
                            }
                        )
                    }
                    Spacer(Modifier.height(10.dp))
                    val months = ledger?.months.orEmpty()
                    val ledgerYear = ledger?.year ?: IstTime.currentYear()
                    val rows = months.chunked(3)
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        rows.forEach { rowMonths ->
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                rowMonths.forEach { m ->
                                    val displayState = monthBillingDisplayState(m.monthName, m.status, effMode, ledgerYear)
                                    val tint = when (displayState) {
                                        "Paid" -> c.success
                                        "Partial/Pending" -> c.warning
                                        "Running" -> c.info
                                        "Upcoming" -> c.textMuted
                                        else -> c.danger
                                    }
                                    EduCard(
                                        onClick = { adjustTarget = st to m },
                                        contentPadding = 10.dp,
                                        containerColor = c.surface,
                                        borderColor = tint.copy(alpha = 0.42f),
                                        cornerRadius = 15.dp,
                                        modifier = Modifier.weight(1f)
                                    ) {
                                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                            Text(m.monthName.take(3).uppercase(), style = MaterialTheme.typography.labelLarge, color = c.textPrimary)
                                            Box(Modifier.size(8.dp).clip(CircleShape).background(tint))
                                        }
                                        Spacer(Modifier.height(4.dp))
                                        Text(
                                            if (m.amountPaid > 0) "₹${m.amountPaid.toInt()}" else "₹0",
                                            style = MaterialTheme.typography.titleMedium,
                                            color = tint,
                                            fontFamily = FontFamily.Monospace,
                                            fontWeight = FontWeight.ExtraBold
                                        )
                                        Text(
                                            if (displayState == "Partial/Pending") "Partial" else displayState,
                                            style = MaterialTheme.typography.labelSmall,
                                            color = c.textMuted
                                        )
                                    }
                                }
                                repeat(3 - rowMonths.size) { Spacer(Modifier.weight(1f)) }
                            }
                        }
                    }
                    Spacer(Modifier.height(14.dp))
                    val curLedger = ledger
                    if (curLedger != null && (curLedger.arrearsBalance > 0 || curLedger.arrearsStatus != "None")) {
                        val pendingArrears = (curLedger.arrearsBalance - curLedger.arrearsPaid).coerceAtLeast(0.0)
                        val arrTint = when (curLedger.arrearsStatus) {
                            "Cleared", "Waived" -> c.success
                            "Pending" -> c.warning
                            else -> c.textMuted
                        }
                        EduCard(borderColor = arrTint.copy(alpha = 0.45f), contentPadding = 12.dp) {
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text("Prior Session Arrears", style = MaterialTheme.typography.titleSmall, color = c.textPrimary)
                                    Text(
                                        "Total: ₹${curLedger.arrearsBalance.toInt()} • Paid: ₹${curLedger.arrearsPaid.toInt()} • Due: ₹${pendingArrears.toInt()}",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = c.textMuted
                                    )
                                }
                                StatusPill(curLedger.arrearsStatus, arrTint, arrTint.copy(alpha = 0.14f))
                            }
                            if (curLedger.arrearsStatus == "Pending" && pendingArrears > 0) {
                                Spacer(Modifier.height(10.dp))
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Button(
                                        onClick = {
                                            scope.launch {
                                                safeApiCall("Arrears payment failed") {
                                                    api.updateFeeArrears(
                                                        mapOf(
                                                            "student_id" to st.id,
                                                            "action" to "pay",
                                                            "amount" to pendingArrears,
                                                            "transaction_method" to "Cash"
                                                        )
                                                    )
                                                }.onSuccess {
                                                    it.data?.let { updated -> ledger = updated }
                                                    feedback = true to "Settled prior arrears (₹${pendingArrears.toInt()}) for ${st.name}"
                                                    confettiTick++
                                                    sheetRefreshTick++
                                                    loadData()
                                                }.onFailure { feedback = false to (it.message ?: "Error") }
                                            }
                                        },
                                        modifier = Modifier.weight(1f)
                                    ) { Text("Settle Full Due") }
                                    OutlinedButton(
                                        onClick = {
                                            scope.launch {
                                                safeApiCall("Arrears waive failed") {
                                                    api.updateFeeArrears(mapOf("student_id" to st.id, "action" to "waive"))
                                                }.onSuccess {
                                                    it.data?.let { updated -> ledger = updated }
                                                    feedback = true to "Waived prior arrears for ${st.name}"
                                                    sheetRefreshTick++
                                                    loadData()
                                                }.onFailure { feedback = false to (it.message ?: "Error") }
                                            }
                                        },
                                        colors = ButtonDefaults.outlinedButtonColors(contentColor = c.warning)
                                    ) { Text("Waive") }
                                }
                            }
                        }
                        Spacer(Modifier.height(12.dp))
                    }
                    EduPrimaryButton(
                        text = "Generate & Share Official PDF Receipt",
                        icon = Icons.Default.PictureAsPdf,
                        onClick = {
                            haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                            PdfReceiptGenerator.generateAndShareReceipt(context, st, ledger)
                        }
                    )
                }
            }
        }
    }

    // Manual Adjustment Modal
    adjustTarget?.let { (st, month) ->
        var status by remember { mutableStateOf(month.status) }
        var amount by remember { mutableStateOf(if (month.amountPaid > 0) month.amountPaid.toInt().toString() else st.monthlyFee.toInt().toString()) }
        var receiptId by remember { mutableStateOf(month.receiptId.orEmpty()) }
        var method by remember { mutableStateOf(month.transactionMethod ?: "Cash") }
        AlertDialog(
            onDismissRequest = { adjustTarget = null },
            containerColor = c.surface,
            title = { Text("Adjust ${month.monthName} • ${st.name}", color = c.textPrimary, fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChipRow(listOf("Paid", "Partial/Pending", "Unpaid"), status, { status = it })
                    OutlinedTextField(amount, { amount = it }, label = { Text("Amount Paid (₹)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(receiptId, { receiptId = it }, label = { Text("Receipt ID (optional)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    FilterChipRow(listOf("Cash", "UPI", "Bank Transfer"), method, { method = it })
                }
            },
            confirmButton = {
                Button(onClick = {
                    scope.launch {
                        safeApiCall("Adjustment failed") {
                            api.updateManualFee(
                                mapOf(
                                    "student_id" to st.id,
                                    "month_name" to month.monthName,
                                    "status" to status,
                                    "amount_paid" to (if (status == "Unpaid") 0.0 else amount.toDoubleOrNull() ?: 0.0),
                                    "receipt_id" to receiptId.trim().ifBlank { null },
                                    "transaction_method" to method
                                )
                            )
                        }.onSuccess {
                            feedback = true to "Updated ${month.monthName} standing"
                            if (status.equals("Paid", true)) {
                                haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                                confettiTick++
                            }
                            adjustTarget = null
                            sheetRefreshTick++
                            loadData()
                        }.onFailure { feedback = false to (it.message ?: "Error") }
                    }
                }) { Text("Save") }
            },
            dismissButton = { TextButton(onClick = { adjustTarget = null }) { Text("Cancel") } }
        )
    }
}

@Composable
private fun StudentFeeLedgerView(user: UserDto) {
    val c = LocalEduColors.current
    val context = LocalContext.current
    val haptic = LocalHapticFeedback.current
    val api = EduStrideApp.instance.apiClient.api
    val studentId = user.studentProfileId()
    val sp = user.studentProfileObj()
    var ledger by remember { mutableStateOf<FeeLedgerDto?>(null) }
    var billingMeta by remember { mutableStateOf<BillingMetaDto?>(null) }
    var payModalMonth by remember { mutableStateOf<MonthlyFeeDto?>(null) }

    LaunchedEffect(studentId) {
        if (studentId.isNotBlank()) {
            safeApiCall { api.getFeeLedger(studentId) }.onSuccess {
                ledger = it.data
                billingMeta = it.billingMeta
            }
        }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, top = topOverlayPadding() + 6.dp, end = 16.dp, bottom = 108.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item { SectionHeader("My Tuition Fees", "Tap any month tile to view settlement options") }

        billingMeta?.let { bm ->
            if (sp?.isFreeTier != true) {
                item {
                    EduCard(contentPadding = 12.dp) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text("Billing Cycle", style = MaterialTheme.typography.titleSmall, color = c.textPrimary)
                                Text(
                                    if (bm.effectiveBillingMode == "postpaid") "Postpaid: fee is billed after each completed month"
                                    else "Prepaid: fee is billed in advance",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = c.textMuted
                                )
                            }
                            StatusPill(
                                "${bm.effectiveBillingMode.uppercase()} • ${bm.activeBillingMonth.orEmpty()}",
                                if (bm.effectiveBillingMode == "postpaid") c.info else c.success,
                                if (bm.effectiveBillingMode == "postpaid") c.infoBg else c.successBg
                            )
                        }
                    }
                }
            }
        }

        if (sp?.isFreeTier == true) {
            item {
                EmptyStateCard(
                    icon = Icons.Default.Verified,
                    title = "Free Tier Fee Exemption",
                    subtitle = "Your account has been granted full tuition fee exemption by campus administration."
                )
            }
            return@LazyColumn
        }

        val curLedger = ledger
        val months = curLedger?.months.orEmpty()
        if (curLedger != null && (curLedger.arrearsBalance > 0 || curLedger.arrearsStatus != "None")) {
            item {
                val pendingArrears = (curLedger.arrearsBalance - curLedger.arrearsPaid).coerceAtLeast(0.0)
                val arrTint = when (curLedger.arrearsStatus) {
                    "Cleared", "Waived" -> c.success
                    "Pending" -> c.warning
                    else -> c.textMuted
                }
                EduCard(borderColor = arrTint.copy(alpha = 0.45f)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Prior Session Arrears", style = MaterialTheme.typography.titleMedium, color = c.textPrimary)
                            Text(
                                "Carried: ₹${curLedger.arrearsBalance.toInt()} • Paid: ₹${curLedger.arrearsPaid.toInt()} • Remaining: ₹${pendingArrears.toInt()}",
                                style = MaterialTheme.typography.bodySmall,
                                color = c.textMuted
                            )
                        }
                        StatusPill(curLedger.arrearsStatus, arrTint, arrTint.copy(alpha = 0.14f))
                    }
                }
            }
        }
        if (months.isNotEmpty()) {
            val paidCount = months.count { it.status.equals("Paid", true) }
            item {
                HeroGradientCard(watermarkIcon = Icons.Default.Payments) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Column {
                            Text("${ledger?.year ?: IstTime.currentYear()} Billing Calendar", style = MaterialTheme.typography.titleLarge, color = c.textPrimary)
                            Text("$paidCount of ${months.size} months settled", style = MaterialTheme.typography.bodySmall, color = c.textSecondary)
                        }
                        StatusPill("${(paidCount * 100 / months.size.coerceAtLeast(1))}% Paid", c.success, c.successBg, leadingDot = true)
                    }
                    Spacer(Modifier.height(10.dp))
                    AnimatedProgressBar(progress = paidCount.toFloat() / months.size.coerceAtLeast(1), color = c.success)
                    if (sp != null) {
                        Spacer(Modifier.height(12.dp))
                        EduPrimaryButton(
                            text = "Download / Share PDF Receipt",
                            icon = Icons.Default.PictureAsPdf,
                            onClick = {
                                haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                                PdfReceiptGenerator.generateAndShareReceipt(context, sp, ledger)
                            }
                        )
                    }
                }
            }
            val effMode = billingMeta?.effectiveBillingMode ?: (sp?.effectiveBillingMode ?: "prepaid")
            val ledgerYear = curLedger?.year ?: IstTime.currentYear()
            val rows = months.chunked(3)
            items(rows.indices.toList()) { rowIdx ->
                val rowMonths = rows[rowIdx]
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    rowMonths.forEach { m ->
                        val isPaid = m.status.equals("Paid", true)
                        val displayState = monthBillingDisplayState(m.monthName, m.status, effMode, ledgerYear)
                        val tint = when (displayState) {
                            "Paid" -> c.success
                            "Partial/Pending" -> c.warning
                            "Running" -> c.info
                            "Upcoming" -> c.textMuted
                            else -> c.danger
                        }
                        EduCard(
                            onClick = if (!isPaid) { { payModalMonth = m } } else null,
                            contentPadding = 12.dp,
                            borderColor = tint.copy(alpha = 0.4f),
                            cornerRadius = 18.dp,
                            modifier = Modifier.weight(1f)
                        ) {
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Text(m.monthName.take(3).uppercase(), style = MaterialTheme.typography.labelLarge, color = c.textPrimary)
                                Box(Modifier.size(8.dp).clip(CircleShape).background(tint))
                            }
                            Spacer(Modifier.height(8.dp))
                            Text(
                                when (displayState) {
                                    "Partial/Pending" -> "Partial"
                                    "Unpaid" -> "Due"
                                    else -> displayState
                                },
                                style = MaterialTheme.typography.titleMedium,
                                color = tint,
                                fontWeight = FontWeight.ExtraBold
                            )
                            Text(
                                if (m.amountPaid > 0) "₹${m.amountPaid.toInt()}" else if (displayState == "Running") "Runs now" else "Tap to pay",
                                style = MaterialTheme.typography.labelSmall,
                                color = c.textMuted
                            )
                        }
                    }
                    repeat(3 - rowMonths.size) { Spacer(Modifier.weight(1f)) }
                }
            }
        }
    }

    payModalMonth?.let { m ->
        var tab by remember { mutableIntStateOf(0) }
        AlertDialog(
            onDismissRequest = { payModalMonth = null },
            containerColor = c.surface,
            title = { Text("Settle ${m.monthName} Tuition", color = c.textPrimary, fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    EduSegmentedControl(
                        options = listOf("Cash / Office", "Online Checkout"),
                        selectedIndex = tab,
                        onSelect = { tab = it }
                    )
                    if (tab == 0) {
                        Text(
                            "Visit the EduStride admin desk during campus hours to pay via Cash or UPI. Your receipt ID will appear instantly once logged.",
                            style = MaterialTheme.typography.bodySmall,
                            color = c.textSecondary
                        )
                    } else {
                        Text(
                            "Online payment checkout is currently restricted by campus policy. Please settle tuition directly at the office desk.",
                            style = MaterialTheme.typography.bodySmall,
                            color = c.warning
                        )
                    }
                }
            },
            confirmButton = { TextButton(onClick = { payModalMonth = null }) { Text("Got it") } }
        )
    }
}

private fun monthBillingDisplayState(
    monthName: String,
    rawStatus: String,
    effectiveMode: String,
    ledgerYear: Int
): String {
    if (rawStatus.equals("Paid", true)) return "Paid"
    if (rawStatus.startsWith("Partial", true)) return "Partial/Pending"

    val nowIst = IstTime.now()
    val currentYear = nowIst.year
    val currentMonthIdx = nowIst.monthValue - 1
    val mIdx = IstTime.MONTHS.indexOfFirst { it.equals(monthName, ignoreCase = true) }
    if (mIdx < 0) return "Unpaid"

    val rawYear = if (ledgerYear > 0) ledgerYear else currentYear
    val mYear = if (rawYear == currentYear - 1 && currentMonthIdx <= 2 && mIdx <= 2) rawYear + 1 else rawYear
    val isCurrent = mYear == currentYear && mIdx == currentMonthIdx
    val isFuture = mYear > currentYear || (mYear == currentYear && mIdx > currentMonthIdx)

    if (effectiveMode.equals("postpaid", ignoreCase = true)) {
        if (isCurrent) return "Running"
        if (isFuture) return "Upcoming"
        return "Unpaid"
    }
    if (isFuture) return "Upcoming"
    return "Unpaid"
}
