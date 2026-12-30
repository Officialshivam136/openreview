import 'package:material_ui/material_ui.dart';
import 'screens/home_shell.dart';
import 'state/app_state.dart';
import 'theme/openreview_theme.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  final appState = AppState();
  appState.init();
  runApp(OpenReviewApp(appState: appState));
}

class OpenReviewApp extends StatelessWidget {
  const OpenReviewApp({super.key, required this.appState});
  final AppState appState;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: appState,
      builder: (context, _) => MaterialApp(
        title: 'OpenReview',
        theme: OpenReviewTheme.light(),
        home: HomeShell(appState: appState),
      ),
    );
  }
}
