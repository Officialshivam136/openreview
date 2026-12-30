/// Foreground-only location verification contract.
///
/// Swap [PlatformLocationService] for a `geolocator`-backed implementation
/// when packaging Android/iOS builds with native GPS permissions:
///   - Android: ACCESS_FINE_LOCATION / ACCESS_COARSE_LOCATION (foreground only)
///   - iOS: NSLocationWhenInUseUsageDescription (never NSLocationAlwaysUsageDescription)
class ForegroundLocationResult {
  const ForegroundLocationResult({
    required this.permissionGranted,
    this.lat,
    this.lng,
    this.accuracyMeters,
    this.capturedAt,
  });

  final bool permissionGranted;
  final double? lat;
  final double? lng;
  final double? accuracyMeters;
  final DateTime? capturedAt;
}

abstract class LocationService {
  Future<ForegroundLocationResult> requestSingleForegroundFix();
}

/// Safe fallback implementation when native GPS plugin is not attached.
/// Never blocks browsing, partner QR verification, or unverified reviews.
class UnattachedLocationService implements LocationService {
  @override
  Future<ForegroundLocationResult> requestSingleForegroundFix() async {
    return const ForegroundLocationResult(permissionGranted: false);
  }
}
