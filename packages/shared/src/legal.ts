import { JURISDICTION, LEGAL_LAST_UPDATED, OPERATOR, OPERATOR_ADDRESS, SUPPORT_EMAIL } from './contact';

export type LegalSection = { heading: string | null; paragraphs: string[] };

export const LEGAL: { privacy: LegalSection[]; terms: LegalSection[] } = {
  privacy: [
    {
      heading: null,
      paragraphs: [
        `Last updated: ${LEGAL_LAST_UPDATED}. Hangout ("we") is operated by ${OPERATOR}, ${OPERATOR_ADDRESS}, who is the data controller for the personal data described below. Contact ${SUPPORT_EMAIL}.`,
      ],
    },
    {
      heading: 'What we collect',
      paragraphs: [
        'Account data (an anonymous id, and — if you verify — your email and chosen handle), your approximate or exact location when you use the map or post an event, the events you create or join, messages you send, and friend and block relationships.',
      ],
    },
    {
      heading: 'How we use it',
      paragraphs: [
        'To show hangouts near you, run the friends and event features, keep the service safe (blocking, reporting, moderation), and operate the app. We do not sell your data.',
      ],
    },
    {
      heading: 'Sharing',
      paragraphs: [
        'Data is stored with our backend provider, Supabase, in its data centre in Ireland (EU). The website is served by Vercel, and our API runs on Render in Frankfurt, Germany (EU); both handle your requests, including your IP address, only to deliver the service. Other users see what you choose to share: your handle, events, messages in events you join, and — depending on your per-event setting — an exact or approximate event location.',
      ],
    },
    {
      heading: 'Third parties the app contacts',
      paragraphs: [
        "The map is drawn with tiles from OpenStreetMap, and searching for a place or naming a point on the map sends that query to OpenStreetMap's Nominatim service. Those requests carry the area of the map you are looking at, or the place you typed, together with your device's IP address, and they reach OpenStreetMap directly rather than through us. Push notifications are delivered by Expo's push service, which receives the device token and the text of the notification.",
      ],
    },
    {
      heading: 'Location',
      paragraphs: [
        'Events you post as "approximate" are shown to non-members at a fuzzed location; the exact spot is shared only with the host, accepted friends, and people who join.',
      ],
    },
    {
      heading: 'Diagnostics',
      paragraphs: [
        'When something goes wrong in the app we record the error, the screen it happened on, your account id, your device model, and your operating system version. We use this only to find and fix faults. These records are deleted automatically after 30 days.',
      ],
    },
    {
      heading: 'Retention & deletion',
      paragraphs: [
        'You can delete your account at any time from the You tab, which permanently removes your profile, events, messages, and relationships. Expired events are cleaned up automatically.',
      ],
    },
    {
      heading: 'Children',
      paragraphs: ['Hangout is not intended for anyone under 13 (or the minimum age in your country).'],
    },
    { heading: 'Contact', paragraphs: [`Questions: ${SUPPORT_EMAIL}.`] },
  ],
  terms: [
    { heading: null, paragraphs: ['By using Hangout you agree to these terms.'] },
    {
      heading: 'Acceptable use',
      paragraphs: [
        "Be respectful. Do not harass, threaten, impersonate, spam, or post illegal or dangerous content. Do not use the app to share someone's private location without consent.",
      ],
    },
    {
      heading: 'Your content',
      paragraphs: [
        'You are responsible for what you post. You grant us permission to display your content within the app to operate the service.',
      ],
    },
    {
      heading: 'Safety & enforcement',
      paragraphs: [
        'We may remove content, and suspend or ban accounts, that violate these terms or endanger others. You can block and report other users and events.',
      ],
    },
    {
      heading: 'Disclaimer',
      paragraphs: [
        'The app is provided "as is," without warranties. Meeting people carries real-world risk; use your judgment and meet in public where possible.',
      ],
    },
    {
      heading: 'Changes & contact',
      paragraphs: [
        `We may update these terms; continued use means acceptance. Questions: ${SUPPORT_EMAIL}. Governing law: ${JURISDICTION}.`,
      ],
    },
  ],
};
