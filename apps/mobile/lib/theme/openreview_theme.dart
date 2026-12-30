import 'package:material_ui/material_ui.dart';

class OpenReviewTheme {
  static const Color paper = Color(0xFFFAF7F2);
  static const Color surface = Color(0xFFFFFFFF);
  static const Color stoneLine = Color(0xFFE6DEC9);
  static const Color ink = Color(0xFF1F1B16);
  static const Color inkMuted = Color(0xFF635A4E);
  static const Color terracotta = Color(0xFFB8472A);
  static const Color sage = Color(0xFF1E6B52);
  static const Color sageSoft = Color(0xFFEBF4F0);
  static const Color ochre = Color(0xFFC57F1E);
  static const Color ochreSoft = Color(0xFFFBF3E4);

  static ThemeData light() {
    final scheme = ColorScheme.fromSeed(
      seedColor: terracotta,
      primary: terracotta,
      secondary: sage,
      surface: surface,
      onSurface: ink,
    );
    return ThemeData(
      useMaterial3: true,
      colorScheme: scheme,
      scaffoldBackgroundColor: paper,
      appBarTheme: const AppBarTheme(
        backgroundColor: paper,
        foregroundColor: ink,
        elevation: 0,
        surfaceTintColor: Colors.transparent,
      ),
      cardTheme: CardThemeData(
        color: surface,
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16),
          side: const BorderSide(color: stoneLine),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: paper,
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: stoneLine),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: stoneLine),
        ),
      ),
    );
  }
}
