import { useWebsite } from '../WebsiteContent';
import { Carousel } from './Carousel';
import { type ReactElement } from 'react';





export function FirstLessonSection({ onBookFirstLesson }: { onBookFirstLesson: () => void }): ReactElement {
  const { text, list } = useWebsite();
  const steps: Record<string,string>[] = list("firstLesson.steps").map((item,index)=>({...item,number:String(index+1).padStart(2,"0")}));
  const preparation=list("firstLesson.preparation");
  return (
    <section
      id="preparation"
      aria-labelledby="first-lesson-heading"
      className="relative overflow-hidden border-t border-black/5 bg-luxury-card px-6 py-10 md:py-16 text-luxury-dark sm:px-10 lg:px-16"
    >
      <div id="first-lesson" className="relative mx-auto max-w-7xl">
        <div className="flex flex-col items-start justify-between gap-6 md:flex-row md:items-end">
          <h2 id="first-lesson-heading" className="leading-[1.125] mt-3 max-w-2xl font-serif tracking-tight text-luxury-dark text-2xl sm:text-3xl lg:text-4xl font-normal">
            {text("firstLesson.title")}
          </h2>
          <p className="max-w-md text-sm sm:text-base leading-relaxed text-club-secondary">
            {text("firstLesson.description")}
          </p>
        </div>

        <div className="mt-6 md:mt-8">
          <Carousel label="Впервые в клубе" ordered>
            {steps.map(step => (
              <article key={step.number} className="relative flex flex-col rounded-[2.5rem] border border-black/5 bg-white/90 p-5 md:p-6 shadow-[0_15px_35px_rgba(58,47,43,0.04)] backdrop-blur-md">
                <div className="flex items-center justify-between gap-4">
                  <span aria-hidden="true" className="font-serif text-3xl font-light text-luxury-brown/70">{step.number}</span>
                  <span className="rounded-full border border-black/5 bg-luxury-card px-3.5 py-1 text-sm font-semibold text-club-secondary">{step.duration}</span>
                </div>
                <div className="mt-6">
                  <h3 className="mt-2 font-serif leading-snug text-luxury-dark text-lg sm:text-xl font-semibold">{step.title}</h3>
                  <p className="mt-4 text-sm sm:text-base leading-relaxed text-club-secondary">{step.description}</p>
                </div>
              </article>
            ))}
          </Carousel>
        </div>

        <div className="mt-6 md:mt-8 rounded-[2.2rem] border border-black/5 bg-luxury-bg/50 p-5 md:p-6 backdrop-blur-sm">
          <h3 className="font-serif text-luxury-dark text-lg sm:text-xl font-semibold">{text("firstLesson.prepTitle")}</h3>
          <dl className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-3">
            {preparation.map(item => (
              <div key={item.title}>
                <dt className="text-sm font-semibold text-luxury-brown">{item.title}</dt>
                <dd className="mt-2 text-sm leading-relaxed text-club-secondary sm:text-sm">{item.description}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="mt-6 md:mt-8 text-center">
          <a
            href="#booking"
            onClick={event => { event.preventDefault(); onBookFirstLesson(); }}
            className="inline-flex rounded-full bg-luxury-dark px-7 py-3.5 text-sm font-semibold text-white shadow-sm transition-all hover:scale-105 hover:bg-club-secondary active:scale-95"
          >
            {text("firstLesson.cta")}
          </a>
        </div>
      </div>
    </section>
  );
}
