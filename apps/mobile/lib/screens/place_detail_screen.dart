import 'package:material_ui/material_ui.dart';
import '../state/app_state.dart';
import '../theme/openreview_theme.dart';

class PlaceDetailScreen extends StatefulWidget {
  const PlaceDetailScreen({
    super.key,
    required this.appState,
    required this.placeIdOrSlug,
  });

  final AppState appState;
  final String placeIdOrSlug;

  @override
  State<PlaceDetailScreen> createState() => _PlaceDetailScreenState();
}

class _PlaceDetailScreenState extends State<PlaceDetailScreen> {
  Map<String, dynamic>? _place;
  List<dynamic> _reviews = [];
  bool _saved = false;
  bool _loading = true;
  String? _status;

  int _stars = 5;
  final _textCtrl = TextEditingController();
  final _qrCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _textCtrl.dispose();
    _qrCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final place = await widget.appState.api.request('GET', '/places/${widget.placeIdOrSlug}');
      final revRes = await widget.appState.api.request(
        'GET',
        '/places/${widget.placeIdOrSlug}/reviews?limit=25',
        auth: widget.appState.isSignedIn,
      );
      bool saved = false;
      if (widget.appState.isSignedIn) {
        final savedList = await widget.appState.api.request('GET', '/saved-places', auth: true);
        if (savedList is List) {
          saved = savedList.any((e) => (e as Map)['id'] == (place as Map)['id']);
        }
      }
      if (mounted) {
        setState(() {
          _place = place as Map<String, dynamic>;
          _reviews = (revRes as Map<String, dynamic>)['items'] as List<dynamic>? ?? [];
          _saved = saved;
        });
      }
    } catch (e) {
      if (mounted) setState(() => _status = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _toggleSave() async {
    if (_place == null || !widget.appState.isSignedIn) return;
    final id = _place!['id'];
    await widget.appState.api.request(
      _saved ? 'DELETE' : 'POST',
      '/saved-places/$id',
      auth: true,
    );
    setState(() => _saved = !_saved);
  }

  Future<void> _verifyQr() async {
    if (_place == null || _qrCtrl.text.trim().isEmpty) return;
    try {
      await widget.appState.api.request(
        'POST',
        '/visits/qr-verify',
        auth: true,
        body: {'placeId': _place!['id'], 'qrToken': _qrCtrl.text.trim()},
      );
      _qrCtrl.clear();
      setState(() => _status = 'Visit verified via Partner QR token.');
    } catch (e) {
      setState(() => _status = e.toString());
    }
  }

  Future<void> _submitReview() async {
    if (_place == null || _textCtrl.text.trim().length < 15) {
      setState(() => _status = 'Write at least 15 characters.');
      return;
    }
    try {
      await widget.appState.api.request(
        'POST',
        '/reviews',
        auth: true,
        body: {
          'placeId': _place!['id'],
          'stars': _stars,
          'text': _textCtrl.text.trim(),
          'disclosureType': 'none',
        },
      );
      _textCtrl.clear();
      setState(() => _status = 'Review submitted.');
      await _load();
    } catch (e) {
      setState(() => _status = e.toString());
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.appState.strings;
    return Scaffold(
      appBar: AppBar(
        title: Text((_place?['name'] ?? 'Place').toString()),
        actions: [
          if (widget.appState.isSignedIn && _place != null)
            IconButton(
              icon: Icon(_saved ? Icons.bookmark : Icons.bookmark_border),
              onPressed: _toggleSave,
            ),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : ListView(
              padding: const EdgeInsets.all(16),
              children: [
                if (_status != null)
                  Container(
                    margin: const EdgeInsets.only(bottom: 12),
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: OpenReviewTheme.ochreSoft,
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Text(_status!, style: const TextStyle(fontSize: 12)),
                  ),
                if (_place != null) ...[
                  Text((_place!['address'] ?? '').toString(),
                      style: const TextStyle(color: OpenReviewTheme.inkMuted)),
                  if (_place!['description'] != null) ...[
                    const SizedBox(height: 8),
                    Text(_place!['description'].toString()),
                  ],
                  const SizedBox(height: 12),
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: OpenReviewTheme.sageSoft,
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Text(s.rewardParity,
                        style: const TextStyle(fontSize: 12, color: OpenReviewTheme.sage)),
                  ),
                ],
                if (widget.appState.isSignedIn && _place != null) ...[
                  const SizedBox(height: 16),
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(14),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          const Text('Partner QR verification (optional)',
                              style: TextStyle(fontWeight: FontWeight.w600)),
                          const SizedBox(height: 8),
                          Row(
                            children: [
                              Expanded(
                                child: TextField(
                                  controller: _qrCtrl,
                                  decoration: const InputDecoration(hintText: 'ORQR-XXXX'),
                                ),
                              ),
                              const SizedBox(width: 8),
                              FilledButton(onPressed: _verifyQr, child: const Text('Verify')),
                            ],
                          ),
                          const Divider(height: 24),
                          const Text('Write an honest review',
                              style: TextStyle(fontWeight: FontWeight.w600)),
                          const SizedBox(height: 8),
                          Row(
                            children: [
                              for (var i = 1; i <= 5; i++)
                                IconButton(
                                  onPressed: () => setState(() => _stars = i),
                                  icon: Icon(
                                    i <= _stars ? Icons.star : Icons.star_border,
                                    color: OpenReviewTheme.ochre,
                                  ),
                                ),
                            ],
                          ),
                          TextField(
                            controller: _textCtrl,
                            maxLines: 3,
                            decoration: const InputDecoration(
                                hintText: 'Share your experience (min 15 chars)...'),
                          ),
                          const SizedBox(height: 10),
                          FilledButton(onPressed: _submitReview, child: const Text('Publish review')),
                        ],
                      ),
                    ),
                  ),
                ],
                const SizedBox(height: 16),
                Text('Recent reviews (${_reviews.length})',
                    style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
                const SizedBox(height: 8),
                for (final raw in _reviews)
                  _ReviewCard(
                    review: raw as Map<String, dynamic>,
                    canVote: widget.appState.isSignedIn && raw['isOwnReview'] != true,
                    onVote: () async {
                      final voted = raw['viewerVotedHelpful'] == true;
                      await widget.appState.api.request(
                        voted ? 'DELETE' : 'POST',
                        '/reviews/${raw['id']}/helpful',
                        auth: true,
                      );
                      await _load();
                    },
                  ),
              ],
            ),
    );
  }
}

class _ReviewCard extends StatelessWidget {
  const _ReviewCard({required this.review, required this.canVote, required this.onVote});
  final Map<String, dynamic> review;
  final bool canVote;
  final VoidCallback onVote;

  @override
  Widget build(BuildContext context) {
    final reply = review['merchantReply'] as Map<String, dynamic>?;
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text('${review['authorDisplayName']} · ${review['verificationLabel']}',
                      style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 12)),
                  Text('${review['stars']}★',
                      style: const TextStyle(fontWeight: FontWeight.w700, color: OpenReviewTheme.ochre)),
                ],
              ),
              const SizedBox(height: 6),
              Text((review['text'] ?? '').toString()),
              if (reply != null) ...[
                const SizedBox(height: 8),
                Container(
                  padding: const EdgeInsets.all(8),
                  decoration: BoxDecoration(
                    color: OpenReviewTheme.sageSoft,
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text('Owner reply: ${reply['body']}',
                      style: const TextStyle(fontSize: 12, color: OpenReviewTheme.sage)),
                ),
              ],
              const SizedBox(height: 6),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text('Posted ${review['publishedDate']}',
                      style: const TextStyle(fontSize: 11, color: OpenReviewTheme.inkMuted)),
                  if (canVote)
                    TextButton.icon(
                      onPressed: onVote,
                      icon: const Icon(Icons.thumb_up_outlined, size: 14),
                      label: Text('Helpful (${review['helpfulCount'] ?? 0})',
                          style: const TextStyle(fontSize: 12)),
                    ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}
