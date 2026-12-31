package com.edustride.app.data.model

import com.google.gson.Gson
import com.google.gson.JsonElement
import com.google.gson.JsonObject
import com.google.gson.annotations.SerializedName

val SharedGson: Gson = Gson()

fun JsonElement?.asIdString(): String {
    if (this == null || isJsonNull) return ""
    if (isJsonPrimitive) return asString
    if (isJsonObject) {
        val obj = asJsonObject
        return obj.get("_id")?.takeIf { !it.isJsonNull }?.asString
            ?: obj.get("id")?.takeIf { !it.isJsonNull }?.asString
            ?: ""
    }
    return ""
}

inline fun <reified T> JsonElement?.asObjectOrNull(): T? {
    if (this == null || !isJsonObject) return null
    return try {
        SharedGson.fromJson(this, T::class.java)
    } catch (_: Exception) {
        null
    }
}

// ==========================================
// GENERIC API ENVELOPES
// ==========================================

data class ApiMessageResponse(
    val success: Boolean = false,
    val message: String? = null
)

data class BillingMetaDto(
    @SerializedName("campus_billing_mode") val campusBillingMode: String = "prepaid",
    @SerializedName("student_billing_mode") val studentBillingMode: String = "inherit",
    @SerializedName("effective_billing_mode") val effectiveBillingMode: String = "prepaid",
    @SerializedName("active_billing_month") val activeBillingMonth: String? = null,
    @SerializedName("active_billing_year") val activeBillingYear: Int? = null,
    @SerializedName("fee_status") val feeStatus: String? = null
)

data class BillingModeResponse(
    val success: Boolean = false,
    @SerializedName("billing_mode") val billingMode: String = "prepaid",
    val message: String? = null
)

data class ApiDataResponse<T>(
    val success: Boolean = false,
    val message: String? = null,
    val count: Int? = null,
    val pages: Int? = null,
    @SerializedName("campus_billing_mode") val campusBillingMode: String? = null,
    @SerializedName("billing_meta") val billingMeta: BillingMetaDto? = null,
    val data: T? = null
)

data class InitStatusResponse(
    val success: Boolean = false,
    val initialized: Boolean = true
)

data class ThemeResponse(
    val success: Boolean = false,
    val message: String? = null,
    @SerializedName("theme_color") val themeColor: String? = null
)

data class CallSettingsResponse(
    val success: Boolean = false,
    val message: String? = null,
    @SerializedName("student_calls_enabled") val studentCallsEnabled: Boolean = true
)

data class ProfilePicResponse(
    val success: Boolean = false,
    val message: String? = null,
    @SerializedName("profile_pic") val profilePic: String? = null
)

data class ChangePasswordResponse(
    val success: Boolean = false,
    val message: String? = null,
    val token: String? = null
)

data class ChatUploadResponse(
    val success: Boolean = false,
    val url: String? = null,
    val fileName: String? = null,
    val mimeType: String? = null,
    val size: Long? = null
)

// ==========================================
// INSTITUTION & PLATFORM
// ==========================================

data class InstitutionLimitsDto(
    @SerializedName("max_students") val maxStudents: Int = 500,
    @SerializedName("max_teachers") val maxTeachers: Int = 50,
    @SerializedName("max_devices") val maxDevices: Int = 5,
    @SerializedName("max_batches") val maxBatches: Int = 20
)

data class InstitutionSettingsDto(
    @SerializedName("fee_billing_mode") val feeBillingMode: String = "prepaid",
    @SerializedName("student_calls_enabled") val studentCallsEnabled: Boolean = true
)

data class InstitutionDto(
    val id: String = "",
    val code: String = "",
    val name: String = "EduStride",
    val tagline: String = "Institutional Intranet Portal",
    @SerializedName("logo_url") val logoUrl: String? = null,
    @SerializedName("theme_color") val themeColor: String = "indigo",
    @SerializedName("contact_email") val contactEmail: String = "",
    @SerializedName("contact_phone") val contactPhone: String = "",
    val address: String = "",
    val status: String = "Active",
    val plan: String = "Pro",
    val limits: InstitutionLimitsDto = InstitutionLimitsDto(),
    val settings: InstitutionSettingsDto = InstitutionSettingsDto()
)

data class InstitutionLookupResponse(
    val success: Boolean = false,
    val message: String? = null,
    val institution: InstitutionDto? = null
)

data class InstitutionStatsDto(
    val studentCount: Int = 0,
    val teacherCount: Int = 0,
    val deviceCount: Int = 0,
    val batchCount: Int = 0
)

data class PlatformInstitutionDto(
    val id: String = "",
    val code: String = "",
    val name: String = "",
    val tagline: String = "Institutional Intranet Portal",
    @SerializedName("logo_url") val logoUrl: String? = null,
    @SerializedName("theme_color") val themeColor: String = "indigo",
    @SerializedName("contact_email") val contactEmail: String = "",
    @SerializedName("contact_phone") val contactPhone: String = "",
    val address: String = "",
    val status: String = "Active",
    val plan: String = "Pro",
    val limits: InstitutionLimitsDto = InstitutionLimitsDto(),
    val settings: InstitutionSettingsDto = InstitutionSettingsDto(),
    val stats: InstitutionStatsDto = InstitutionStatsDto(),
    val superAdminEmail: String = ""
) {
    fun toInstitutionDto(): InstitutionDto = InstitutionDto(
        id = id,
        code = code,
        name = name,
        tagline = tagline,
        logoUrl = logoUrl,
        themeColor = themeColor,
        contactEmail = contactEmail,
        contactPhone = contactPhone,
        address = address,
        status = status,
        plan = plan,
        limits = limits,
        settings = settings
    )
}

data class PlatformOverviewDto(
    val totalInstitutions: Int = 0,
    val activeInstitutions: Int = 0,
    val suspendedInstitutions: Int = 0,
    val totalStudents: Int = 0,
    val totalTeachers: Int = 0,
    val totalDevices: Int = 0,
    val totalBatches: Int = 0,
    val recentInstitutions: List<PlatformInstitutionDto> = emptyList()
)

data class LoginInstitutionOption(
    val code: String = "",
    val name: String = "",
    @SerializedName("logo_url") val logoUrl: String? = null,
    @SerializedName("theme_color") val themeColor: String = "indigo"
)

sealed class LoginResult {
    data class Success(val user: UserDto) : LoginResult()
    data class RequiresInstitutionCode(
        val message: String,
        val institutions: List<LoginInstitutionOption>
    ) : LoginResult()
    data class Failure(val message: String) : LoginResult()
}

// ==========================================
// AUTH & USER
// ==========================================

data class AuthResponse(
    val success: Boolean = false,
    val message: String? = null,
    val token: String? = null,
    val user: UserDto? = null,
    val institution: InstitutionDto? = null
)

data class UserDto(
    @SerializedName("id") val idField: String? = null,
    @SerializedName("_id") val mongoId: String? = null,
    val email: String = "",
    val role: String = "Student",
    val institution: String? = null,
    val studentProfile: JsonElement? = null,
    @SerializedName("profile_pic") val profilePic: String? = null,
    @SerializedName("theme_color") val themeColor: String? = null,
    val createdAt: String? = null
) {
    val id: String get() = idField?.takeIf { it.isNotBlank() } ?: mongoId.orEmpty()
    val isPlatformAdmin: Boolean get() = role.equals("PlatformAdmin", ignoreCase = true)
    val isSuperAdmin: Boolean get() = role.equals("SuperAdmin", ignoreCase = true) || isPlatformAdmin
    val isTeacher: Boolean get() = role.equals("Teacher", ignoreCase = true)
    val isStaff: Boolean get() = isSuperAdmin || isTeacher
    val isStudent: Boolean get() = role.equals("Student", ignoreCase = true)

    fun studentProfileId(): String = studentProfile.asIdString()
    fun studentProfileObj(): StudentDto? = studentProfile.asObjectOrNull()
    fun displayName(): String = studentProfileObj()?.name?.takeIf { it.isNotBlank() }
        ?: email.substringBefore("@").replaceFirstChar { it.uppercase() }
}

// ==========================================
// STUDENTS, EXAMS, ATTENDANCE & FEES
// ==========================================

data class AttendanceMonthDto(
    val month: String = "",
    @SerializedName("total_classes") val totalClasses: Int = 0,
    val attended: Int = 0
)

data class TestScoreDto(
    @SerializedName("_id") val id: String = "",
    val subject: String = "",
    @SerializedName("test_name") val testName: String = "",
    @SerializedName("marks_obtained") val marksObtained: Double = 0.0,
    @SerializedName("total_marks") val totalMarks: Double = 100.0,
    val date: String? = null
) {
    val percentage: Double get() = if (totalMarks > 0) (marksObtained / totalMarks) * 100.0 else 0.0
}

data class AcademicHistoryDto(
    @SerializedName("_id") val id: String = "",
    @SerializedName("class_level") val classLevel: String = "",
    @SerializedName("academic_year") val academicYear: Int = 0,
    @SerializedName("roll_number") val rollNumber: String = "",
    @SerializedName("attendance_history") val attendanceHistory: List<AttendanceMonthDto> = emptyList(),
    @SerializedName("test_scores") val testScores: List<TestScoreDto> = emptyList(),
    @SerializedName("tuition_test_scores") val tuitionTestScores: List<TestScoreDto> = emptyList(),
    @SerializedName("fee_ledger") val feeLedger: List<MonthlyFeeDto> = emptyList(),
    @SerializedName("promoted_at") val promotedAt: String? = null,
    @SerializedName("promotion_status") val promotionStatus: String = "Promoted",
    @SerializedName("promotion_batch_id") val promotionBatchId: String? = null,
    @SerializedName("target_class_level") val targetClassLevel: String? = null,
    @SerializedName("promoted_to_year") val promotedToYear: Int? = null,
    @SerializedName("arrears_carried_forward") val arrearsCarriedForward: Double = 0.0
)

data class StudentDto(
    @SerializedName("_id") val id: String = "",
    val name: String = "",
    @SerializedName("roll_number") val rollNumber: String = "",
    @SerializedName("class_level") val classLevel: String = "",
    @SerializedName("joining_date") val joiningDate: String? = null,
    @SerializedName("parent_name") val parentName: String? = null,
    @SerializedName("parent_email") val parentEmail: String? = null,
    @SerializedName("primary_contact") val primaryContact: String? = null,
    @SerializedName("secondary_contact") val secondaryContact: String? = null,
    val status: String = "Active",
    @SerializedName("monthly_fee") val monthlyFee: Double = 0.0,
    @SerializedName("is_free_tier") val isFreeTier: Boolean = false,
    @SerializedName("fee_billing_mode") val feeBillingMode: String = "inherit",
    @SerializedName("effective_billing_mode") val effectiveBillingMode: String? = null,
    @SerializedName("active_billing_month") val activeBillingMonth: String? = null,
    @SerializedName("current_session_start") val currentSessionStart: String? = null,
    @SerializedName("graduation_year") val graduationYear: Int? = null,
    @SerializedName("arrears_balance") val arrearsBalance: Double = 0.0,
    @SerializedName("attendance_history") val attendanceHistory: List<AttendanceMonthDto> = emptyList(),
    @SerializedName("test_scores") val testScores: List<TestScoreDto> = emptyList(),
    @SerializedName("tuition_test_scores") val tuitionTestScores: List<TestScoreDto> = emptyList(),
    @SerializedName("academic_history") val academicHistory: List<AcademicHistoryDto> = emptyList(),
    @SerializedName("fee_status") val feeStatus: String? = null,
    val ledger: FeeLedgerDto? = null,
    // Computed fields when returned inside SpecialBatch.students
    @SerializedName("batch_attendance_pct") val batchAttendancePct: Double? = null,
    @SerializedName("batch_attended_sessions") val batchAttendedSessions: Int? = null,
    @SerializedName("batch_total_sessions") val batchTotalSessions: Int? = null,
    @SerializedName("batch_test_avg_pct") val batchTestAvgPct: Double? = null,
    @SerializedName("batch_tests_count") val batchTestsCount: Int? = null,
    @SerializedName("merit_score") val meritScore: Double? = null,
    @SerializedName("batch_merit_rank") val batchMeritRank: Int? = null
) {
    fun overallAttendancePct(): Int {
        val total = attendanceHistory.sumOf { it.totalClasses }
        val attended = attendanceHistory.sumOf { it.attended }
        return if (total > 0) ((attended * 100.0) / total).toInt() else 100
    }

    fun currentMonthAttendance(): AttendanceMonthDto? = attendanceHistory.lastOrNull()

    fun averageSchoolScorePct(): Double {
        if (testScores.isEmpty()) return 0.0
        return testScores.map { it.percentage }.average()
    }
}

data class DailyAttendanceLogDto(
    val date: String = "",
    @SerializedName("session_name") val sessionName: String = "",
    val status: String = "Present",
    val remarks: String? = null
)

data class AvailableSessionDto(
    @SerializedName("session_name") val sessionName: String = "",
    val subject: String? = null,
    val time: String? = null,
    val teacher: String? = null,
    @SerializedName("is_scheduled") val isScheduled: Boolean = false,
    @SerializedName("is_logged") val isLogged: Boolean = false
)

data class BulkAttendanceRecordDto(
    @SerializedName("student_id") val studentId: String = "",
    val status: String = "Present",
    val remarks: String? = null,
    val attended: Boolean = true
)

data class BulkAttendanceResponse(
    val success: Boolean = false,
    val exists: Boolean = false,
    @SerializedName("session_name") val sessionName: String = "Session 1",
    @SerializedName("available_sessions") val availableSessions: List<AvailableSessionDto> = emptyList(),
    val records: List<BulkAttendanceRecordDto> = emptyList()
)

data class PromoteResultItemDto(
    @SerializedName("_id") val id: String = "",
    val name: String = "",
    @SerializedName("oldClass") val oldClass: String = "",
    @SerializedName("newClass") val newClass: String = "",
    val status: String = "",
    @SerializedName("promotionStatus") val promotionStatus: String = "",
    @SerializedName("arrearsCarriedForward") val arrearsCarriedForward: Double = 0.0
)

data class PromoteSummaryDto(
    @SerializedName("eligibleCount") val eligibleCount: Int = 0,
    @SerializedName("skippedCount") val skippedCount: Int = 0,
    @SerializedName("promotedCount") val promotedCount: Int = 0,
    @SerializedName("retainedCount") val retainedCount: Int = 0,
    @SerializedName("graduatedCount") val graduatedCount: Int = 0,
    @SerializedName("defaultersCount") val defaultersCount: Int = 0,
    @SerializedName("totalOutgoingDues") val totalOutgoingDues: Double = 0.0,
    @SerializedName("totalArrearsToCarry") val totalArrearsToCarry: Double = 0.0,
    @SerializedName("biometricSlotsToFree") val biometricSlotsToFree: Int = 0,
    @SerializedName("specialBatchRemovals") val specialBatchRemovals: Int = 0
)

data class PromotePreviewStudentDto(
    @SerializedName("_id") val id: String = "",
    val name: String = "",
    @SerializedName("roll_number") val rollNumber: String = "",
    @SerializedName("oldClass") val oldClass: String = "",
    @SerializedName("newClass") val newClass: String = "",
    @SerializedName("promotionStatus") val promotionStatus: String = "Promoted",
    @SerializedName("examAvgPct") val examAvgPct: Double = 0.0,
    @SerializedName("attendancePct") val attendancePct: Double = 0.0,
    @SerializedName("outgoingArrears") val outgoingArrears: Double = 0.0,
    @SerializedName("carriedArrears") val carriedArrears: Double = 0.0,
    @SerializedName("currentMonthlyFee") val currentMonthlyFee: Double = 0.0,
    @SerializedName("newMonthlyFee") val newMonthlyFee: Double = 0.0,
    @SerializedName("isFreeTier") val isFreeTier: Boolean = false,
    @SerializedName("biometricSlotsCount") val biometricSlotsCount: Int = 0,
    @SerializedName("specialBatchCount") val specialBatchCount: Int = 0
)

data class PromotePreviewDataDto(
    val summary: PromoteSummaryDto = PromoteSummaryDto(),
    val students: List<PromotePreviewStudentDto> = emptyList()
)

data class PromoteResponse(
    val success: Boolean = false,
    @SerializedName("promotionBatchId") val promotionBatchId: String? = null,
    val message: String? = null,
    @SerializedName("skippedCount") val skippedCount: Int = 0,
    val summary: PromoteSummaryDto? = null,
    val data: List<PromoteResultItemDto> = emptyList()
)

data class PromoteBatchHistoryItemDto(
    @SerializedName("promotionBatchId") val promotionBatchId: String = "",
    @SerializedName("promotedAt") val promotedAt: String? = null,
    @SerializedName("academicYear") val academicYear: Int = 0,
    @SerializedName("promotedToYear") val promotedToYear: Int = 0,
    @SerializedName("totalStudents") val totalStudents: Int = 0,
    @SerializedName("promotedCount") val promotedCount: Int = 0,
    @SerializedName("retainedCount") val retainedCount: Int = 0,
    @SerializedName("graduatedCount") val graduatedCount: Int = 0,
    @SerializedName("totalArrearsCarried") val totalArrearsCarried: Double = 0.0,
    @SerializedName("sourceClasses") val sourceClasses: List<String> = emptyList(),
    @SerializedName("targetClasses") val targetClasses: List<String> = emptyList()
)

data class PromoteRollbackResponse(
    val success: Boolean = false,
    @SerializedName("restoredCount") val restoredCount: Int = 0,
    @SerializedName("biometricNotice") val biometricNotice: String? = null,
    val message: String? = null
)

// ==========================================
// FEES
// ==========================================

data class FeeTransactionDto(
    @SerializedName("_id") val id: String = "",
    @SerializedName("receipt_id") val receiptId: String? = null,
    val amount: Double = 0.0,
    @SerializedName("payment_date") val paymentDate: String? = null,
    @SerializedName("transaction_method") val transactionMethod: String? = null
)

data class MonthlyFeeDto(
    @SerializedName("month_name") val monthName: String = "",
    val status: String = "Unpaid",
    @SerializedName("amount_paid") val amountPaid: Double = 0.0,
    @SerializedName("payment_date") val paymentDate: String? = null,
    @SerializedName("receipt_id") val receiptId: String? = null,
    @SerializedName("transaction_method") val transactionMethod: String? = null,
    val transactions: List<FeeTransactionDto> = emptyList()
)

data class FeeLedgerDto(
    @SerializedName("_id") val id: String = "",
    @SerializedName("student_id") val studentRef: JsonElement? = null,
    val year: Int = 2026,
    val months: List<MonthlyFeeDto> = emptyList(),
    @SerializedName("arrears_balance") val arrearsBalance: Double = 0.0,
    @SerializedName("arrears_paid") val arrearsPaid: Double = 0.0,
    @SerializedName("arrears_status") val arrearsStatus: String = "None",
    @SerializedName("arrears_receipt_id") val arrearsReceiptId: String? = null,
    @SerializedName("arrears_payment_date") val arrearsPaymentDate: String? = null,
    @SerializedName("arrears_transaction_method") val arrearsTransactionMethod: String? = null
) {
    fun studentId(): String = studentRef.asIdString()
    fun studentObj(): StudentDto? = studentRef.asObjectOrNull()
}

data class FeeBreakdownDto(
    @SerializedName("paid_months") val paidMonths: Int = 0,
    @SerializedName("unpaid_months") val unpaidMonths: Int = 0,
    @SerializedName("partial_months") val partialMonths: Int = 0,
    @SerializedName("not_due_months") val notDueMonths: Int = 0,
    @SerializedName("arrears_due") val arrearsDue: Double = 0.0
)

data class FeeStatsDto(
    val totalExpectedRevenue: Double = 0.0,
    val actualCollectedRevenue: Double = 0.0,
    val outstandingBalance: Double = 0.0,
    @SerializedName("totalArrearsDue") val totalArrearsDue: Double = 0.0,
    @SerializedName("campusBillingMode") val campusBillingMode: String = "prepaid",
    @SerializedName("prepaidStudentsCount") val prepaidStudentsCount: Int = 0,
    @SerializedName("postpaidStudentsCount") val postpaidStudentsCount: Int = 0,
    @SerializedName("dueNowCount") val dueNowCount: Int = 0,
    @SerializedName("notDueYetCount") val notDueYetCount: Int = 0,
    val breakdown: FeeBreakdownDto = FeeBreakdownDto()
)

// ==========================================
// SUBJECTS, LMS & TIMETABLE
// ==========================================

data class SubjectDto(
    @SerializedName("_id") val id: String = "",
    val name: String = "",
    @SerializedName("class_level") val classLevel: String = "",
    @SerializedName("total_chapters") val totalChapters: Int = 4
)

data class StudyMaterialDto(
    @SerializedName("_id") val id: String = "",
    @SerializedName("class_level") val classLevel: String = "",
    val subject: String = "",
    @SerializedName("chapter_name") val chapterName: String = "",
    val status: String = "Drafting",
    @SerializedName("file_url") val fileUrl: String = "",
    @SerializedName("file_name") val fileName: String = "",
    @SerializedName("uploaded_at") val uploadedAt: String? = null,
    val createdAt: String? = null
)

data class TimetableSlotDto(
    val time: String = "",
    val subject: String = "",
    val teacher: String? = null,
    val grade: String = ""
)

data class TimetableDayDto(
    val day: String = "",
    val slots: List<TimetableSlotDto> = emptyList()
)

// ==========================================
// SPECIAL BATCHES
// ==========================================

data class BatchInstructorDto(
    @SerializedName("_id") val id: String = "",
    val email: String = "",
    val role: String = "Teacher",
    @SerializedName("profile_pic") val profilePic: String? = null
)

data class BatchScheduleSlotDto(
    @SerializedName("_id") val id: String = "",
    val day: String = "Monday",
    @SerializedName("period_name") val periodName: String = "Period 1",
    val subject: String = "",
    @SerializedName("instructor_name") val instructorName: String = "",
    @SerializedName("start_time") val startTime: String = "",
    @SerializedName("end_time") val endTime: String = "",
    val room: String = "Extra Room"
)

data class BatchExtraLessonDto(
    @SerializedName("_id") val id: String = "",
    val title: String = "",
    val subject: String = "",
    @SerializedName("chapter_name") val chapterName: String = "",
    val content: String = "",
    @SerializedName("file_url") val fileUrl: String = "",
    val filename: String = "",
    val filesize: String = "",
    @SerializedName("is_uploaded_asset") val isUploadedAsset: Boolean = false,
    @SerializedName("workflow_stage") val workflowStage: String = "Notes Distributed",
    val date: String? = null
)

data class BatchAttendanceEntryDto(
    val student: JsonElement? = null,
    val status: String = "Present",
    val remarks: String = ""
) {
    fun studentId(): String = student.asIdString()
    fun studentObj(): StudentDto? = student.asObjectOrNull()
}

data class BatchAttendanceSessionDto(
    @SerializedName("_id") val id: String = "",
    val date: String = "",
    @SerializedName("session_name") val sessionName: String = "Session 1",
    val records: List<BatchAttendanceEntryDto> = emptyList()
)

data class BatchScoreEntryDto(
    val student: JsonElement? = null,
    @SerializedName("marks_obtained") val marksObtained: Double = 0.0
) {
    fun studentId(): String = student.asIdString()
    fun studentObj(): StudentDto? = student.asObjectOrNull()
}

data class BatchTestScoreDto(
    @SerializedName("_id") val id: String = "",
    @SerializedName("test_name") val testName: String = "",
    val subject: String = "",
    val date: String? = null,
    @SerializedName("total_marks") val totalMarks: Double = 100.0,
    @SerializedName("passing_marks") val passingMarks: Double = 33.0,
    val scores: List<BatchScoreEntryDto> = emptyList()
)

data class SpecialBatchDto(
    @SerializedName("_id") val id: String = "",
    val name: String = "",
    val subject: String = "",
    val description: String = "",
    val instructor: JsonElement? = null,
    val students: List<JsonElement> = emptyList(),
    @SerializedName("batch_fee") val batchFee: Double = 0.0,
    val schedule: List<BatchScheduleSlotDto> = emptyList(),
    @SerializedName("extra_lessons") val extraLessons: List<BatchExtraLessonDto> = emptyList(),
    @SerializedName("attendance_records") val attendanceRecords: List<BatchAttendanceSessionDto> = emptyList(),
    @SerializedName("test_scores") val testScores: List<BatchTestScoreDto> = emptyList(),
    val status: String = "Active",
    @SerializedName("created_at") val createdAt: String? = null
) {
    fun instructorObj(): BatchInstructorDto? = instructor.asObjectOrNull()
    fun instructorId(): String = instructor.asIdString()
    fun studentList(): List<StudentDto> = students.mapNotNull { it.asObjectOrNull<StudentDto>() }
    fun studentIds(): List<String> = students.map { it.asIdString() }.filter { it.isNotBlank() }
}

data class BatchReportResponse(
    val success: Boolean = false,
    val message: String? = null,
    val sentCount: Int = 0,
    val errors: List<String> = emptyList()
)

// ==========================================
// CHATS
// ==========================================

data class ChatReactionDto(
    @SerializedName("_id") val id: String? = null,
    val emoji: String = "",
    @SerializedName("sender_name") val senderName: String = "",
    @SerializedName("sender_id") val senderId: String = ""
)

data class ChatMessageDto(
    @SerializedName("_id") val id: String = "",
    @SerializedName("class_level") val classLevel: String = "",
    @SerializedName("sender_id") val senderId: String? = null,
    @SerializedName("sender_name") val senderName: String = "",
    @SerializedName("sender_role") val senderRole: String = "Student",
    @SerializedName("message_text") val messageText: String = "",
    @SerializedName("reply_to") val replyTo: JsonElement? = null,
    val reactions: List<ChatReactionDto> = emptyList(),
    @SerializedName("created_at") val createdAtField: String? = null,
    val createdAt: String? = null
) {
    val timestamp: String get() = createdAtField?.takeIf { it.isNotBlank() } ?: createdAt.orEmpty()
    fun replyMessageObj(): ChatMessageDto? = replyTo.asObjectOrNull()
    fun parsedAttachment(): ChatAttachment? {
        val trimmed = messageText.trim()
        if (!trimmed.startsWith("{\"isAttachment\":true")) return null
        return try {
            SharedGson.fromJson(trimmed, ChatAttachment::class.java)
        } catch (_: Exception) {
            null
        }
    }
}

data class ChatAttachment(
    val isAttachment: Boolean = true,
    val type: String = "file", // "image" | "audio" | "file"
    val name: String? = null,
    val fileName: String? = null,
    val mimeType: String? = null,
    val content: String = "",
    val caption: String? = null,
    val durationSec: Int? = null
) {
    val displayName: String get() = name?.takeIf { it.isNotBlank() } ?: fileName?.takeIf { it.isNotBlank() } ?: "Attachment"
}

data class RoomMemberDto(
    @SerializedName("sender_id") val senderId: String = "",
    @SerializedName("sender_role") val senderRole: String = "",
    @SerializedName("sender_name") val senderName: String = ""
)

// ==========================================
// BIOMETRIC GATE SCANNER
// ==========================================

data class PendingCommandDto(
    @SerializedName("command_id") val commandId: String = "",
    val action: String = "NONE",
    @SerializedName("slot_id") val slotId: Int? = null,
    val student: JsonElement? = null,
    @SerializedName("student_name") val studentName: String = "",
    @SerializedName("finger_index") val fingerIndex: Int = 1,
    @SerializedName("finger_label") val fingerLabel: String = "Primary Finger",
    val status: String = "IDLE",
    val step: String = "",
    val progress: Int = 0,
    val message: String = "",
    @SerializedName("requested_at") val requestedAt: String? = null,
    @SerializedName("updated_at") val updatedAt: String? = null
)

data class TrayConfigDto(
    val enabled: Boolean = true,
    val mode: String = "LIMIT_360",
    @SerializedName("invert_direction") val invertDirection: Boolean = false,
    @SerializedName("speed_pct") val speedPct: Int = 80,
    @SerializedName("stop_us") val stopUs: Int = 1500,
    @SerializedName("open_ms") val openMs: Int = 1200,
    @SerializedName("close_ms") val closeMs: Int = 1200,
    @SerializedName("closed_angle") val closedAngle: Int = 0,
    @SerializedName("open_angle") val openAngle: Int = 90,
    @SerializedName("sweep_speed_dps") val sweepSpeedDps: Int = 120,
    @SerializedName("max_run_ms") val maxRunMs: Int = 6000,
    @SerializedName("auto_home_on_boot") val autoHomeOnBoot: Boolean = true
)

data class TraySwitchesDto(
    val closed: Boolean = false,
    val open: Boolean = false
)

data class BiometricDeviceDto(
    @SerializedName("_id") val id: String = "",
    @SerializedName("device_id") val deviceId: String = "",
    val name: String = "Main Gate Scanner",
    @SerializedName("api_key") val apiKey: String? = null,
    @SerializedName("sensing_enabled") val sensingEnabled: Boolean = true,
    @SerializedName("device_power_on") val devicePowerOn: Boolean = true,
    @SerializedName("auto_mark_attendance") val autoMarkAttendance: Boolean = true,
    @SerializedName("parent_alerts_enabled") val parentAlertsEnabled: Boolean = true,
    @SerializedName("cooldown_seconds") val cooldownSeconds: Int = 120,
    @SerializedName("pinned_session_name") val pinnedSessionName: String = "",
    @SerializedName("pending_command") val pendingCommand: PendingCommandDto = PendingCommandDto(),
    @SerializedName("command_queue") val commandQueue: List<PendingCommandDto> = emptyList(),
    @SerializedName("last_heartbeat") val lastHeartbeat: String? = null,
    @SerializedName("ip_address") val ipAddress: String = "",
    @SerializedName("firmware_version") val firmwareVersion: String = "",
    @SerializedName("total_templates") val totalTemplates: Int = 0,
    @SerializedName("tray_config") val trayConfig: TrayConfigDto = TrayConfigDto(),
    @SerializedName("tray_state") val trayState: String = "UNKNOWN",
    @SerializedName("tray_fault") val trayFault: String = "",
    @SerializedName("tray_switches") val traySwitches: TraySwitchesDto = TraySwitchesDto(),
    @SerializedName("is_online") val isOnline: Boolean = false,
    @SerializedName("queue_length") val queueLength: Int = 0,
    @SerializedName("enrolled_count") val enrolledCount: Int? = null
)

data class FingerprintTemplateDto(
    @SerializedName("_id") val id: String = "",
    @SerializedName("device_id") val deviceId: String = "",
    @SerializedName("slot_id") val slotId: Int = 0,
    val student: JsonElement? = null,
    @SerializedName("finger_index") val fingerIndex: Int = 1,
    @SerializedName("finger_label") val fingerLabel: String = "Primary Finger",
    @SerializedName("enrolled_at") val enrolledAt: String? = null
) {
    fun studentId(): String = student.asIdString()
    fun studentObj(): StudentDto? = student.asObjectOrNull()
}

data class GateNotificationDto(
    val paused: Boolean = false,
    @SerializedName("email_sent") val emailSent: Boolean = false,
    @SerializedName("email_to") val emailTo: String = "",
    @SerializedName("email_error") val emailError: String = "",
    @SerializedName("push_sent") val pushSent: Boolean = false,
    @SerializedName("sms_sent") val smsSent: Boolean = false,
    @SerializedName("whatsapp_link") val whatsappLink: String = ""
)

data class GateEntryLogDto(
    @SerializedName("_id") val id: String = "",
    val student: JsonElement? = null,
    @SerializedName("device_id") val deviceId: String = "",
    @SerializedName("slot_id") val slotId: Int? = null,
    val confidence: Int? = null,
    val date: String = "",
    @SerializedName("event_type") val eventType: String = "ENTRY",
    val timestamp: String = "",
    @SerializedName("paired_entry_time") val pairedEntryTime: String? = null,
    @SerializedName("duration_minutes") val durationMinutes: Int? = null,
    @SerializedName("attendance_marked") val attendanceMarked: Boolean = false,
    @SerializedName("attendance_session") val attendanceSession: String = "",
    val notification: GateNotificationDto = GateNotificationDto()
) {
    fun studentId(): String = student.asIdString()
    fun studentObj(): StudentDto? = student.asObjectOrNull()
}

data class GateLogsStatsDto(
    @SerializedName("entries_today") val entriesToday: Int = 0,
    @SerializedName("exits_today") val exitsToday: Int = 0,
    @SerializedName("inside_now") val insideNow: Int = 0,
    @SerializedName("attendance_synced") val attendanceSynced: Int = 0
)

data class GateLogsResponse(
    val success: Boolean = false,
    val date: String = "",
    val stats: GateLogsStatsDto = GateLogsStatsDto(),
    val data: List<GateEntryLogDto> = emptyList()
)

data class EnrollCommandDataDto(
    @SerializedName("slot_id") val slotId: Int = 0,
    @SerializedName("student_name") val studentName: String = "",
    @SerializedName("finger_index") val fingerIndex: Int = 1,
    @SerializedName("finger_label") val fingerLabel: String = "",
    val queued: Boolean = false,
    @SerializedName("queue_length") val queueLength: Int = 0,
    @SerializedName("pending_command") val pendingCommand: PendingCommandDto? = null
)

// ==========================================
// AUTOMATIONS
// ==========================================

data class SystemMemoryDto(
    val free: String = "",
    val total: String = "",
    val usage: String = ""
)

data class SystemStatusDto(
    val dbStatus: String = "Unknown",
    val studentCount: Int = 0,
    val ledgerCount: Int = 0,
    val subjectCount: Int = 0,
    val classCount: Int = 0,
    val mailerStatus: String = "",
    val memory: SystemMemoryDto = SystemMemoryDto(),
    val platform: String = "",
    val nodeVersion: String = "",
    val uptime: String = ""
)

data class ProgressReportItemDto(
    val studentName: String = "",
    val rollNumber: String = "",
    val parentName: String = "",
    val email: String? = null,
    val emailSent: Boolean = false,
    val phone: String = "",
    val whatsappLink: String = "",
    val averagePercentage: Double = 0.0,
    val attendanceRate: Double = 0.0
)

data class EmailRecipientDto(
    val studentName: String = "",
    val parentName: String = "",
    val email: String = ""
)

// Helper for extracting clean backend error messages from Retrofit HttpException
fun extractApiErrorMessage(rawBody: String?, fallback: String): String {
    if (rawBody.isNullOrBlank()) return fallback
    return try {
        val obj = SharedGson.fromJson(rawBody, JsonObject::class.java)
        obj?.get("message")?.takeIf { !it.isJsonNull }?.asString?.takeIf { it.isNotBlank() } ?: fallback
    } catch (_: Exception) {
        fallback
    }
}
