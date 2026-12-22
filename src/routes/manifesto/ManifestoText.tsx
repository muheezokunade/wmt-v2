import type { ReactNode, Ref } from 'react';
import s from './ManifestoText.module.css';

/**
 * MAN-01: the WMT Manifesto, word for word as agreed on #27. One text for the website (/manifesto),
 * You → Settings (/you/manifesto) and the last step of joining (/welcome/manifesto).
 */

type Quote = { quote: string; source: string };
type Section = { heading: string; body: Array<string | Quote> };

export const MANIFESTO_TITLE = 'The WMT Manifesto';
export const MANIFESTO_MOTTO = 'We move tomorrow, but we act today.';
export const MANIFESTO_LINE = 'One day. One goal. One another.';

const SECTIONS: Section[] = [
  {
    heading: "Reasons don't change results",
    body: [
      "Having a valid reason for not doing something doesn't change the consequences of not doing it.",
      "That is hard to accept, because sometimes the reasons are completely real. The economy is hard. You didn't have the support other people had. You carried things, and trauma, that others never had to carry.",
    ],
  },
  {
    heading: "Life doesn't grade excuses",
    body: [
      "Life doesn't adjust its consequences based on the quality of your excuses.",
      'You can have every reason in the world for neglecting your health and still end up in the body you neglected. You can have a very good reason for putting something off for ten years and still be ten years behind where you wanted to be.',
    ],
  },
  {
    heading: 'Your circumstances matter',
    body: [
      "We are not asking you to pretend your circumstances don't matter. They matter deeply.",
      "We are asking you to recognise that being justified in your behaviour doesn't protect you from the outcome of it.",
    ],
  },
  {
    heading: 'Rooted in our deen',
    body: [
      {
        quote: '"Indeed, Allah will not change the condition of a people until they change what is in themselves."',
        source: "(Qur'an 13:11, Sahih International)",
      },
      {
        quote: 'A man asked the Prophet ﷺ whether he should leave his camel untied and trust in Allaah. He said: "Tie it, and trust in Allaah."',
        source: '(Tirmidhi)',
      },
      'Tawakkul is not a reason to sit still. We do our part, then we leave the result to Allaah.',
    ],
  },
  {
    heading: 'What we choose',
    body: [
      "We don't want to spend the rest of our lives with a perfectly reasonable explanation for why we're living lives we don't want.",
      'At some point, we have to care more about changing the outcome than defending how we got there.',
    ],
  },
];

const AT_WMT = [
  'We name the reason, then we move anyway.',
  'We measure what we did, not what we meant to do.',
  'When we miss, we own it: the voice note, the reflection, the plan. Not the excuse.',
  'We show each other mercy (Rahmah) and still hold each other to the standard.',
  'We choose progress over perfection.',
];

const slug = (text: string) => 'manifesto-' + text.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '');

type Props = {
  /** 1 where the manifesto is the page's own title; 2 under a sub-screen header. */
  level?: 1 | 2;
  /** In the app, where the sky ends (components/ui/sky.ts): the title and opening line sit over it. */
  heroRef?: Ref<HTMLElement>;
  /** Shown after the closing lines: the welcome step's button. */
  children?: ReactNode;
};

export function ManifestoText({ level = 1, heroRef, children }: Props) {
  const Title = level === 1 ? 'h1' : 'h2';
  const Heading = level === 1 ? 'h2' : 'h3';
  const sky = heroRef ? { 'data-sky-end': '', ref: heroRef } : {};
  return (
    <article className={s.manifesto} aria-labelledby="manifesto-title">
      <header className={s.hero} {...sky}>
        <Title id="manifesto-title" className={s.title}>{MANIFESTO_TITLE}</Title>
        <p className={s.motto}>
          <em>{MANIFESTO_MOTTO}</em>
        </p>
      </header>
      <div className={s.column}>
        {SECTIONS.map((section) => (
          <section key={section.heading} className={s.section} aria-labelledby={slug(section.heading)}>
            <Heading id={slug(section.heading)} className={s.heading}>{section.heading}</Heading>
            {section.body.map((part) =>
              typeof part === 'string' ? (
                <p key={part} className={s.text}>{part}</p>
              ) : (
                <figure key={part.source} className={s.quote}>
                  <blockquote className={s.quoteText}>
                    <p>{part.quote}</p>
                  </blockquote>
                  <figcaption className={s.credit}>{part.source}</figcaption>
                </figure>
              ),
            )}
          </section>
        ))}
        <section className={s.section} aria-labelledby="manifesto-so-at-wmt">
          <Heading id="manifesto-so-at-wmt" className={s.heading}>So at WMT</Heading>
          <ul className={s.list}>
            {AT_WMT.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
        <footer className={s.closing}>
          <p className={s.line}>
            <strong>{MANIFESTO_LINE}</strong>
          </p>
          <p className={s.motto}>
            <em>{MANIFESTO_MOTTO}</em>
          </p>
        </footer>
        {children}
      </div>
    </article>
  );
}
