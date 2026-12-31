package com.edustride.app.data.repository

import com.edustride.app.data.local.*
import com.edustride.app.data.model.ChatMessageDto
import com.edustride.app.data.model.SharedGson
import com.edustride.app.data.model.StudentDto
import com.google.gson.reflect.TypeToken
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.lang.reflect.Type

class CacheRepository(private val db: EduStrideDatabase) {

    suspend fun <T> saveObject(key: String, value: T) = withContext(Dispatchers.IO) {
        try {
            val json = SharedGson.toJson(value)
            db.cacheDao().put(CacheEntryEntity(key, json, System.currentTimeMillis()))
        } catch (_: Exception) {
        }
    }

    suspend fun <T> readObject(key: String, clazz: Class<T>): T? = withContext(Dispatchers.IO) {
        try {
            val entry = db.cacheDao().get(key) ?: return@withContext null
            SharedGson.fromJson(entry.jsonPayload, clazz)
        } catch (_: Exception) {
            null
        }
    }

    suspend fun <T> readList(key: String, type: Type): List<T>? = withContext(Dispatchers.IO) {
        try {
            val entry = db.cacheDao().get(key) ?: return@withContext null
            SharedGson.fromJson<List<T>>(entry.jsonPayload, type)
        } catch (_: Exception) {
            null
        }
    }

    suspend fun cacheStudentsForClass(classLevel: String, students: List<StudentDto>) = withContext(Dispatchers.IO) {
        val now = System.currentTimeMillis()
        val entities = students.map { s ->
            CachedStudentEntity(
                id = s.id,
                classLevel = s.classLevel.uppercase(),
                rollNumber = s.rollNumber,
                name = s.name,
                feeStatus = s.feeStatus.orEmpty(),
                jsonPayload = SharedGson.toJson(s),
                updatedAt = now
            )
        }
        if (classLevel.equals("ALL", ignoreCase = true)) {
            db.studentCacheDao().clearAll()
        } else {
            db.studentCacheDao().deleteByClass(classLevel.uppercase())
        }
        if (entities.isNotEmpty()) {
            db.studentCacheDao().upsertAll(entities)
        }
    }

    suspend fun getCachedStudents(classLevel: String? = null): List<StudentDto> = withContext(Dispatchers.IO) {
        val rows = if (classLevel.isNullOrBlank() || classLevel.equals("ALL", ignoreCase = true)) {
            db.studentCacheDao().getAll()
        } else {
            db.studentCacheDao().getByClass(classLevel.uppercase())
        }
        rows.mapNotNull {
            try { SharedGson.fromJson(it.jsonPayload, StudentDto::class.java) } catch (_: Exception) { null }
        }
    }

    suspend fun replaceRoomMessages(room: String, messages: List<ChatMessageDto>) = withContext(Dispatchers.IO) {
        val normalized = normalizeRoomKey(room)
        db.chatCacheDao().clearRoom(normalized)
        val entities = messages.filter { it.id.isNotBlank() }.map { msg ->
            CachedChatMessageEntity(
                id = msg.id,
                room = normalized,
                createdAt = msg.timestamp,
                jsonPayload = SharedGson.toJson(msg)
            )
        }
        if (entities.isNotEmpty()) {
            db.chatCacheDao().upsertAll(entities)
        }
    }

    suspend fun upsertChatMessage(room: String, msg: ChatMessageDto) = withContext(Dispatchers.IO) {
        if (msg.id.isBlank()) return@withContext
        val normalized = normalizeRoomKey(room)
        db.chatCacheDao().upsert(
            CachedChatMessageEntity(
                id = msg.id,
                room = normalized,
                createdAt = msg.timestamp,
                jsonPayload = SharedGson.toJson(msg)
            )
        )
    }

    suspend fun deleteChatMessage(messageId: String) = withContext(Dispatchers.IO) {
        db.chatCacheDao().deleteById(messageId)
    }

    suspend fun getCachedMessages(room: String): List<ChatMessageDto> = withContext(Dispatchers.IO) {
        val normalized = normalizeRoomKey(room)
        db.chatCacheDao().getMessages(normalized).mapNotNull {
            try { SharedGson.fromJson(it.jsonPayload, ChatMessageDto::class.java) } catch (_: Exception) { null }
        }
    }

    suspend fun clearTenantCache() = withContext(Dispatchers.IO) {
        val savedUserEntry = db.cacheDao().get("current_user")
        db.cacheDao().clearAll()
        if (savedUserEntry != null) {
            db.cacheDao().put(savedUserEntry)
        }
        db.studentCacheDao().clearAll()
        db.chatCacheDao().clearAll()
    }

    suspend fun clearAll() = withContext(Dispatchers.IO) {
        db.cacheDao().clearAll()
        db.studentCacheDao().clearAll()
        db.chatCacheDao().clearAll()
    }

    companion object {
        fun normalizeRoomKey(room: String): String {
            val t = room.trim()
            return if (t.startsWith("BATCH_", ignoreCase = true)) {
                "BATCH_${t.substring(6)}"
            } else {
                t.uppercase()
            }
        }

        inline fun <reified T> listType(): Type =
            TypeToken.getParameterized(List::class.java, T::class.java).type
    }
}
