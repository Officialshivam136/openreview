import 'package:material_ui/material_ui.dart';
import '../state/app_state.dart';

class AccountScreen extends StatefulWidget {
  const AccountScreen({super.key, required this.appState});
  final AppState appState;

  @override
  State<AccountScreen> createState() => _AccountScreenState();
}

class _AccountScreenState extends State<AccountScreen> {
  final _emailCtrl = TextEditingController();
  final _passCtrl = TextEditingController();
  final _nameCtrl = TextEditingController();
  bool _registerMode = false;
  bool _terms = false;
  bool _privacy = false;
  bool _age18 = false;
  String? _status;

  @override
  void dispose() {
    _emailCtrl.dispose();
    _passCtrl.dispose();
    _nameCtrl.dispose();
    super.dispose();
  }

  Future<void> _submitAuth() async {
    try {
      final path = _registerMode ? '/auth/register' : '/auth/login';
      final body = _registerMode
          ? {
              'email': _emailCtrl.text.trim(),
              'password': _passCtrl.text,
              'displayName': _nameCtrl.text.trim(),
              'preferredLocale': widget.appState.locale,
              'acceptTerms': _terms,
              'acceptPrivacy': _privacy,
              'confirmAge18Plus': _age18,
            }
          : {
              'email': _emailCtrl.text.trim(),
              'password': _passCtrl.text,
            };
      final res = await widget.appState.api.request('POST', path, body: body)
          as Map<String, dynamic>;
      await widget.appState.setSession(
        res['accessToken'] as String,
        res['refreshToken'] as String,
        res['user'] as Map<String, dynamic>,
      );
      setState(() => _status = 'Signed in successfully.');
    } catch (e) {
      setState(() => _status = e.toString());
    }
  }

  Future<void> _updateConsent(String type, bool granted) async {
    try {
      await widget.appState.api.request(
        'POST',
        '/privacy/consents',
        auth: true,
        body: {'consentType': type, 'granted': granted},
      );
      await widget.appState.refreshUser();
      setState(() => _status = 'Updated consent: $type = $granted');
    } catch (e) {
      setState(() => _status = e.toString());
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.appState.strings;
    final user = widget.appState.user;

    return Scaffold(
      appBar: AppBar(title: Text(s.navAccount)),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (_status != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: Text(_status!, style: const TextStyle(fontSize: 12)),
            ),
          Card(
            child: ListTile(
              title: const Text('Language / भाषा'),
              trailing: SegmentedButton<String>(
                segments: const [
                  ButtonSegment(value: 'en', label: Text('EN')),
                  ButtonSegment(value: 'hi', label: Text('हिन्दी')),
                ],
                selected: {widget.appState.locale},
                onSelectionChanged: (sel) => widget.appState.setLocale(sel.first),
              ),
            ),
          ),
          const SizedBox(height: 12),
          if (user != null) ...[
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text((user['displayName'] ?? '').toString(),
                        style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 18)),
                    Text('${user['email']} · ${user['role']}'),
                    const Divider(height: 24),
                    ElevatedButton(
                      onPressed: () => _updateConsent('personalization', true),
                      child: const Text('Enable opt-in recommendations'),
                    ),
                    const SizedBox(height: 8),
                    ElevatedButton(
                      onPressed: () => _updateConsent('location_verification', true),
                      child: const Text('Enable foreground location checks'),
                    ),
                    const SizedBox(height: 8),
                    ElevatedButton(
                      onPressed: () => _updateConsent('age_18_plus', true),
                      child: const Text('Confirm 18+ reward eligibility'),
                    ),
                    const SizedBox(height: 8),
                    OutlinedButton(
                      onPressed: () async {
                        try {
                          await widget.appState.api.request(
                            'POST',
                            '/privacy/deletion-requests',
                            auth: true,
                            body: {'confirmPhrase': 'DELETE MY ACCOUNT'},
                          );
                          setState(() => _status =
                              'Deletion scheduled (7-day grace window). Sessions revoked.');
                          await widget.appState.refreshUser();
                        } catch (e) {
                          setState(() => _status = e.toString());
                        }
                      },
                      child: const Text('Request account deletion'),
                    ),
                    const SizedBox(height: 12),
                    OutlinedButton(
                      onPressed: () => widget.appState.signOut(),
                      child: const Text('Sign out'),
                    ),
                  ],
                ),
              ),
            ),
          ] else ...[
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    SegmentedButton<bool>(
                      segments: const [
                        ButtonSegment(value: false, label: Text('Sign in')),
                        ButtonSegment(value: true, label: Text('Register')),
                      ],
                      selected: {_registerMode},
                      onSelectionChanged: (sel) => setState(() => _registerMode = sel.first),
                    ),
                    const SizedBox(height: 12),
                    if (_registerMode) ...[
                      TextField(
                        controller: _nameCtrl,
                        decoration: const InputDecoration(labelText: 'Display name'),
                      ),
                      const SizedBox(height: 8),
                    ],
                    TextField(
                      controller: _emailCtrl,
                      keyboardType: TextInputType.emailAddress,
                      decoration: const InputDecoration(labelText: 'Email'),
                    ),
                    const SizedBox(height: 8),
                    TextField(
                      controller: _passCtrl,
                      obscureText: true,
                      decoration: const InputDecoration(labelText: 'Password'),
                    ),
                    if (_registerMode) ...[
                      CheckboxListTile(
                        value: _terms,
                        onChanged: (v) => setState(() => _terms = v ?? false),
                        title: const Text('Accept Terms of Service (v0.1)',
                            style: TextStyle(fontSize: 12)),
                      ),
                      CheckboxListTile(
                        value: _privacy,
                        onChanged: (v) => setState(() => _privacy = v ?? false),
                        title: const Text('Accept Privacy Notice (24h raw proof retention)',
                            style: TextStyle(fontSize: 12)),
                      ),
                      CheckboxListTile(
                        value: _age18,
                        onChanged: (v) => setState(() => _age18 = v ?? false),
                        title: const Text('Confirm 18+ for reward redemption (optional)',
                            style: TextStyle(fontSize: 12)),
                      ),
                    ],
                    const SizedBox(height: 12),
                    FilledButton(
                      onPressed: _submitAuth,
                      child: Text(_registerMode ? 'Create account' : 'Sign in'),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
