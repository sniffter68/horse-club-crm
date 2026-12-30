import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { DEFAULT_SITE, SITE_BUILTIN_IMAGES, SITE_FIELDS, type SiteContent, type SiteRow } from '../../backend/src/website/site-definition';
import { API_BASE } from './apiBase';

const mediaBase=import.meta.env.BASE_URL;
const placeholder=mediaBase+'images/horse.jpg';
const https=(value:string)=>{try {const url=new URL(value);return url.protocol==='https:'&&!!url.hostname&&!url.username&&!url.password}catch{return false}};
const uploads=/^\/uploads\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$/;
const fieldByKey=new Map(SITE_FIELDS.map(f=>[f.key,f]));
type WebsiteContextValue={content:SiteContent;preview:boolean;text:(key:string)=>string;list:(key:string)=>SiteRow[];enabled:(id:string)=>boolean;image:(key:string)=>string;imageValue:(value:string)=>string};
const Context=createContext<WebsiteContextValue|null>(null);
export function useWebsite():WebsiteContextValue {
  const value=useContext(Context);
  if(!value) throw new Error('WebsiteContentProvider is missing');
  return value;
}
function asContent(value:unknown):SiteContent|null {
  if(!value||typeof value!=='object')return null;
  const c=value as Partial<SiteContent>;
  if(c.schemaVersion!==1||!Array.isArray(c.order)||!c.enabled||!c.values)return null;
  // A draft may contain incomplete fields while editing. All submitted server versions are strictly validated.
  return c as SiteContent;
}
function embedded():SiteContent|null {
  try {const node=document.getElementById('website-content');return node?.textContent?asContent(JSON.parse(node.textContent)):null;}
  catch{return null}
}
function imageValue(value:string):string {
  if(SITE_BUILTIN_IMAGES.includes(value)) return mediaBase+value.slice(1);
  if(uploads.test(value))return /^https?:\/\//i.test(API_BASE)?new URL(value,API_BASE).href:value;
  return https(value)? value:placeholder;
}
const previewMode=()=>location.pathname.startsWith('/site-preview/');
export function WebsiteContentProvider({children}:{children:ReactNode}) {
  const preview=previewMode();
  const embeddedPreview=preview&&window.parent!==window;
  const [content,setContent]=useState<SiteContent>(()=>embedded()??DEFAULT_SITE);
  const [previewError,setPreviewError]=useState('');
  useEffect(()=>{
    // Root HTML contains the exact publication; API is additionally used by a standalone static build.
    if(!preview&&embedded())return;
    if(embeddedPreview) {
      const receive=(event:MessageEvent)=>{
        if(event.origin!==location.origin||event.source!==window.parent||event.data?.type!=='website-preview-content')return;
        const next=asContent(event.data.content);
        if(next)setContent(next);
      };
      window.addEventListener('message',receive);
      window.parent.postMessage({type:'website-preview-ready'},location.origin);
      return ()=>window.removeEventListener('message',receive);
    }
    const controller=new AbortController();
    const timeout=window.setTimeout(()=>controller.abort(),8000);
    const url=preview?API_BASE+'/website':API_BASE+'/public/site';
    void fetch(url,{credentials:preview?'same-origin':'omit',signal:controller.signal,cache:'no-store'}).then(async response=>{
      if(!response.ok)throw new Error('Контент недоступен');
      const data=await response.json();
      const next=asContent(preview?data.draft?.content:data.content);
      if(!next)throw new Error('Неверный формат сайта');
      if(!controller.signal.aborted)setContent(next);
    }).catch(()=>{if(preview&&!controller.signal.aborted)setPreviewError('Не удалось загрузить сохранённый черновик. Откройте редактор в CRM.');})
      .finally(()=>window.clearTimeout(timeout));
    return ()=>{controller.abort();window.clearTimeout(timeout)}
  },[preview,embeddedPreview]);
  const context=useMemo<WebsiteContextValue>(()=>{
    const text=(key:string):string=>{
      const value=content.values[key];
      const fallback=DEFAULT_SITE.values[key];
      const str=typeof value==='string'?value:typeof fallback==='string'?fallback:'';
      // Do not place unvalidated local draft URLs into links.
      return fieldByKey.get(key)?.kind==='url'&&!https(str)?(typeof fallback==='string'&&https(fallback)?fallback:''):str;
    };
    const list=(key:string):SiteRow[]=>{
      const value=content.values[key];
      return Array.isArray(value)?value.filter(row=>row&&typeof row==='object'&&!Array.isArray(row)&&Object.values(row).every(v=>typeof v==='string')):[];
    };
    return {content,preview,text,list,enabled:id=>content.enabled[id]!==false,image:key=>imageValue(text(key)),imageValue};
  },[content,preview]);
  useEffect(()=>{
    if(preview)return;
    document.title=context.text('seo.title');
    const update=(selector:string,value:string)=>document.querySelector(selector)?.setAttribute('content',value);
    update('meta[name="description"]',context.text('seo.description'));
    update('meta[property="og:title"]',context.text('seo.ogTitle'));
    update('meta[property="og:description"]',context.text('seo.ogDescription'));
    update('meta[property="og:image"]',new URL(context.image('seo.ogImage'),location.origin).href);
    update('meta[property="og:image:alt"]',context.text('seo.ogAlt'));
  },[context,preview]);
  return <Context.Provider value={context}>
    {previewError?<main role="alert" className="p-6">{previewError}</main>:<>
      {preview&&!embeddedPreview&&<div role="status" className="bg-club-deep p-2 text-center text-sm text-white">Предпросмотр сохранённого черновика · заявки не отправляются</div>}
      {children}
    </>}
  </Context.Provider>;
}

export function websiteNavigation(text:(key:string)=>string,enabled:(id:string)=>boolean,footer:boolean) {
  const all=[['about','#about'],['services','#services'],['horses','#horses'],['trainers','#coaches'],...(footer?[['firstLesson','#preparation'],['reviews','#reviews'],['faq','#faq'],['booking','#booking']]:[]),['contacts','#contacts']];
  return all.filter(([id])=>id==='booking'||enabled(id)).map(([id,href])=>({href,label:text(footer&&id==='services'?'chrome.footerServices':'chrome.nav_'+id)}));
}
