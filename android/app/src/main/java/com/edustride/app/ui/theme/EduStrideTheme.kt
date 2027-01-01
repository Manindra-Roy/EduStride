package com.edustride.app.ui.theme

import android.app.Activity
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import androidx.core.view.WindowCompat
import com.edustride.app.R

val OutfitFontFamily = FontFamily(
    Font(R.font.outfit_regular, FontWeight.Normal),
    Font(R.font.outfit_medium, FontWeight.Medium),
    Font(R.font.outfit_semibold, FontWeight.SemiBold),
    Font(R.font.outfit_bold, FontWeight.Bold),
    Font(R.font.outfit_extrabold, FontWeight.ExtraBold)
)

data class AccentSpec(
    val key: String,
    val label: String,
    val primary500: Color,
    val primary600: Color,
    val primary400: Color,
    val primary300: Color,
    val containerDark: Color,
    val containerLight: Color
)

val AccentPalettes: List<AccentSpec> = listOf(
    AccentSpec(
        key = "indigo",
        label = "Indigo Classy",
        primary500 = Color(0xFF6366F1),
        primary600 = Color(0xFF4F46E5),
        primary400 = Color(0xFF818CF8),
        primary300 = Color(0xFFA5B4FC),
        containerDark = Color(0xFF1F2250),
        containerLight = Color(0xFFE0E7FF)
    ),
    AccentSpec(
        key = "emerald",
        label = "Emerald Garden",
        primary500 = Color(0xFF10B981),
        primary600 = Color(0xFF059669),
        primary400 = Color(0xFF34D399),
        primary300 = Color(0xFF6EE7B7),
        containerDark = Color(0xFF0C3128),
        containerLight = Color(0xFFD1FAE5)
    ),
    AccentSpec(
        key = "amber",
        label = "Warm Amber",
        primary500 = Color(0xFFF59E0B),
        primary600 = Color(0xFFD97706),
        primary400 = Color(0xFFFBBF24),
        primary300 = Color(0xFFFCD34D),
        containerDark = Color(0xFF382609),
        containerLight = Color(0xFFFEF3C7)
    ),
    AccentSpec(
        key = "rose",
        label = "Crimson Rose",
        primary500 = Color(0xFFF43F5E),
        primary600 = Color(0xFFE11D48),
        primary400 = Color(0xFFFB7185),
        primary300 = Color(0xFFFDA4AF),
        containerDark = Color(0xFF3B1220),
        containerLight = Color(0xFFFFE4E6)
    ),
    AccentSpec(
        key = "violet",
        label = "Mystic Violet",
        primary500 = Color(0xFF8B5CF6),
        primary600 = Color(0xFF7C3AED),
        primary400 = Color(0xFFA78BFA),
        primary300 = Color(0xFFC4B5FD),
        containerDark = Color(0xFF281A49),
        containerLight = Color(0xFFEDE9FE)
    ),
    AccentSpec(
        key = "cyan",
        label = "Ocean Cyan",
        primary500 = Color(0xFF06B6D4),
        primary600 = Color(0xFF0891B2),
        primary400 = Color(0xFF22D3EE),
        primary300 = Color(0xFF67E8F9),
        containerDark = Color(0xFF0B303C),
        containerLight = Color(0xFFCFFAFE)
    )
)

fun accentByKey(key: String?): AccentSpec =
    AccentPalettes.firstOrNull { it.key.equals(key, ignoreCase = true) } ?: AccentPalettes.first()

data class EduExtendedColors(
    val isDark: Boolean,
    val accentSpec: AccentSpec,
    val canvas: Color,
    val surface: Color,
    val surfaceElevated: Color,
    val surfaceMuted: Color,
    val navSurface: Color,
    val border: Color,
    val borderStrong: Color,
    val highlightTop: Color,
    val textPrimary: Color,
    val textSecondary: Color,
    val textMuted: Color,
    val accent: Color,
    val accentDeep: Color,
    val accentSoft: Color,
    val success: Color,
    val successBg: Color,
    val warning: Color,
    val warningBg: Color,
    val danger: Color,
    val dangerBg: Color,
    val info: Color,
    val infoBg: Color,
    val chatBg: Color,
    val chatDot: Color,
    val incomingBubble: Color,
    val shimmerBase: Color,
    val shimmerHighlight: Color,
    val heroGradient: Brush
)

val LocalEduColors = staticCompositionLocalOf {
    buildEduColors(isDark = true, accent = AccentPalettes.first())
}

fun buildEduColors(isDark: Boolean, accent: AccentSpec): EduExtendedColors {
    return if (isDark) {
        EduExtendedColors(
            isDark = true,
            accentSpec = accent,
            canvas = Color(0xFF090B11),
            surface = Color(0xFF121521),
            surfaceElevated = Color(0xFF181C2C),
            surfaceMuted = Color(0xFF22273D),
            navSurface = Color(0xFF0E111B),
            border = Color(0x18FFFFFF),
            borderStrong = Color(0x2EFFFFFF),
            highlightTop = Color(0x14FFFFFF),
            textPrimary = Color(0xFFF8FAFC),
            textSecondary = Color(0xFFCBD5E1),
            textMuted = Color(0xFF8C9AB0),
            accent = accent.primary400,
            accentDeep = accent.primary600,
            accentSoft = accent.containerDark,
            success = Color(0xFF34D399),
            successBg = Color(0x2210B981),
            warning = Color(0xFFFBBF24),
            warningBg = Color(0x22F59E0B),
            danger = Color(0xFFFB7185),
            dangerBg = Color(0x22F43F5E),
            info = Color(0xFF38BDF8),
            infoBg = Color(0x220EA5E9),
            chatBg = Color(0xFF0B0E17),
            chatDot = Color(0xFF1B2036),
            incomingBubble = Color(0xFF181C2D),
            shimmerBase = Color(0xFF171B2A),
            shimmerHighlight = Color(0xFF242A42),
            heroGradient = Brush.linearGradient(
                colors = listOf(
                    accent.containerDark.copy(alpha = 0.92f),
                    Color(0xFF131726),
                    Color(0xFF10131F)
                )
            )
        )
    } else {
        EduExtendedColors(
            isDark = false,
            accentSpec = accent,
            canvas = Color(0xFFEDF2FA),
            surface = Color(0xFFFFFFFF),
            surfaceElevated = Color(0xFFF6F9FE),
            surfaceMuted = Color(0xFFE3EBF7),
            navSurface = Color(0xFAFFFFFF),
            border = Color(0x2B94A3B8),
            borderStrong = Color(0x5294A3B8),
            highlightTop = Color(0xFFFFFFFF),
            textPrimary = Color(0xFF0F172A),
            textSecondary = Color(0xFF334155),
            textMuted = Color(0xFF64748B),
            accent = if (accent.key == "amber") Color(0xFFB45309) else accent.primary600,
            accentDeep = accent.primary600,
            accentSoft = accent.containerLight,
            success = Color(0xFF047857),
            successBg = Color(0x1E10B981),
            warning = Color(0xFFB45309),
            warningBg = Color(0x22F59E0B),
            danger = Color(0xFFBE123C),
            dangerBg = Color(0x1DF43F5E),
            info = Color(0xFF0369A1),
            infoBg = Color(0x1E0284C7),
            chatBg = Color(0xFFEAEEF6),
            chatDot = Color(0xFFD5DFEE),
            incomingBubble = Color(0xFFFFFFFF),
            shimmerBase = Color(0xFFE2EAF6),
            shimmerHighlight = Color(0xFFFFFFFF),
            heroGradient = Brush.linearGradient(
                colors = listOf(
                    accent.containerLight.copy(alpha = 0.72f),
                    Color(0xFFFFFDF8),
                    Color(0xFFFFFFFF)
                )
            )
        )
    }
}

private val EduTypography = Typography(
    headlineLarge = TextStyle(fontFamily = OutfitFontFamily, fontWeight = FontWeight.ExtraBold, fontSize = 28.sp, lineHeight = 34.sp, letterSpacing = (-0.6).sp),
    headlineMedium = TextStyle(fontFamily = OutfitFontFamily, fontWeight = FontWeight.Bold, fontSize = 22.sp, lineHeight = 28.sp, letterSpacing = (-0.4).sp),
    headlineSmall = TextStyle(fontFamily = OutfitFontFamily, fontWeight = FontWeight.Bold, fontSize = 18.sp, lineHeight = 24.sp, letterSpacing = (-0.2).sp),
    titleLarge = TextStyle(fontFamily = OutfitFontFamily, fontWeight = FontWeight.Bold, fontSize = 18.sp, lineHeight = 24.sp, letterSpacing = (-0.2).sp),
    titleMedium = TextStyle(fontFamily = OutfitFontFamily, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, lineHeight = 21.sp),
    titleSmall = TextStyle(fontFamily = OutfitFontFamily, fontWeight = FontWeight.SemiBold, fontSize = 13.5.sp, lineHeight = 18.sp),
    bodyLarge = TextStyle(fontFamily = OutfitFontFamily, fontWeight = FontWeight.Normal, fontSize = 15.sp, lineHeight = 21.sp),
    bodyMedium = TextStyle(fontFamily = OutfitFontFamily, fontWeight = FontWeight.Normal, fontSize = 13.5.sp, lineHeight = 19.sp),
    bodySmall = TextStyle(fontFamily = OutfitFontFamily, fontWeight = FontWeight.Normal, fontSize = 12.sp, lineHeight = 16.sp),
    labelLarge = TextStyle(fontFamily = OutfitFontFamily, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, lineHeight = 18.sp),
    labelMedium = TextStyle(fontFamily = OutfitFontFamily, fontWeight = FontWeight.SemiBold, fontSize = 11.5.sp, lineHeight = 15.sp),
    labelSmall = TextStyle(fontFamily = OutfitFontFamily, fontWeight = FontWeight.SemiBold, fontSize = 10.sp, lineHeight = 13.sp)
)

@Composable
fun EduStrideTheme(
    darkTheme: Boolean,
    accentKey: String,
    content: @Composable () -> Unit
) {
    val accent = accentByKey(accentKey)
    val baseColors = buildEduColors(darkTheme, accent)
    val themeColorSpec = tween<Color>(durationMillis = 260, easing = FastOutSlowInEasing)

    val animatedCanvas by animateColorAsState(baseColors.canvas, themeColorSpec, label = "themeCanvas")
    val animatedSurface by animateColorAsState(baseColors.surface, themeColorSpec, label = "themeSurface")
    val animatedSurfaceElevated by animateColorAsState(baseColors.surfaceElevated, themeColorSpec, label = "themeSurfaceElevated")
    val animatedSurfaceMuted by animateColorAsState(baseColors.surfaceMuted, themeColorSpec, label = "themeSurfaceMuted")
    val animatedNavSurface by animateColorAsState(baseColors.navSurface, themeColorSpec, label = "themeNavSurface")
    val animatedTextPrimary by animateColorAsState(baseColors.textPrimary, themeColorSpec, label = "themeTextPrimary")
    val animatedTextSecondary by animateColorAsState(baseColors.textSecondary, themeColorSpec, label = "themeTextSecondary")

    val eduColors = baseColors.copy(
        canvas = animatedCanvas,
        surface = animatedSurface,
        surfaceElevated = animatedSurfaceElevated,
        surfaceMuted = animatedSurfaceMuted,
        navSurface = animatedNavSurface,
        textPrimary = animatedTextPrimary,
        textSecondary = animatedTextSecondary
    )

    val colorScheme = if (darkTheme) {
        darkColorScheme(
            primary = accent.primary500,
            onPrimary = Color.White,
            primaryContainer = accent.containerDark,
            onPrimaryContainer = accent.primary300,
            secondary = accent.primary400,
            onSecondary = Color.White,
            secondaryContainer = accent.containerDark,
            onSecondaryContainer = accent.primary300,
            tertiary = Color(0xFF10B981),
            onTertiary = Color.White,
            background = eduColors.canvas,
            onBackground = eduColors.textPrimary,
            surface = eduColors.surface,
            onSurface = eduColors.textPrimary,
            surfaceVariant = eduColors.surfaceElevated,
            onSurfaceVariant = eduColors.textSecondary,
            outline = eduColors.borderStrong,
            error = Color(0xFFF43F5E),
            onError = Color.White
        )
    } else {
        lightColorScheme(
            primary = accent.primary600,
            onPrimary = Color.White,
            primaryContainer = accent.containerLight,
            onPrimaryContainer = accent.primary600,
            secondary = accent.primary500,
            onSecondary = Color.White,
            secondaryContainer = accent.containerLight,
            onSecondaryContainer = accent.primary600,
            tertiary = Color(0xFF059669),
            onTertiary = Color.White,
            background = eduColors.canvas,
            onBackground = eduColors.textPrimary,
            surface = eduColors.surface,
            onSurface = eduColors.textPrimary,
            surfaceVariant = eduColors.surfaceElevated,
            onSurfaceVariant = eduColors.textSecondary,
            outline = eduColors.borderStrong,
            error = Color(0xFFE11D48),
            onError = Color.White
        )
    }

    val view = LocalView.current
    if (!view.isInEditMode) {
        SideEffect {
            val window = (view.context as? Activity)?.window
            if (window != null) {
                window.statusBarColor = baseColors.navSurface.toArgb()
                window.navigationBarColor = baseColors.navSurface.toArgb()
                val insets = WindowCompat.getInsetsController(window, view)
                insets.isAppearanceLightStatusBars = !darkTheme
                insets.isAppearanceLightNavigationBars = !darkTheme
            }
        }
    }

    CompositionLocalProvider(LocalEduColors provides eduColors) {
        MaterialTheme(
            colorScheme = colorScheme,
            typography = EduTypography,
            content = content
        )
    }
}
