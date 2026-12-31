package com.edustride.app.data.remote

import android.content.Context
import com.edustride.app.BuildConfig
import com.edustride.app.SecureTokenStore
import com.edustride.app.data.local.AppPreferences
import com.edustride.app.data.model.SharedGson
import com.edustride.app.data.model.extractApiErrorMessage
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.HttpException
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import java.io.IOException
import java.util.concurrent.TimeUnit

class ApiClient(
    private val context: Context,
    private val prefs: AppPreferences
) {
    private val _unauthorizedEvents = MutableSharedFlow<Unit>(extraBufferCapacity = 1)
    val unauthorizedEvents = _unauthorizedEvents.asSharedFlow()

    private val defaultApiHost = BuildConfig.DEFAULT_API_URL.toHttpUrlOrNull()?.host

    private val authAndHostInterceptor = Interceptor { chain ->
        val original = chain.request()
        val desiredBase = prefs.getApiBaseUrl().toHttpUrlOrNull()

        // Only rewrite host & attach Bearer JWT for EduStride API requests — never touch external CDNs (e.g. res.cloudinary.com)
        val isApiHost = original.url.host.equals(defaultApiHost, ignoreCase = true) ||
            (desiredBase != null && original.url.host.equals(desiredBase.host, ignoreCase = true))

        if (!isApiHost) {
            return@Interceptor chain.proceed(original)
        }

        val targetUrl = if (desiredBase != null) {
            original.url.newBuilder()
                .scheme(desiredBase.scheme)
                .host(desiredBase.host)
                .port(desiredBase.port)
                .build()
        } else {
            original.url
        }

        val token = SecureTokenStore.readToken(context)
        val activeInstId = prefs.getActiveInstitutionId()
        val reqBuilder = original.newBuilder()
            .url(targetUrl)
            .header("Accept", "application/json")
        if (token.isNotEmpty() && original.header("Authorization").isNullOrBlank()) {
            reqBuilder.header("Authorization", "Bearer $token")
        }
        if (activeInstId.isNotEmpty() && original.header("X-Institution-Id").isNullOrBlank()) {
            reqBuilder.header("X-Institution-Id", activeInstId)
        }

        val response = chain.proceed(reqBuilder.build())
        val path = targetUrl.encodedPath
        if (response.code == 401 &&
            !path.endsWith("/api/auth/login") &&
            !path.endsWith("/api/auth/change-password") &&
            token.isNotEmpty() &&
            token == SecureTokenStore.readToken(context)
        ) {
            _unauthorizedEvents.tryEmit(Unit)
        }
        response
    }

    val okHttpClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(30, TimeUnit.SECONDS)
        .readTimeout(65, TimeUnit.SECONDS)
        .writeTimeout(60, TimeUnit.SECONDS)
        .addInterceptor(authAndHostInterceptor)
        .apply {
            if (BuildConfig.DEBUG) {
                addInterceptor(HttpLoggingInterceptor().apply {
                    level = HttpLoggingInterceptor.Level.BASIC
                })
            }
        }
        .build()

    val api: EduStrideApi = Retrofit.Builder()
        .baseUrl(BuildConfig.DEFAULT_API_URL.trimEnd('/') + "/")
        .client(okHttpClient)
        .addConverterFactory(GsonConverterFactory.create(SharedGson))
        .build()
        .create(EduStrideApi::class.java)
}

suspend inline fun <T> safeApiCall(
    fallbackError: String = "Request failed",
    crossinline block: suspend () -> T
): Result<T> {
    return try {
        Result.success(block())
    } catch (e: HttpException) {
        val raw = try { e.response()?.errorBody()?.string() } catch (_: Exception) { null }
        val msg = extractApiErrorMessage(raw, "$fallbackError (HTTP ${e.code()})")
        Result.failure(Exception(msg, e))
    } catch (e: IOException) {
        Result.failure(Exception("Network error — check your connection or server URL.", e))
    } catch (e: Exception) {
        Result.failure(Exception(e.message ?: fallbackError, e))
    }
}
