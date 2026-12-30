import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../l10n/strings.dart';
import '../services/api_client.dart';

class AppState extends ChangeNotifier {
  AppState({ApiClient? apiClient}) : api = apiClient ?? ApiClient();

  final ApiClient api;
  Map<String, dynamic>? user;
  String locale = 'en';
  bool initialized = false;

  AppStrings get strings => AppStrings(locale);
  bool get isSignedIn => user != null;

  Future<void> init() async {
    final prefs = await SharedPreferences.getInstance();
    locale = prefs.getString('openreview.locale') ?? 'en';
    await api.loadTokens();
    if (api.hasSession) {
      await refreshUser();
    }
    initialized = true;
    notifyListeners();
  }

  Future<void> setLocale(String next) async {
    locale = next == 'hi' ? 'hi' : 'en';
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('openreview.locale', locale);
    notifyListeners();
  }

  Future<void> refreshUser() async {
    try {
      final me = await api.request('GET', '/auth/me', auth: true);
      user = me as Map<String, dynamic>;
    } catch (_) {
      user = null;
      await api.clearTokens();
    }
    notifyListeners();
  }

  Future<void> setSession(String access, String refresh, Map<String, dynamic> nextUser) async {
    await api.saveTokens(access, refresh);
    user = nextUser;
    if (nextUser['preferredLocale'] == 'hi' || nextUser['preferredLocale'] == 'en') {
      await setLocale(nextUser['preferredLocale'] as String);
    }
    notifyListeners();
  }

  Future<void> signOut() async {
    await api.clearTokens();
    user = null;
    notifyListeners();
  }
}
