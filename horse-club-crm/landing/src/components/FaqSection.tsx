import { useWebsite } from '../WebsiteContent';
import type { ReactElement } from 'react';



export function FaqSection(): ReactElement {
  const { text, list }=useWebsite();
  const questions=list("faq.questions");
  return <section id="faq" aria-labelledby="faq-heading" className="bg-luxury-bg px-6 py-10 md:py-16 sm:px-10 lg:px-16">
    <div className="mx-auto max-w-2xl">
      <h2 id="faq-heading" className="mb-6 md:mb-8 font-serif text-2xl sm:text-3xl lg:text-4xl font-normal">{text("faq.title")}</h2>
      {questions.map(({question, answer}, i) => <details key={i} className="border-b border-black/15 py-2">
        <summary className="min-h-11 cursor-pointer py-3 font-semibold hover:text-club-action">{question}</summary>
        <p className="max-w-prose pb-4 text-sm sm:text-base leading-relaxed text-club-secondary">{answer}</p>
      </details>)}
    </div>
  </section>;
}
