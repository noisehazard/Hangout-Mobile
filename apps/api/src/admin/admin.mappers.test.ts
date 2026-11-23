import { describe, expect, it } from 'vitest';
import { httpsUrl, toMetrics, toPendingImport } from './admin.mappers';

describe('admin mappers', () => {
  it('metrics: numeric strings become numbers, null stays null', () => {
    expect(
      toMetrics({
        live_per_day: '1.50',
        opens_with_event_pct: null,
        other_hosts_14d: '2',
        repeat_attendance_pct: null,
        joins_per_hangout: '3.2',
        events_14d: '7',
        opens_14d: null,
      }),
    ).toEqual({
      livePerDay: 1.5,
      opensWithEventPct: null,
      otherHosts14d: 2,
      repeatAttendancePct: null,
      joinsPerHangout: 3.2,
      events14d: 7,
      opens14d: 0,
    });
  });

  it('import links: https without credentials only', () => {
    expect(httpsUrl('https://afisha.md/ro/event/1')).toBe('https://afisha.md/ro/event/1');
    expect(httpsUrl('http://afisha.md/ro/event/1')).toBeNull();
    expect(httpsUrl('javascript:alert(1)')).toBeNull();
    expect(httpsUrl('https://user:pw@afisha.md/')).toBeNull();
    expect(httpsUrl('not a url')).toBeNull();
    expect(httpsUrl(null)).toBeNull();
  });

  it('a pending import row becomes the API shape', () => {
    expect(
      toPendingImport({
        source_id: 'afisha',
        source_label: 'afisha.md',
        external_id: '100673',
        title: null,
        description: null,
        theme: 'Chill',
        location_name: 'Satiricus',
        lat: 47.02,
        lng: 28.83,
        starts_at: new Date('2026-11-26T16:30:00Z'),
        ends_at: '2026-11-26T18:30:00+00:00',
        url: 'https://afisha.md/x',
      }),
    ).toEqual({
      sourceId: 'afisha',
      externalId: '100673',
      source: 'afisha.md',
      title: '(untitled)',
      description: null,
      vibe: 'Chill',
      locationName: 'Satiricus',
      lat: 47.02,
      lng: 28.83,
      startsAt: '2026-11-26T16:30:00.000Z',
      endsAt: '2026-11-26T18:30:00.000Z',
      url: 'https://afisha.md/x',
    });
  });
});
