import type { Metadata } from 'next';

import { DiscoverView } from './discover/DiscoverView';

export const metadata: Metadata = {
  title: { absolute: 'Hangout: find hangouts near you' },
  description: 'Browse spontaneous hangouts on a map: drinks, sports, coffee, music, food and chill plans nearby.',
};

export default function Discover() {
  return <DiscoverView />;
}
