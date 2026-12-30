import 'package:material_ui/material_ui.dart';
import '../state/app_state.dart';
import '../theme/openreview_theme.dart';
import 'place_detail_screen.dart';

class DiscoverScreen extends StatefulWidget {
  const DiscoverScreen({super.key, required this.appState});
  final AppState appState;

  @override
  State<DiscoverScreen> createState() => _DiscoverScreenState();
}

class _DiscoverScreenState extends State<DiscoverScreen> {
  final _searchCtrl = TextEditingController();
  String _category = '';
  bool _verifiedOnly = false;
  bool _loading = false;
  String? _error;
  List<dynamic> _places = [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final params = <String, String>{'limit': '30'};
      if (_searchCtrl.text.trim().isNotEmpty) params['q'] = _searchCtrl.text.trim();
      if (_category.isNotEmpty) params['category'] = _category;
      if (_verifiedOnly) params['verifiedOnly'] = 'true';
      final qs = Uri(queryParameters: params).query;
      final res = await widget.appState.api.request('GET', '/places?$qs');
      final items = (res as Map<String, dynamic>)['items'] as List<dynamic>? ?? [];
      if (mounted) setState(() => _places = items);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.appState.strings;
    return Scaffold(
      appBar: AppBar(
        title: Text(s.appTitle, style: const TextStyle(fontWeight: FontWeight.w700)),
        actions: [
          TextButton(
            onPressed: () =>
                widget.appState.setLocale(widget.appState.locale == 'en' ? 'hi' : 'en'),
            child: Text(widget.appState.locale == 'en' ? 'हिन्दी' : 'EN'),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Text(s.tagline, style: const TextStyle(color: OpenReviewTheme.inkMuted, fontSize: 13)),
            const SizedBox(height: 12),
            TextField(
              controller: _searchCtrl,
              textInputAction: TextInputAction.search,
              onSubmitted: (_) => _load(),
              decoration: InputDecoration(
                hintText: s.searchHint,
                prefixIcon: const Icon(Icons.search),
                suffixIcon: IconButton(
                  icon: const Icon(Icons.arrow_forward),
                  onPressed: _load,
                ),
              ),
            ),
            const SizedBox(height: 10),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  for (final entry in const [
                    ('', 'All'),
                    ('cafe', 'Cafés'),
                    ('restaurant', 'Restaurants'),
                    ('street_food', 'Street food'),
                    ('attraction', 'Attractions'),
                  ])
                    Padding(
                      padding: const EdgeInsets.only(right: 8),
                      child: ChoiceChip(
                        label: Text(entry.$2),
                        selected: _category == entry.$1,
                        onSelected: (_) {
                          setState(() => _category = entry.$1);
                          _load();
                        },
                      ),
                    ),
                  FilterChip(
                    label: const Text('Verified'),
                    selected: _verifiedOnly,
                    onSelected: (v) {
                      setState(() => _verifiedOnly = v);
                      _load();
                    },
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: OpenReviewTheme.sageSoft,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Text(
                s.privacyHint,
                style: const TextStyle(fontSize: 12, color: OpenReviewTheme.sage),
              ),
            ),
            const SizedBox(height: 12),
            if (_loading)
              const Padding(
                padding: EdgeInsets.all(32),
                child: Center(child: CircularProgressIndicator()),
              )
            else if (_error != null)
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Text('Could not reach API: $_error'),
                ),
              )
            else if (_places.isEmpty)
              const Card(
                child: Padding(
                  padding: EdgeInsets.all(24),
                  child: Center(child: Text('No matching places found.')),
                ),
              )
            else
              for (final raw in _places)
                _PlaceTile(
                  place: raw as Map<String, dynamic>,
                  onTap: () => Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => PlaceDetailScreen(
                        appState: widget.appState,
                        placeIdOrSlug: (raw['slug'] ?? raw['id']).toString(),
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

class _PlaceTile extends StatelessWidget {
  const _PlaceTile({required this.place, required this.onTap});
  final Map<String, dynamic> place;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final avg = place['avgRating'];
    final verified = place['verifiedReviewCount'] ?? 0;
    final price = '₹' * ((place['priceBand'] as int?) ?? 1);
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Card(
        child: ListTile(
          onTap: onTap,
          title: Text(
            (place['name'] ?? '').toString(),
            style: const TextStyle(fontWeight: FontWeight.w600),
          ),
          subtitle: Text('${place['locality']} · ${place['category']} · $price'),
          trailing: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Text(
                avg != null ? '★ ${double.parse(avg.toString()).toStringAsFixed(1)}' : 'New',
                style: const TextStyle(fontWeight: FontWeight.w600, color: OpenReviewTheme.ochre),
              ),
              if (verified is int && verified > 0)
                Text('$verified verified',
                    style: const TextStyle(fontSize: 11, color: OpenReviewTheme.sage)),
            ],
          ),
        ),
      ),
    );
  }
}
