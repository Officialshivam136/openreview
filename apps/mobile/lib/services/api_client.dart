import 'dart:convert';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import '../config/app_config.dart';

class ApiException implements Exception {
  ApiException(this.statusCode, this.code, this.message);
  final int statusCode;
  final String code;
  final String message;

  @override
  String toString() => message;
}

class ApiClient {
  static const _accessKey = 'openreview.accessToken';
  static const _refreshKey = 'openreview.refreshToken';

  String? _accessToken;
  String? _refreshToken;

  String? get accessToken => _accessToken;
  bool get hasSession => _accessToken != null && _accessToken!.isNotEmpty;

  Future<void> loadTokens() async {
    final prefs = await SharedPreferences.getInstance();
    _accessToken = prefs.getString(_accessKey);
    _refreshToken = prefs.getString(_refreshKey);
  }

  Future<void> saveTokens(String access, String refresh) async {
    _accessToken = access;
    _refreshToken = refresh;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_accessKey, access);
    await prefs.setString(_refreshKey, refresh);
  }

  Future<void> clearTokens() async {
    _accessToken = null;
    _refreshToken = null;
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_accessKey);
    await prefs.remove(_refreshKey);
  }

  Future<dynamic> request(
    String method,
    String path, {
    Map<String, dynamic>? body,
    bool auth = false,
    Map<String, String>? extraHeaders,
  }) async {
    final uri = Uri.parse('${AppConfig.apiBaseUrl}$path');
    final headers = <String, String>{'Accept': 'application/json'};
    if (body != null) headers['Content-Type'] = 'application/json';
    if (auth && _accessToken != null) {
      headers['Authorization'] = 'Bearer $_accessToken';
    }
    if (extraHeaders != null) headers.addAll(extraHeaders);

    http.Response res = await _send(method, uri, headers, body);

    if (res.statusCode == 401 && auth && _refreshToken != null) {
      final ok = await _tryRefresh();
      if (ok && _accessToken != null) {
        headers['Authorization'] = 'Bearer $_accessToken';
        res = await _send(method, uri, headers, body);
      }
    }

    final decoded = res.body.isNotEmpty ? jsonDecode(res.body) : null;
    if (res.statusCode < 200 || res.statusCode >= 300) {
      final map = decoded is Map<String, dynamic> ? decoded : <String, dynamic>{};
      throw ApiException(
        res.statusCode,
        (map['code'] ?? 'HTTP_ERROR').toString(),
        (map['message'] ?? 'Request failed (${res.statusCode})').toString(),
      );
    }
    return decoded;
  }

  Future<http.Response> _send(
    String method,
    Uri uri,
    Map<String, String> headers,
    Map<String, dynamic>? body,
  ) {
    final payload = body != null ? jsonEncode(body) : null;
    switch (method) {
      case 'POST':
        return http.post(uri, headers: headers, body: payload);
      case 'PATCH':
        return http.patch(uri, headers: headers, body: payload);
      case 'PUT':
        return http.put(uri, headers: headers, body: payload);
      case 'DELETE':
        return http.delete(uri, headers: headers, body: payload);
      default:
        return http.get(uri, headers: headers);
    }
  }

  Future<bool> _tryRefresh() async {
    try {
      final res = await http.post(
        Uri.parse('${AppConfig.apiBaseUrl}/auth/refresh'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({'refreshToken': _refreshToken}),
      );
      if (res.statusCode < 200 || res.statusCode >= 300) {
        await clearTokens();
        return false;
      }
      final data = jsonDecode(res.body) as Map<String, dynamic>;
      await saveTokens(data['accessToken'] as String, data['refreshToken'] as String);
      return true;
    } catch (_) {
      return false;
    }
  }
}
