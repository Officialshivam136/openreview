import {
  analyticsEventSchema,
  mergePlacesSchema,
  registerSchema,
} from '@openreview/shared';

describe('shared validation schemas', () => {
  it('blocks coordinate keys in analytics metadata', () => {
    const bad = analyticsEventSchema.safeParse({
      eventName: 'discovery_view',
      locality: 'Indiranagar',
      metadata: { lat: 12.97, lng: 77.64 },
    });
    expect(bad.success).toBe(false);

    const ok = analyticsEventSchema.safeParse({
      eventName: 'discovery_view',
      locality: 'Indiranagar',
      metadata: { viewMode: 'list', filtersActive: 2 },
    });
    expect(ok.success).toBe(true);
  });

  it('requires terms and privacy consent on registration', () => {
    const bad = registerSchema.safeParse({
      email: 'user@example.com',
      password: 'Password123',
      displayName: 'Test User',
      acceptTerms: false,
      acceptPrivacy: true,
    });
    expect(bad.success).toBe(false);
  });

  it('prevents merging a place into itself', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const bad = mergePlacesSchema.safeParse({
      primaryPlaceId: id,
      duplicatePlaceId: id,
      reason: 'Testing self merge guard',
    });
    expect(bad.success).toBe(false);
  });
});
