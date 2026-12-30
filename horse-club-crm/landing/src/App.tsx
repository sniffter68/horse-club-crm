import { usePublicContent } from './usePublicContent';
import { Fragment, useState, type ReactElement } from 'react';
import { firstLesson, scrollToBooking, type BookingSelection, type ChooseBooking } from './booking';
import { useWebsite, WebsiteContentProvider } from './WebsiteContent';
import { Navbar } from './components/Navbar';
import { HeroSection } from './components/HeroSection';
import { ServicesSection } from './components/ServicesSection';
import { HorsesCatalogSection, CoachesSection } from './components/HorsesAndTrainersSection';
import { ClubStandardsSection } from './components/ClubStandardsSection';
import { FirstLessonSection } from './components/FirstLessonSection';
import { GiftCertificatesSection } from './components/GiftCertificatesSection';
import { ContactsSection } from './components/ContactsSection';
import { Footer } from './components/Footer';
import { FaqSection } from './components/FaqSection';
import { ReviewsSection } from './components/ReviewsSection';
import { ScrollToTop } from './components/ScrollToTop';
import { SITE_SECTIONS } from '../../backend/src/website/site-definition';

function LandingPage(): ReactElement {
  const content = usePublicContent();
  const website = useWebsite();
  const [selection, setSelection] = useState<BookingSelection>({});
  const [quickBookingOpen, setQuickBookingOpen] = useState(false);
  const choose: ChooseBooking = (kind, choice) => {
    setSelection(previous => ({ ...previous, [kind]: choice }));
    scrollToBooking();
  };
  const bookFirstLesson = () => choose('service', { ...firstLesson });
  const panels:Record<string,()=>ReactElement> = {
    hero:()=> <HeroSection onBookFirstLesson={bookFirstLesson} />,
    about:()=> <ClubStandardsSection onChoose={choose} />,
    services:()=> <ServicesSection services={content.services} status={content.status} onChoose={(kind,choice)=>{setSelection(previous=>({...previous,[kind]:choice}));setQuickBookingOpen(true);}} />,
    gifts:()=> <GiftCertificatesSection onChoose={choose} />,
    horses:()=> <HorsesCatalogSection horses={content.horses} trainers={content.trainers} status={content.status} onChoose={choose} />,
    trainers:()=> <CoachesSection horses={content.horses} trainers={content.trainers} status={content.status} onChoose={choose} />,
    firstLesson:()=> <FirstLessonSection onBookFirstLesson={bookFirstLesson} />,
    reviews:()=> <ReviewsSection />,
    faq:()=> <FaqSection />,
    contacts:()=> <ContactsSection services={content.services} selection={selection} quickBookingOpen={quickBookingOpen} onCloseQuickBooking={()=>setQuickBookingOpen(false)} onChoose={(kind, choice)=>setSelection(previous=>({...previous,[kind]:choice}))} onRemove={kind=>setSelection(previous=>({...previous,[kind]:undefined}))} onReset={()=>setSelection({})} />,
  };
  const unique = [...new Set(website.content.order.filter(id=>SITE_SECTIONS.some(s=>s.id===id)))];
  const order=['hero',...unique.filter(id=>id!=='hero'&&id!=='contacts'&&website.enabled(id)),'contacts'];
  const elements:ReactElement[]=[];
  let catalogAnchor=false;
  for(let index=0;index<order.length;index++){
    const id=order[index];
    const panel=panels[id]();
    if(id==='services'){
      const together=order[index+1]==='gifts';
      elements.push(<section key="services" id="services">{panel}{together&&panels.gifts()}</section>);if(together)index++;continue;
    }
    if((id==='horses'||id==='trainers')&&!catalogAnchor){
      catalogAnchor=true;
      const next=order[index+1];
      if(next==='trainers'||next==='horses'){
        elements.push(<div key="horses-trainers" id="horses-trainers">{panel}{panels[next]()}</div>);index++;continue;
      }
      elements.push(<div key={id} id="horses-trainers">{panel}</div>);continue;
    }
    elements.push(<Fragment key={id}>{panel}</Fragment>);
  }
  return <div className="landing-shell min-h-screen bg-luxury-bg text-luxury-dark selection:bg-luxury-dark selection:text-luxury-bg antialiased" onClickCapture={event=>{
    if(website.preview){
      const target=event.target instanceof Element?event.target.closest('a'):null;
      if(target&&!target.getAttribute('href')?.startsWith('#'))event.preventDefault();
    }
  }}>
    <Navbar onBookFirstLesson={bookFirstLesson} />
    <main>{elements}</main>
    <Footer />
    <ScrollToTop />
  </div>;
}

export function App():ReactElement { return <WebsiteContentProvider><LandingPage /></WebsiteContentProvider>; }
