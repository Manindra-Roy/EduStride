package com.edustride.app.data.remote

import com.edustride.app.data.model.*
import com.google.gson.JsonObject
import okhttp3.MultipartBody
import okhttp3.RequestBody
import retrofit2.http.*

interface EduStrideApi {

    // ========================
    // AUTH
    // ========================
    @GET("api/auth/init-status")
    suspend fun getInitStatus(): InitStatusResponse

    @POST("api/auth/login")
    suspend fun login(@Body body: Map<String, @JvmSuppressWildcards Any?>): AuthResponse

    @POST("api/auth/register")
    suspend fun register(@Body body: Map<String, @JvmSuppressWildcards Any?>): AuthResponse

    @POST("api/auth/logout")
    suspend fun logout(): ApiMessageResponse

    @GET("api/auth/me")
    suspend fun getMe(): AuthResponse

    @Multipart
    @PUT("api/auth/profile-pic")
    suspend fun uploadProfilePic(@Part avatar: MultipartBody.Part): ProfilePicResponse

    @PUT("api/auth/theme")
    suspend fun updateUserTheme(@Body body: JsonObject): ThemeResponse

    @PUT("api/auth/change-password")
    suspend fun changePassword(@Body body: Map<String, @JvmSuppressWildcards Any?>): ChangePasswordResponse

    @GET("api/auth/teachers")
    suspend fun getTeachers(): ApiDataResponse<List<UserDto>>

    @DELETE("api/auth/teachers/{id}")
    suspend fun deleteTeacher(@Path("id") id: String): ApiMessageResponse

    @GET("api/auth/students")
    suspend fun getStudentAccounts(): ApiDataResponse<List<UserDto>>

    @DELETE("api/auth/students/{id}")
    suspend fun deleteStudentAccount(@Path("id") id: String): ApiMessageResponse

    @PUT("api/auth/students/{id}/email")
    suspend fun updateStudentEmail(
        @Path("id") id: String,
        @Body body: Map<String, @JvmSuppressWildcards Any?>
    ): ApiMessageResponse

    @PUT("api/auth/users/{id}/reset-password")
    suspend fun resetUserPassword(
        @Path("id") id: String,
        @Body body: Map<String, @JvmSuppressWildcards Any?>
    ): ApiMessageResponse

    // ========================
    // SYSTEM
    // ========================
    @GET("api/system/theme")
    suspend fun getSystemTheme(): ThemeResponse

    @PUT("api/system/theme")
    suspend fun updateSystemTheme(@Body body: Map<String, @JvmSuppressWildcards Any?>): ThemeResponse

    @GET("api/system/call-settings")
    suspend fun getCallSettings(): CallSettingsResponse

    @PUT("api/system/call-settings")
    suspend fun updateCallSettings(@Body body: Map<String, @JvmSuppressWildcards Any?>): CallSettingsResponse

    // ========================
    // CLASSES
    // ========================
    @GET("api/classes")
    suspend fun getClasses(): ApiDataResponse<List<String>>

    @POST("api/classes")
    suspend fun createClass(@Body body: Map<String, @JvmSuppressWildcards Any?>): ApiDataResponse<String>

    @PUT("api/classes/order")
    suspend fun reorderClasses(@Body body: Map<String, @JvmSuppressWildcards Any?>): ApiMessageResponse

    @PUT("api/classes/{name}")
    suspend fun renameClass(
        @Path("name") name: String,
        @Body body: Map<String, @JvmSuppressWildcards Any?>
    ): ApiMessageResponse

    @DELETE("api/classes/{name}")
    suspend fun deleteClass(@Path("name") name: String): ApiMessageResponse

    // ========================
    // STUDENTS & ATTENDANCE
    // ========================
    @GET("api/students")
    suspend fun getStudents(
        @Query("class_level") classLevel: String? = null,
        @Query("search") search: String? = null,
        @Query("fee_status") feeStatus: String? = null,
        @Query("status") status: String? = null,
        @Query("include_graduated") includeGraduated: String? = null,
        @Query("page") page: Int = 1,
        @Query("limit") limit: Int = 500
    ): ApiDataResponse<List<StudentDto>>

    @GET("api/students/{id}")
    suspend fun getStudentById(@Path("id") id: String): ApiDataResponse<StudentDto>

    @POST("api/students")
    suspend fun createStudent(@Body body: Map<String, @JvmSuppressWildcards Any?>): ApiDataResponse<StudentDto>

    @PUT("api/students/{id}")
    suspend fun updateStudent(
        @Path("id") id: String,
        @Body body: Map<String, @JvmSuppressWildcards Any?>
    ): ApiDataResponse<StudentDto>

    @DELETE("api/students/{id}")
    suspend fun deleteStudent(@Path("id") id: String): ApiMessageResponse

    @GET("api/students/attendance/bulk")
    suspend fun getBulkAttendance(
        @Query("class_level") classLevel: String,
        @Query("date") date: String,
        @Query("session_name") sessionName: String? = null
    ): BulkAttendanceResponse

    @POST("api/students/attendance/bulk")
    suspend fun saveBulkAttendance(@Body body: Map<String, @JvmSuppressWildcards Any?>): ApiMessageResponse

    @PATCH("api/students/{id}/attendance")
    suspend fun patchStudentAttendance(
        @Path("id") id: String,
        @Body body: Map<String, @JvmSuppressWildcards Any?>
    ): ApiMessageResponse

    @GET("api/students/{id}/attendance")
    suspend fun getStudentAttendance(
        @Path("id") id: String,
        @Query("scope") scope: String? = null
    ): ApiDataResponse<List<DailyAttendanceLogDto>>

    @POST("api/students/{id}/test-scores")
    suspend fun addSchoolTestScore(
        @Path("id") id: String,
        @Body body: Map<String, @JvmSuppressWildcards Any?>
    ): ApiDataResponse<StudentDto>

    @PUT("api/students/{id}/test-scores/{scoreId}")
    suspend fun updateSchoolTestScore(
        @Path("id") id: String,
        @Path("scoreId") scoreId: String,
        @Body body: Map<String, @JvmSuppressWildcards Any?>
    ): ApiDataResponse<StudentDto>

    @DELETE("api/students/{id}/test-scores/{scoreId}")
    suspend fun deleteSchoolTestScore(
        @Path("id") id: String,
        @Path("scoreId") scoreId: String
    ): ApiDataResponse<StudentDto>

    @POST("api/students/{id}/tuition-test-scores")
    suspend fun addTuitionTestScore(
        @Path("id") id: String,
        @Body body: Map<String, @JvmSuppressWildcards Any?>
    ): ApiDataResponse<StudentDto>

    @PUT("api/students/{id}/tuition-test-scores/{scoreId}")
    suspend fun updateTuitionTestScore(
        @Path("id") id: String,
        @Path("scoreId") scoreId: String,
        @Body body: Map<String, @JvmSuppressWildcards Any?>
    ): ApiDataResponse<StudentDto>

    @DELETE("api/students/{id}/tuition-test-scores/{scoreId}")
    suspend fun deleteTuitionTestScore(
        @Path("id") id: String,
        @Path("scoreId") scoreId: String
    ): ApiDataResponse<StudentDto>

    @POST("api/students/promote/preview")
    suspend fun previewPromotion(@Body body: Map<String, @JvmSuppressWildcards Any?>): ApiDataResponse<PromotePreviewDataDto>

    @GET("api/students/promote/batches")
    suspend fun getPromotionBatches(): ApiDataResponse<List<PromoteBatchHistoryItemDto>>

    @POST("api/students/promote/rollback")
    suspend fun rollbackPromotion(@Body body: Map<String, @JvmSuppressWildcards Any?>): PromoteRollbackResponse

    @POST("api/students/promote")
    suspend fun promoteStudents(@Body body: Map<String, @JvmSuppressWildcards Any?>): PromoteResponse

    // ========================
    // SUBJECTS & LMS
    // ========================
    @GET("api/subjects")
    suspend fun getSubjects(@Query("class_level") classLevel: String? = null): ApiDataResponse<List<SubjectDto>>

    @POST("api/subjects")
    suspend fun createSubject(@Body body: Map<String, @JvmSuppressWildcards Any?>): ApiDataResponse<SubjectDto>

    @PUT("api/subjects/{id}")
    suspend fun updateSubject(
        @Path("id") id: String,
        @Body body: Map<String, @JvmSuppressWildcards Any?>
    ): ApiDataResponse<SubjectDto>

    @DELETE("api/subjects/{id}")
    suspend fun deleteSubject(@Path("id") id: String): ApiMessageResponse

    @GET("api/study-materials")
    suspend fun getStudyMaterials(
        @Query("class_level") classLevel: String? = null,
        @Query("subject") subject: String? = null
    ): ApiDataResponse<List<StudyMaterialDto>>

    @Multipart
    @POST("api/study-materials/upload")
    suspend fun uploadStudyMaterial(
        @Part file: MultipartBody.Part,
        @Part("class_level") classLevel: RequestBody,
        @Part("subject") subject: RequestBody,
        @Part("chapter_name") chapterName: RequestBody,
        @Part("status") status: RequestBody
    ): ApiDataResponse<StudyMaterialDto>

    @PUT("api/study-materials/{id}")
    suspend fun updateStudyMaterial(
        @Path("id") id: String,
        @Body body: Map<String, @JvmSuppressWildcards Any?>
    ): ApiDataResponse<StudyMaterialDto>

    @DELETE("api/study-materials/{id}")
    suspend fun deleteStudyMaterial(@Path("id") id: String): ApiMessageResponse

    // ========================
    // TIMETABLE
    // ========================
    @GET("api/timetable")
    suspend fun getTimetable(): ApiDataResponse<List<TimetableDayDto>>

    @PUT("api/timetable")
    suspend fun updateTimetable(@Body body: Map<String, @JvmSuppressWildcards Any?>): ApiDataResponse<List<TimetableDayDto>>

    // ========================
    // FEES
    // ========================
    @GET("api/fees/stats")
    suspend fun getFeeStats(): ApiDataResponse<FeeStatsDto>

    @GET("api/fees/ledger/{studentId}")
    suspend fun getFeeLedger(@Path("studentId") studentId: String): ApiDataResponse<FeeLedgerDto>

    @PUT("api/fees/manual")
    suspend fun updateManualFee(@Body body: Map<String, @JvmSuppressWildcards Any?>): ApiDataResponse<FeeLedgerDto>

    @PUT("api/fees/arrears")
    suspend fun updateFeeArrears(@Body body: Map<String, @JvmSuppressWildcards Any?>): ApiDataResponse<FeeLedgerDto>

    // ========================
    // SPECIAL BATCHES
    // ========================
    @GET("api/special-batches")
    suspend fun getSpecialBatches(
        @Query("my_batches") myBatches: String? = null,
        @Query("status") status: String? = null
    ): ApiDataResponse<List<SpecialBatchDto>>

    @GET("api/special-batches/{id}")
    suspend fun getSpecialBatch(@Path("id") id: String): ApiDataResponse<SpecialBatchDto>

    @POST("api/special-batches")
    suspend fun createSpecialBatch(@Body body: Map<String, @JvmSuppressWildcards Any?>): ApiDataResponse<SpecialBatchDto>

    @PUT("api/special-batches/{id}")
    suspend fun updateSpecialBatch(
        @Path("id") id: String,
        @Body body: Map<String, @JvmSuppressWildcards Any?>
    ): ApiDataResponse<SpecialBatchDto>

    @DELETE("api/special-batches/{id}")
    suspend fun deleteSpecialBatch(@Path("id") id: String): ApiMessageResponse

    @POST("api/special-batches/{id}/students")
    suspend fun addBatchStudents(
        @Path("id") id: String,
        @Body body: Map<String, @JvmSuppressWildcards Any?>
    ): ApiDataResponse<SpecialBatchDto>

    @DELETE("api/special-batches/{id}/students/{studentId}")
    suspend fun removeBatchStudent(
        @Path("id") id: String,
        @Path("studentId") studentId: String
    ): ApiDataResponse<SpecialBatchDto>

    @Multipart
    @POST("api/special-batches/{id}/extra-lessons")
    suspend fun uploadBatchLesson(
        @Path("id") id: String,
        @Part file: MultipartBody.Part?,
        @Part("title") title: RequestBody,
        @Part("subject") subject: RequestBody?,
        @Part("chapter_name") chapterName: RequestBody?,
        @Part("content") content: RequestBody?,
        @Part("workflow_stage") workflowStage: RequestBody
    ): ApiDataResponse<SpecialBatchDto>

    @DELETE("api/special-batches/{id}/extra-lessons/{lessonId}")
    suspend fun deleteBatchLesson(
        @Path("id") id: String,
        @Path("lessonId") lessonId: String
    ): ApiDataResponse<SpecialBatchDto>

    @POST("api/special-batches/{id}/attendance")
    suspend fun saveBatchAttendance(
        @Path("id") id: String,
        @Body body: Map<String, @JvmSuppressWildcards Any?>
    ): ApiDataResponse<SpecialBatchDto>

    @POST("api/special-batches/{id}/test-scores")
    suspend fun addBatchTestScore(
        @Path("id") id: String,
        @Body body: Map<String, @JvmSuppressWildcards Any?>
    ): ApiDataResponse<SpecialBatchDto>

    @DELETE("api/special-batches/{id}/test-scores/{testId}")
    suspend fun deleteBatchTestScore(
        @Path("id") id: String,
        @Path("testId") testId: String
    ): ApiDataResponse<SpecialBatchDto>

    @DELETE("api/special-batches/{id}/schedule/{slotId}")
    suspend fun deleteBatchScheduleSlot(
        @Path("id") id: String,
        @Path("slotId") slotId: String
    ): ApiDataResponse<SpecialBatchDto>

    @POST("api/special-batches/{id}/trigger-report")
    suspend fun triggerBatchReport(@Path("id") id: String): BatchReportResponse

    // ========================
    // CHATS
    // ========================
    @GET("api/chats/{room}")
    suspend fun getChatMessages(@Path("room") room: String): ApiDataResponse<List<ChatMessageDto>>

    @Multipart
    @POST("api/chats/upload")
    suspend fun uploadChatAttachment(@Part file: MultipartBody.Part): ChatUploadResponse

    // ========================
    // BIOMETRIC GATE
    // ========================
    @GET("api/biometric/devices")
    suspend fun getBiometricDevices(): ApiDataResponse<List<BiometricDeviceDto>>

    @POST("api/biometric/devices")
    suspend fun createBiometricDevice(@Body body: Map<String, @JvmSuppressWildcards Any?>): ApiDataResponse<BiometricDeviceDto>

    @PUT("api/biometric/devices/{deviceId}/toggle")
    suspend fun updateBiometricDevice(
        @Path("deviceId") deviceId: String,
        @Body body: Map<String, @JvmSuppressWildcards Any?>
    ): ApiDataResponse<BiometricDeviceDto>

    @POST("api/biometric/devices/{deviceId}/enroll")
    suspend fun enrollFingerprint(
        @Path("deviceId") deviceId: String,
        @Body body: Map<String, @JvmSuppressWildcards Any?>
    ): ApiDataResponse<EnrollCommandDataDto>

    @DELETE("api/biometric/devices/{deviceId}/templates/{studentId}")
    suspend fun deleteFingerprintTemplate(
        @Path("deviceId") deviceId: String,
        @Path("studentId") studentId: String,
        @Query("slot_id") slotId: Int? = null,
        @Query("finger_index") fingerIndex: Int? = null
    ): ApiMessageResponse

    @POST("api/biometric/devices/{deviceId}/sync-slots")
    suspend fun syncBiometricSlots(@Path("deviceId") deviceId: String): ApiMessageResponse

    @POST("api/biometric/devices/{deviceId}/tray-command")
    suspend fun sendTrayCommand(
        @Path("deviceId") deviceId: String,
        @Body body: Map<String, @JvmSuppressWildcards Any?>
    ): ApiMessageResponse

    @POST("api/biometric/devices/{deviceId}/reboot")
    suspend fun rebootBiometricDevice(@Path("deviceId") deviceId: String): ApiMessageResponse

    @POST("api/biometric/devices/{deviceId}/clear-all")
    suspend fun clearAllFingerprints(@Path("deviceId") deviceId: String): ApiMessageResponse

    @POST("api/biometric/devices/{deviceId}/cancel-command")
    suspend fun cancelBiometricCommand(
        @Path("deviceId") deviceId: String,
        @Body body: Map<String, @JvmSuppressWildcards Any?>
    ): ApiMessageResponse

    @GET("api/biometric/templates/{deviceId}")
    suspend fun getBiometricTemplates(@Path("deviceId") deviceId: String): ApiDataResponse<List<FingerprintTemplateDto>>

    @GET("api/biometric/logs")
    suspend fun getBiometricLogs(
        @Query("date") date: String? = null,
        @Query("class_level") classLevel: String? = null,
        @Query("event_type") eventType: String? = null,
        @Query("search") search: String? = null,
        @Query("limit") limit: Int = 200
    ): GateLogsResponse

    // ========================
    // AUTOMATIONS
    // ========================
    @GET("api/automations/status")
    suspend fun getAutomationStatus(): ApiDataResponse<SystemStatusDto>

    @POST("api/automations/trigger-fee-nag")
    suspend fun triggerFeeNag(): ApiMessageResponse

    @POST("api/automations/trigger-attendance-alert")
    suspend fun triggerAttendanceAlert(): ApiMessageResponse

    @POST("api/automations/trigger-progress-report")
    suspend fun triggerProgressReport(
        @Body body: Map<String, @JvmSuppressWildcards Any?>
    ): ApiDataResponse<List<ProgressReportItemDto>>

    @POST("api/automations/send-custom-email")
    suspend fun sendCustomEmail(
        @Body body: Map<String, @JvmSuppressWildcards Any?>
    ): ApiDataResponse<List<EmailRecipientDto>>

    @GET("api/system/billing-mode")
    suspend fun getBillingMode(): BillingModeResponse

    @PUT("api/system/billing-mode")
    suspend fun updateBillingMode(
        @Body body: Map<String, @JvmSuppressWildcards Any?>
    ): BillingModeResponse

    // ========================
    // INSTITUTION & PLATFORM
    // ========================
    @GET("api/auth/institution/{code}")
    suspend fun lookupInstitution(@Path("code") code: String): InstitutionLookupResponse

    @GET("api/system/institution")
    suspend fun getActiveInstitution(): InstitutionLookupResponse

    @PUT("api/system/institution")
    suspend fun updateActiveInstitution(
        @Body body: Map<String, @JvmSuppressWildcards Any?>
    ): InstitutionLookupResponse

    @GET("api/platform/overview")
    suspend fun getPlatformOverview(): ApiDataResponse<PlatformOverviewDto>

    @GET("api/platform/institutions")
    suspend fun getPlatformInstitutions(): ApiDataResponse<List<PlatformInstitutionDto>>

    @POST("api/platform/institutions")
    suspend fun createPlatformInstitution(
        @Body body: Map<String, @JvmSuppressWildcards Any?>
    ): ApiDataResponse<PlatformInstitutionDto>

    @PUT("api/platform/institutions/{id}")
    suspend fun updatePlatformInstitution(
        @Path("id") id: String,
        @Body body: Map<String, @JvmSuppressWildcards Any?>
    ): ApiDataResponse<PlatformInstitutionDto>

    @POST("api/platform/institutions/{id}/reset-admin-password")
    suspend fun resetInstitutionAdminPassword(
        @Path("id") id: String,
        @Body body: Map<String, @JvmSuppressWildcards Any?>
    ): ApiMessageResponse

    @DELETE("api/platform/institutions/{id}")
    suspend fun deletePlatformInstitution(
        @Path("id") id: String,
        @Query("confirm_code") confirmCode: String
    ): ApiMessageResponse
}
