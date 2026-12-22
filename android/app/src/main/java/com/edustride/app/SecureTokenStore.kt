package com.edustride.app

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.util.Base64
import android.util.Log
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Encrypts and stores the bearer JWT in SharedPreferences using an AES-256-GCM key
 * protected by the hardware-backed AndroidKeyStore.
 */
object SecureTokenStore {
    private const val TAG = "SecureTokenStore"
    private const val PREFS_NAME = "edustride_prefs"
    private const val LEGACY_TOKEN_KEY = "auth_token"
    private const val ENCRYPTED_TOKEN_KEY = "auth_token_enc"
    private const val KEYSTORE_PROVIDER = "AndroidKeyStore"
    private const val KEY_ALIAS = "edustride_auth_token_aes_key"
    private const val TRANSFORMATION = "AES/GCM/NoPadding"
    private const val GCM_TAG_BITS = 128
    private val lock = Any()

    private fun getOrCreateKey(): SecretKey {
        val keyStore = KeyStore.getInstance(KEYSTORE_PROVIDER).apply { load(null) }
        val existing = keyStore.getEntry(KEY_ALIAS, null) as? KeyStore.SecretKeyEntry
        if (existing != null) {
            return existing.secretKey
        }
        val keyGen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE_PROVIDER)
        val spec = KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        keyGen.init(spec)
        return keyGen.generateKey()
    }

    fun saveToken(context: Context, token: String): Boolean = synchronized(lock) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val cleanToken = token.trim()
        if (cleanToken.isEmpty()) {
            clearToken(context)
            return true
        }
        return try {
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
            val iv = cipher.iv
            val ciphertext = cipher.doFinal(cleanToken.toByteArray(StandardCharsets.UTF_8))
            val encoded = "${Base64.encodeToString(iv, Base64.NO_WRAP)}:${Base64.encodeToString(ciphertext, Base64.NO_WRAP)}"
            prefs.edit()
                .putString(ENCRYPTED_TOKEN_KEY, encoded)
                .remove(LEGACY_TOKEN_KEY)
                .apply()
            true
        } catch (e: Exception) {
            Log.e(TAG, "Failed to encrypt auth token via AndroidKeyStore", e)
            prefs.edit()
                .remove(ENCRYPTED_TOKEN_KEY)
                .remove(LEGACY_TOKEN_KEY)
                .apply()
            false
        }
    }

    fun readToken(context: Context): String = synchronized(lock) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val encrypted = prefs.getString(ENCRYPTED_TOKEN_KEY, "").orEmpty().trim()
        if (encrypted.isNotEmpty()) {
            return try {
                val parts = encrypted.split(":", limit = 2)
                if (parts.size != 2) return ""
                val iv = Base64.decode(parts[0], Base64.NO_WRAP)
                val ciphertext = Base64.decode(parts[1], Base64.NO_WRAP)
                val cipher = Cipher.getInstance(TRANSFORMATION)
                cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(GCM_TAG_BITS, iv))
                String(cipher.doFinal(ciphertext), StandardCharsets.UTF_8).trim()
            } catch (e: Exception) {
                if (e is AEADBadTagException || e is KeyPermanentlyInvalidatedException || e is IllegalArgumentException) {
                    Log.w(TAG, "Stored auth token permanently invalid/corrupt; clearing entry", e)
                    clearToken(context)
                } else {
                    Log.w(TAG, "Transient AndroidKeyStore error while reading token; preserving stored entry", e)
                }
                ""
            }
        }

        // Seamless one-time migration from legacy plaintext SharedPreferences entry
        val legacy = prefs.getString(LEGACY_TOKEN_KEY, "").orEmpty().trim()
        if (legacy.isNotEmpty()) {
            saveToken(context, legacy)
            return legacy
        }
        return ""
    }

    fun clearToken(context: Context) = synchronized(lock) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .remove(ENCRYPTED_TOKEN_KEY)
            .remove(LEGACY_TOKEN_KEY)
            .apply()
    }
}
