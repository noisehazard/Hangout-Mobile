import { buildHtml } from './LeafletMap';

// jest hoists this above the import.
jest.mock('react-native-webview', () => ({ WebView: () => null }));

// Runs the WebView page's own script against a stand-in for Leaflet, so the
// marker labels can be checked as the clock moves.
function loadMap() {
  const html = buildHtml({ latitude: 47.02, longitude: 28.83, latitudeDelta: 0.05 });
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  const script = scripts[scripts.length - 1]![1]!;

  let markers: string[] = [];
  const cluster = {
    clearLayers: () => {
      markers = [];
    },
    addLayer: (m: { html?: string }) => {
      if (m.html !== undefined) markers.push(m.html);
    },
  };
  const map = { setView: () => map, addLayer: () => map, latLngToContainerPoint: () => ({ x: 0, y: 0 }) };
  const L = {
    map: () => map,
    tileLayer: () => ({ addTo: () => undefined }),
    markerClusterGroup: () => cluster,
    divIcon: (o: { html: string }) => o,
    marker: (_: unknown, o: { icon: { html: string } }) => ({ html: o.icon.html, on: () => undefined }),
    circle: () => ({ addTo: () => undefined }),
  };
  const win: { setEvents?: (events: unknown[]) => void } = {};
  new Function('window', 'L', script)(win, L);
  return { setEvents: win.setEvents!, markers: () => markers };
}

const event = (startTime: string) => ({
  id: 'e1',
  latitude: 47.02,
  longitude: 28.83,
  attendeeCount: 2,
  openToStrangers: false,
  approximate: false,
  startTime,
});

describe('LeafletMap page', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-11-25T12:00:00Z'));
  });
  afterEach(() => jest.useRealTimers());

  it('counts down and turns live without new events being pushed', () => {
    const page = loadMap();
    page.setEvents([event('2026-11-25T12:12:00Z')]);
    expect(page.markers()[0]).toContain('in 12m');
    expect(page.markers()[0]).toContain('upcoming');

    jest.advanceTimersByTime(5 * 60_000);
    expect(page.markers()[0]).toContain('in 7m');

    jest.advanceTimersByTime(8 * 60_000);
    expect(page.markers()[0]).toContain('cloud live');
    expect(page.markers()[0]).not.toContain('class="when"');
  });

  it('leaves the markers alone while no label changes', () => {
    const page = loadMap();
    page.setEvents([event('2026-11-27T18:00:00Z')]);
    const before = page.markers()[0];
    jest.advanceTimersByTime(30_000);
    expect(page.markers()[0]).toBe(before);
  });
});
