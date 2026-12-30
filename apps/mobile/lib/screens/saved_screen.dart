import 'package:material_ui/material_ui.dart';
import '../state/app_state.dart';
import 'place_detail_screen.dart';

class SavedScreen extends StatefulWidget {
  const SavedScreen({super.key, required this.appState});
  final AppState appState;

  @override
  State<SavedScreen> createState() => _SavedScreenState();
}

class _SavedScreenState extends State<SavedScreen> {
  List<dynamic> _saved = [];
  List<dynamic> _recs = [];
  String _basis = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final recs = await widget.appState.api.request(
        'GET',
        '/recommendations',
        auth: widget.appState.isSignedIn,
      ) as Map<String, dynamic>;
      List<dynamic> saved = [];
      if (widget.appState.isSignedIn) {
        saved = await widget.appState.api.request('GET', '/saved-places', auth: true) as List<dynamic>;
      }
      if (mounted) {
        setState(() {
          _saved = saved;
          _recs = recs['items'] as List<dynamic>? ?? [];
          _basis = (recs['basis'] ?? '').toString();
        });
      }
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(widget.appState.strings.navSaved)),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            const Text('Saved places', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
            const SizedBox(height: 8),
            if (_saved.isEmpty)
              const Card(
                child: Padding(
                  padding: EdgeInsets.all(16),
                  child: Text('Bookmark places from Discover to revisit them here.'),
                ),
              )
            else
              for (final p in _saved)
                Card(
                  margin: const EdgeInsets.only(bottom: 8),
                  child: ListTile(
                    title: Text((p['name'] ?? '').toString()),
                    subtitle: Text((p['locality'] ?? '').toString()),
                    onTap: () => Navigator.of(context).push(
                      MaterialPageRoute(
                        builder: (_) => PlaceDetailScreen(
                          appState: widget.appState,
                          placeIdOrSlug: (p['slug'] ?? p['id']).toString(),
                        ),
                      ),
                    ),
                  ),
                ),
            const SizedBox(height: 16),
            const Text('Recommended', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
            if (_basis.isNotEmpty)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 4),
                child: Text(_basis, style: const TextStyle(fontSize: 12)),
              ),
            for (final p in _recs)
              Card(
                margin: const EdgeInsets.only(bottom: 8),
                child: ListTile(
                  title: Text((p['name'] ?? '').toString()),
                  subtitle: Text('${p['locality']} · ${p['category']}'),
                  onTap: () => Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => PlaceDetailScreen(
                        appState: widget.appState,
                        placeIdOrSlug: (p['slug'] ?? p['id']).toString(),
                      ),
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
