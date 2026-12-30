import 'package:material_ui/material_ui.dart';
import '../state/app_state.dart';
import '../theme/openreview_theme.dart';

class RewardsScreen extends StatefulWidget {
  const RewardsScreen({super.key, required this.appState});
  final AppState appState;

  @override
  State<RewardsScreen> createState() => _RewardsScreenState();
}

class _RewardsScreenState extends State<RewardsScreen> {
  List<dynamic> _offers = [];
  Map<String, dynamic>? _wallet;
  String? _status;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final offers = await widget.appState.api.request('GET', '/offers');
      Map<String, dynamic>? wallet;
      if (widget.appState.isSignedIn) {
        wallet = await widget.appState.api.request('GET', '/wallet', auth: true)
            as Map<String, dynamic>;
      }
      if (mounted) {
        setState(() {
          _offers = offers as List<dynamic>;
          _wallet = wallet;
        });
      }
    } catch (e) {
      if (mounted) setState(() => _status = e.toString());
    }
  }

  Future<void> _redeem(Map<String, dynamic> offer) async {
    try {
      final key = 'mob-${offer['id']}-${DateTime.now().millisecondsSinceEpoch}';
      final res = await widget.appState.api.request(
        'POST',
        '/redemptions',
        auth: true,
        extraHeaders: {'Idempotency-Key': key},
        body: {'offerId': offer['id'], 'idempotencyKey': key},
      ) as Map<String, dynamic>;
      setState(() => _status = res['voucherCode'] != null
          ? 'Voucher code: ${res['voucherCode']}'
          : 'Redemption ${res['status']} (${res['failureReason'] ?? 'refunded'})');
      await _load();
    } catch (e) {
      setState(() => _status = e.toString());
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.appState.strings;
    return Scaffold(
      appBar: AppBar(title: Text(s.navRewards)),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            if (_status != null)
              Container(
                margin: const EdgeInsets.only(bottom: 12),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: OpenReviewTheme.sageSoft,
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Text(_status!),
              ),
            if (_wallet != null) ...[
              Row(
                children: [
                  Expanded(
                    child: Card(
                      child: Padding(
                        padding: const EdgeInsets.all(14),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text('Available', style: TextStyle(fontSize: 12)),
                            Text('${_wallet!['availableBalance']} pts',
                                style: const TextStyle(
                                    fontSize: 22,
                                    fontWeight: FontWeight.w700,
                                    color: OpenReviewTheme.sage)),
                          ],
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Card(
                      child: Padding(
                        padding: const EdgeInsets.all(14),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text('Pending', style: TextStyle(fontSize: 12)),
                            Text('${_wallet!['pendingBalance']} pts',
                                style: const TextStyle(
                                    fontSize: 22,
                                    fontWeight: FontWeight.w700,
                                    color: OpenReviewTheme.ochre)),
                          ],
                        ),
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),
            ],
            for (final raw in _offers)
              Card(
                margin: const EdgeInsets.only(bottom: 10),
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text((raw['title'] ?? '').toString(),
                          style: const TextStyle(fontWeight: FontWeight.w700)),
                      const SizedBox(height: 4),
                      Text((raw['description'] ?? '').toString(),
                          style: const TextStyle(color: OpenReviewTheme.inkMuted, fontSize: 12)),
                      const SizedBox(height: 8),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text('${raw['costPoints']} pts · ${raw['inventoryRemaining']} left',
                              style: const TextStyle(fontWeight: FontWeight.w600)),
                          FilledButton(
                            onPressed: widget.appState.isSignedIn
                                ? () => _redeem(raw as Map<String, dynamic>)
                                : null,
                            child: const Text('Redeem'),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
