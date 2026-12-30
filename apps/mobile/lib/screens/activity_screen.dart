import 'package:material_ui/material_ui.dart';
import '../state/app_state.dart';

class ActivityScreen extends StatefulWidget {
  const ActivityScreen({super.key, required this.appState});
  final AppState appState;

  @override
  State<ActivityScreen> createState() => _ActivityScreenState();
}

class _ActivityScreenState extends State<ActivityScreen> {
  List<dynamic> _reviews = [];
  List<dynamic> _visits = [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (!widget.appState.isSignedIn) return;
    try {
      final rev = await widget.appState.api.request('GET', '/reviews/mine', auth: true);
      final vis = await widget.appState.api.request('GET', '/visits/mine', auth: true);
      if (mounted) {
        setState(() {
          _reviews = rev as List<dynamic>;
          _visits = vis as List<dynamic>;
        });
      }
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(widget.appState.strings.navActivity)),
      body: !widget.appState.isSignedIn
          ? const Center(child: Text('Sign in under Account to view your activity.'))
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(
                padding: const EdgeInsets.all(16),
                children: [
                  Text('My reviews (${_reviews.length})',
                      style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
                  const SizedBox(height: 8),
                  for (final r in _reviews)
                    Card(
                      margin: const EdgeInsets.only(bottom: 8),
                      child: ListTile(
                        title: Text('${r['placeName']} · ${r['stars']}★'),
                        subtitle: Text('${r['status']} · ${r['verificationLabel']} · ${r['incentiveStatus']}'),
                      ),
                    ),
                  const SizedBox(height: 16),
                  Text('Visit checks (${_visits.length})',
                      style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
                  const SizedBox(height: 8),
                  for (final v in _visits)
                    Card(
                      margin: const EdgeInsets.only(bottom: 8),
                      child: ListTile(
                        title: Text((v['placeName'] ?? v['placeId']).toString()),
                        subtitle: Text('${v['evidenceType']} · ${v['status']}'),
                      ),
                    ),
                ],
              ),
            ),
    );
  }
}
