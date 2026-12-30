import 'package:flutter_test/flutter_test.dart';
import 'package:openreview_mobile/l10n/strings.dart';
import 'package:openreview_mobile/main.dart';
import 'package:openreview_mobile/state/app_state.dart';

void main() {
  test('AppStrings toggles between English and Hindi', () {
    expect(AppStrings('en').navDiscover, 'Discover');
    expect(AppStrings('hi').navDiscover, 'खोजें');
    expect(AppStrings('en').rewardParity, contains('1★–5★'));
  });

  testWidgets('OpenReviewApp renders 5-tab navigation shell', (tester) async {
    final state = AppState();
    await tester.pumpWidget(OpenReviewApp(appState: state));
    expect(find.text('Discover'), findsWidgets);
    expect(find.text('Rewards'), findsOneWidget);
    expect(find.text('Saved'), findsOneWidget);
    expect(find.text('Activity'), findsOneWidget);
    expect(find.text('Account'), findsOneWidget);
  });
}
