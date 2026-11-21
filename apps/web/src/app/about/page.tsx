import Link from 'next/link';

export default function Landing() {
  return (
    <main className="page">
      <h1>Hangout</h1>
      <p>
        Hangout shows you spontaneous hangouts happening near you right now. Spot something on the map, join in, or
        post your own and see who turns up.
      </p>
      <Link className="btn" href="/">
        Discover hangouts
      </Link>
    </main>
  );
}
