package com.edustride.app.data.local

import android.content.Context
import androidx.room.*

@Entity(tableName = "cache_entries")
data class CacheEntryEntity(
    @PrimaryKey val cacheKey: String,
    val jsonPayload: String,
    val updatedAt: Long
)

@Entity(
    tableName = "cached_students",
    indices = [Index(value = ["classLevel"]), Index(value = ["rollNumber"])]
)
data class CachedStudentEntity(
    @PrimaryKey val id: String,
    val classLevel: String,
    val rollNumber: String,
    val name: String,
    val feeStatus: String,
    val jsonPayload: String,
    val updatedAt: Long
)

@Entity(
    tableName = "cached_chat_messages",
    indices = [Index(value = ["room", "createdAt"])]
)
data class CachedChatMessageEntity(
    @PrimaryKey val id: String,
    val room: String,
    val createdAt: String,
    val jsonPayload: String
)

@Dao
interface CacheDao {
    @Query("SELECT * FROM cache_entries WHERE cacheKey = :key LIMIT 1")
    suspend fun get(key: String): CacheEntryEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun put(entry: CacheEntryEntity)

    @Query("DELETE FROM cache_entries WHERE cacheKey = :key")
    suspend fun delete(key: String)

    @Query("DELETE FROM cache_entries")
    suspend fun clearAll()
}

@Dao
interface StudentCacheDao {
    @Query("SELECT * FROM cached_students WHERE classLevel = :classLevel ORDER BY rollNumber ASC")
    suspend fun getByClass(classLevel: String): List<CachedStudentEntity>

    @Query("SELECT * FROM cached_students ORDER BY classLevel ASC, rollNumber ASC")
    suspend fun getAll(): List<CachedStudentEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAll(items: List<CachedStudentEntity>)

    @Query("DELETE FROM cached_students WHERE classLevel = :classLevel")
    suspend fun deleteByClass(classLevel: String)

    @Query("DELETE FROM cached_students")
    suspend fun clearAll()
}

@Dao
interface ChatCacheDao {
    @Query("SELECT * FROM cached_chat_messages WHERE room = :room ORDER BY createdAt ASC")
    suspend fun getMessages(room: String): List<CachedChatMessageEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAll(items: List<CachedChatMessageEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(item: CachedChatMessageEntity)

    @Query("DELETE FROM cached_chat_messages WHERE id = :messageId")
    suspend fun deleteById(messageId: String)

    @Query("DELETE FROM cached_chat_messages WHERE room = :room")
    suspend fun clearRoom(room: String)

    @Query("DELETE FROM cached_chat_messages")
    suspend fun clearAll()
}

@Database(
    entities = [
        CacheEntryEntity::class,
        CachedStudentEntity::class,
        CachedChatMessageEntity::class
    ],
    version = 1,
    exportSchema = false
)
abstract class EduStrideDatabase : RoomDatabase() {
    abstract fun cacheDao(): CacheDao
    abstract fun studentCacheDao(): StudentCacheDao
    abstract fun chatCacheDao(): ChatCacheDao

    companion object {
        @Volatile
        private var INSTANCE: EduStrideDatabase? = null

        fun getInstance(context: Context): EduStrideDatabase {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: Room.databaseBuilder(
                    context.applicationContext,
                    EduStrideDatabase::class.java,
                    "edustride_native_cache.db"
                )
                    .fallbackToDestructiveMigration()
                    .build()
                    .also { INSTANCE = it }
            }
        }
    }
}
