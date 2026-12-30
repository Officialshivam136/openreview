import 'package:material_ui/material_ui.dart';
import '../state/app_state.dart';
import 'discover_screen.dart';
import 'rewards_screen.dart';
import 'saved_screen.dart';
import 'activity_screen.dart';
import 'account_screen.dart';

class HomeShell extends StatefulWidget {
  const HomeShell({super.key, required this.appState});
  final AppState appState;

  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  int _index = 0;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: widget.appState,
      builder: (context, _) {
        final s = widget.appState.strings;
        final pages = [
          DiscoverScreen(appState: widget.appState),
          RewardsScreen(appState: widget.appState),
          SavedScreen(appState: widget.appState),
          ActivityScreen(appState: widget.appState),
          AccountScreen(appState: widget.appState),
        ];

        return Scaffold(
          body: IndexedStack(index: _index, children: pages),
          bottomNavigationBar: NavigationBar(
            selectedIndex: _index,
            onDestinationSelected: (i) => setState(() => _index = i),
            destinations: [
              NavigationDestination(icon: const Icon(Icons.explore_outlined), label: s.navDiscover),
              NavigationDestination(icon: const Icon(Icons.card_giftcard_outlined), label: s.navRewards),
              NavigationDestination(icon: const Icon(Icons.bookmark_border), label: s.navSaved),
              NavigationDestination(icon: const Icon(Icons.history_outlined), label: s.navActivity),
              NavigationDestination(icon: const Icon(Icons.person_outline), label: s.navAccount),
            ],
          ),
        );
      },
    );
  }
}
