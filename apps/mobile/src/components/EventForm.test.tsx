/**
 * Renders the create form with react-test-renderer (the renderer jest-expo itself ships), with
 * the native-only pieces (map, date picker, image picker, router) stubbed out.
 */
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';

import { EventForm } from './EventForm';

const mockListCloseFriendIds = jest.fn();
const mockPush = jest.fn();

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    router: { push: (...a: unknown[]) => mockPush(...a) },
    // Focus is immediate in a test: run the callback as an effect.
    useFocusEffect: (cb: () => void | (() => void)) => useEffect(cb, [cb]),
  };
});
jest.mock('@/data/friends', () => ({ listCloseFriendIds: () => mockListCloseFriendIds() }));
jest.mock('@/components/LocationPickerMap', () => ({ LocationPickerMap: () => null }));
jest.mock('@react-native-community/datetimepicker', () => () => null);
jest.mock('expo-image-picker', () => ({}));
jest.mock('@/lib/geocode', () => ({ reverseGeocode: jest.fn(), searchPlaces: jest.fn().mockResolvedValue([]) }));
jest.mock('@/lib/storage', () => ({ uploadEventPhoto: jest.fn() }));
jest.mock('@/lib/toast', () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));


// The first render pays for loading react-native's modules.
jest.setTimeout(30_000);

const PRIVATE_HINT = 'Only your close friends and people you invite can see and join this.';

const textOf = (node: ReactTestInstance): string =>
  node.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('');
const texts = (r: ReactTestRenderer) => r.root.findAllByType(Text).map(textOf);

async function renderForm(): Promise<ReactTestRenderer> {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(
      <EventForm defaultCenter={{ latitude: 47, longitude: 28.8 }} submitLabel="Post" onSubmit={jest.fn()} />,
    );
  });
  return r;
}

async function pickChip(r: ReactTestRenderer, label: string) {
  const chip = r.root
    .findAll((n) => typeof n.props.onPress === 'function' && n.findAllByType(Text).some((t) => textOf(t) === label))
    .pop();
  if (!chip) throw new Error(`no chip ${label}`);
  await act(async () => {
    chip.props.onPress();
  });
}

beforeEach(() => {
  mockListCloseFriendIds.mockReset();
  mockPush.mockReset();
});

describe('EventForm visibility', () => {
  it('the private chip reads "Close friends" and shows the helper text when picked', async () => {
    mockListCloseFriendIds.mockResolvedValue(['f1']);
    const r = await renderForm();
    expect(texts(r)).toContain('Close friends');
    expect(texts(r)).not.toContain(PRIVATE_HINT);
    await pickChip(r, 'Close friends');
    expect(texts(r)).toContain(PRIVATE_HINT);
    expect(texts(r).some((t) => t.includes('Pick close friends'))).toBe(false);
  });

  it('with no close friends yet it offers "Pick close friends", which opens the Friends tab', async () => {
    mockListCloseFriendIds.mockResolvedValue([]);
    const r = await renderForm();
    await pickChip(r, 'Close friends');
    expect(texts(r)).toContain("You haven't picked any close friends yet. Pick close friends");
    const link = r.root.findAll((n) => n.props.accessibilityRole === 'link' && typeof n.props.onPress === 'function')[0];
    act(() => link.props.onPress());
    expect(mockPush).toHaveBeenCalledWith('/friends');
  });
});
