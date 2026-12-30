class AppStrings {
  AppStrings(this.locale);

  final String locale;
  bool get isHi => locale == 'hi';

  String get appTitle => 'OpenReview';
  String get tagline => isHi
      ? 'असली विज़िट। ईमानदार राय। सार्थक रिवॉर्ड।'
      : 'Real visits. Honest opinions. Meaningful rewards.';
  String get navDiscover => isHi ? 'खोजें' : 'Discover';
  String get navRewards => isHi ? 'रिवॉर्ड्स' : 'Rewards';
  String get navSaved => isHi ? 'सेव किए' : 'Saved';
  String get navActivity => isHi ? 'गतिविधि' : 'Activity';
  String get navAccount => isHi ? 'खाता' : 'Account';
  String get searchHint => isHi
      ? 'कैफे, डोसा या स्ट्रीट फूड खोजें...'
      : 'Search cafés, dosas, bakeries...';
  String get rewardParity => isHi
      ? 'हर रेटिंग (1★–5★) पर समान पॉइंट्स। कोई कैश-आउट नहीं।'
      : 'Equal points for every star rating (1★–5★). No cash-out.';
  String get privacyHint => isHi
      ? 'लोकेशन अनुमति न देने पर भी आप ब्राउज़ और रिव्यू कर सकते हैं।'
      : 'Declining location permission never blocks browsing or unverified reviews.';
}
