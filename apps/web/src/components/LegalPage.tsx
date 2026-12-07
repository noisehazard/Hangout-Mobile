import type { LegalSection } from '@hangout/shared';

export function LegalPage({ title, sections }: { title: string; sections: LegalSection[] }) {
  return (
    <main className="page legal">
      <h1>{title}</h1>
      {sections.map((s, i) => (
        <section key={i}>
          {s.heading && <h2>{s.heading}</h2>}
          {s.paragraphs.map((p, j) => (
            <p key={j}>{p}</p>
          ))}
        </section>
      ))}
    </main>
  );
}
