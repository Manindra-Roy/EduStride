package com.edustride.app

import android.app.Application
import coil.ImageLoader
import coil.ImageLoaderFactory
import com.edustride.app.data.call.NativeVoiceCallManager
import com.edustride.app.data.local.AppPreferences
import com.edustride.app.data.local.EduStrideDatabase
import com.edustride.app.data.realtime.RealtimeSocketManager
import com.edustride.app.data.remote.ApiClient
import com.edustride.app.data.repository.CacheRepository

class EduStrideApp : Application(), ImageLoaderFactory {

    lateinit var prefs: AppPreferences
        private set
    lateinit var apiClient: ApiClient
        private set
    lateinit var database: EduStrideDatabase
        private set
    lateinit var cache: CacheRepository
        private set
    lateinit var socketManager: RealtimeSocketManager
        private set
    lateinit var callManager: NativeVoiceCallManager
        private set

    override fun onCreate() {
        super.onCreate()
        instance = this
        prefs = AppPreferences(this)
        apiClient = ApiClient(this, prefs)
        database = EduStrideDatabase.getInstance(this)
        cache = CacheRepository(database)
        socketManager = RealtimeSocketManager(this, prefs)
        callManager = NativeVoiceCallManager(this, socketManager)
    }

    override fun newImageLoader(): ImageLoader {
        return ImageLoader.Builder(this)
            .okHttpClient(apiClient.okHttpClient)
            .crossfade(true)
            .build()
    }

    companion object {
        lateinit var instance: EduStrideApp
            private set
    }
}
