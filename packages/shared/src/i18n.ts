import type { PlaceCategory, SupportedLocale } from './constants';

export interface UiDictionary {
  brandName: string;
  tagline: string;
  pilotBanner: string;
  navDiscover: string;
  navPrivacy: string;
  navAdmin: string;
  navSignIn: string;
  navSignOut: string;
  discoverTitle: string;
  discoverSubtitle: string;
  searchPlaceholder: string;
  allCategories: string;
  allPrices: string;
  verifiedOnly: string;
  sortLabel: string;
  sortRelevance: string;
  sortDistance: string;
  sortRating: string;
  sortRecent: string;
  viewList: string;
  viewMap: string;
  noResultsTitle: string;
  noResultsBody: string;
  resetFilters: string;
  categories: Record<PlaceCategory, string>;
  reviewsLabel: string;
  verifiedLabel: string;
  openDetails: string;
  checkVisitSoon: string;
  privacyNote: string;
  rewardDisclosure: string;
  guestBrowseHint: string;
  locationConsentTitle: string;
  locationConsentBody: string;
  ageNotice: string;
  footerNote: string;
  navActivity: string;
  writeReview: string;
  verifyVisit: string;
  verifiedRecentBadge: string;
  verifiedBadge: string;
  pendingVerificationBadge: string;
  unverifiedBadge: string;
  reportLabel: string;
  appealLabel: string;
  navRewards: string;
  navMerchant: string;
}

export const UI_DICTIONARY: Record<SupportedLocale, UiDictionary> = {
  en: {
    brandName: 'OpenReview',
    tagline: 'Real visits. Honest opinions. Meaningful rewards.',
    pilotBanner: 'Pilot preview · Indiranagar, Bengaluru · Sample venue data for validation',
    navDiscover: 'Discover',
    navPrivacy: 'Privacy & Account',
    navAdmin: 'Admin',
    navSignIn: 'Sign in',
    navSignOut: 'Sign out',
    discoverTitle: 'Find places reviewed by people who actually went',
    discoverSubtitle:
      'Browse as a guest without sharing your location. Verification and rewards apply only when you choose to participate.',
    searchPlaceholder: 'Search cafés, dosas, bakeries, or streets...',
    allCategories: 'All categories',
    allPrices: 'Any budget',
    verifiedOnly: 'Has verified reviews',
    sortLabel: 'Sort',
    sortRelevance: 'Best match',
    sortDistance: 'Nearest',
    sortRating: 'Highest rated',
    sortRecent: 'Most recent',
    viewList: 'List',
    viewMap: 'Map',
    noResultsTitle: 'No matching places yet',
    noResultsBody: 'Try broadening your search, removing a filter, or switching to another category.',
    resetFilters: 'Reset filters',
    categories: {
      restaurant: 'Restaurants',
      cafe: 'Cafés',
      street_food: 'Street food',
      attraction: 'Attractions',
    },
    reviewsLabel: 'reviews',
    verifiedLabel: 'verified visits',
    openDetails: 'View place',
    checkVisitSoon: 'Visit verification & reviews arrive in Phase 2',
    privacyNote: 'Your exact coordinates and check-in timestamps are never shown publicly.',
    rewardDisclosure: 'Equal points for every rating — 1★ to 5★. No cash-out, no pay-for-stars.',
    guestBrowseHint: 'Browsing as guest — sign in only when you want to post reviews or manage rewards.',
    locationConsentTitle: 'Foreground-only location',
    locationConsentBody:
      'Declining location permission never blocks browsing or writing an unverified review.',
    ageNotice: 'Proposed 18+ eligibility applies to reward redemption pending policy review.',
    footerNote: 'OpenReview v0.1 pilot build · Equal reward for honest opinions',
    navActivity: 'Activity',
    writeReview: 'Write a review',
    verifyVisit: 'Verify visit (optional)',
    verifiedRecentBadge: 'Verified visit · Recent',
    verifiedBadge: 'Verified visit',
    pendingVerificationBadge: 'Verification pending review',
    unverifiedBadge: 'Visit not verified',
    reportLabel: 'Report',
    appealLabel: 'Appeal decision',
    navRewards: 'Rewards',
    navMerchant: 'Merchant',
  },
  hi: {
    brandName: 'OpenReview',
    tagline: 'असली विज़िट। ईमानदार राय। सार्थक रिवॉर्ड।',
    pilotBanner: 'पायलट प्रीव्यू · इंदिरानगर, बेंगलुरु · सत्यापन हेतु सैंपल स्थान डेटा',
    navDiscover: 'खोजें',
    navPrivacy: 'गोपनीयता और खाता',
    navAdmin: 'एडमिन',
    navSignIn: 'साइन इन',
    navSignOut: 'साइन आउट',
    discoverTitle: 'वे जगहें खोजें जिनकी समीक्षा वहाँ सच में गए लोगों ने की है',
    discoverSubtitle:
      'लोकेशन साझा किए बिना गेस्ट के रूप में ब्राउज़ करें। वेरिफिकेशन और रिवॉर्ड केवल आपकी सहमति से लागू होते हैं।',
    searchPlaceholder: 'कैफे, डोसा, बेकरी या सड़क का नाम खोजें...',
    allCategories: 'सभी श्रेणियाँ',
    allPrices: 'कोई भी बजट',
    verifiedOnly: 'वेरिफाइड रिव्यू वाले',
    sortLabel: 'क्रम',
    sortRelevance: 'सबसे उपयुक्त',
    sortDistance: 'सबसे नज़दीक',
    sortRating: 'उच्चतम रेटिंग',
    sortRecent: 'सबसे ताज़ा',
    viewList: 'सूची',
    viewMap: 'मैप',
    noResultsTitle: 'कोई मिलान स्थान नहीं मिला',
    noResultsBody: 'अपनी खोज को थोड़ा व्यापक करें, फ़िल्टर हटाएँ, या दूसरी श्रेणी चुनें।',
    resetFilters: 'फ़िल्टर रीसेट करें',
    categories: {
      restaurant: 'रेस्तरां',
      cafe: 'कैफे',
      street_food: 'स्ट्रीट फूड',
      attraction: 'आकर्षण',
    },
    reviewsLabel: 'समीक्षाएँ',
    verifiedLabel: 'वेरिफाइड विज़िट',
    openDetails: 'जगह देखें',
    checkVisitSoon: 'विज़िट वेरिफिकेशन और रिव्यू फ़ेज़ 2 में जुड़ेंगे',
    privacyNote: 'आपके सटीक कोऑर्डिनेट्स और चेक-इन समय कभी सार्वजनिक रूप से नहीं दिखते।',
    rewardDisclosure: 'हर रेटिंग (1★ से 5★) पर समान पॉइंट्स। कोई कैश-आउट नहीं।',
    guestBrowseHint: 'गेस्ट के रूप में ब्राउज़ कर रहे हैं — रिव्यू पोस्ट करने के लिए ही साइन इन करें।',
    locationConsentTitle: 'केवल उपयोग के समय लोकेशन',
    locationConsentBody: 'लोकेशन अनुमति न देने पर भी आप ब्राउज़ और अनवेरिफाइड रिव्यू लिख सकते हैं।',
    ageNotice: 'रिवॉर्ड रिडेम्पशन हेतु प्रस्तावित 18+ पात्रता नीति समीक्षा के अधीन है।',
    footerNote: 'OpenReview v0.1 पायलट बिल्ड · ईमानदार राय के लिए समान रिवॉर्ड',
    navActivity: 'गतिविधि',
    writeReview: 'समीक्षा लिखें',
    verifyVisit: 'विज़िट वेरिफाई करें (वैकल्पिक)',
    verifiedRecentBadge: 'वेरिफाइड विज़िट · हाल ही में',
    verifiedBadge: 'वेरिफाइड विज़िट',
    pendingVerificationBadge: 'वेरिफिकेशन समीक्षा में',
    unverifiedBadge: 'विज़िट वेरिफाइड नहीं',
    reportLabel: 'रिपोर्ट करें',
    appealLabel: 'अपील करें',
    navRewards: 'रिवॉर्ड्स',
    navMerchant: 'मर्चेंट',
  },
};
