import 'dart:convert';

import 'package:firebase_auth/firebase_auth.dart';
import 'package:http/http.dart' as http;

import '../config/app_config.dart';
import 'crash_reporting_service.dart';

class SupabaseSyncService {
  SupabaseSyncService._();

  static final SupabaseSyncService instance = SupabaseSyncService._();

  Future<void> syncProfile({
    required String email,
    required String displayName,
    String bio = '',
    String avatarUrl = '',
  }) async {
    await _send({
      'action': 'profile',
      'profile': {
        'email': email,
        'display_name': displayName,
        'bio': bio,
        'avatar_url': avatarUrl,
      },
    });
  }

  Future<void> syncFavorite(Map<String, dynamic> song, bool isFavorite) =>
      _syncItem('favorite', song, isFavorite ? 'upsert' : 'delete');

  Future<void> syncPlaylist(Map<String, dynamic> playlist) =>
      _syncItem('playlist', playlist, 'upsert');

  Future<void> deletePlaylist(String playlistId) => _syncItem(
    'playlist',
    {'id': playlistId},
    'delete',
  );

  Future<void> syncHistory(Map<String, dynamic> song) =>
      _syncItem('history', song, 'upsert');

  Future<void> syncSnapshot({
    required List<Map<String, dynamic>> favorites,
    required List<Map<String, dynamic>> playlists,
    required List<Map<String, dynamic>> history,
  }) async {
    final itemsByKind = <String, List<Map<String, dynamic>>>{
      'favorite': favorites,
      'playlist': playlists,
      'history': history,
    };
    for (final entry in itemsByKind.entries) {
      final kind = entry.key;
      final items = entry.value;
      for (var start = 0; start < items.length; start += 25) {
        final end = start + 25 < items.length ? start + 25 : items.length;
        await _send({
          'action': 'items',
          'kind': kind,
          'items': items.sublist(start, end),
        });
      }
    }
  }

  Future<void> deleteUserData() => _send({'action': 'delete_user_data'});

  Future<void> _syncItem(
    String kind,
    Map<String, dynamic> item,
    String operation,
  ) => _send({
    'action': 'item',
    'kind': kind,
    'operation': operation,
    'item': item,
  });

  Future<void> _send(Map<String, dynamic> body) async {
    try {
      final user = FirebaseAuth.instance.currentUser;
      if (user == null) return;

      final token = await user.getIdToken();
      if (token == null || token.isEmpty) {
        throw StateError('Firebase did not provide an ID token');
      }

      final uri = Uri.parse(AppConfig.supabaseSyncApiUrl);
      final response = await http
          .post(
            uri,
            headers: {
              'Authorization': 'Bearer $token',
              'Content-Type': 'application/json',
            },
            body: jsonEncode(body),
          )
          .timeout(const Duration(seconds: 10));

      if (response.statusCode < 200 || response.statusCode >= 300) {
        throw StateError('Supabase sync returned HTTP ${response.statusCode}');
      }
    } catch (error) {
      CrashReportingService.swallow(error, 'supabase_sync_service.dart:_send');
    }
  }
}
