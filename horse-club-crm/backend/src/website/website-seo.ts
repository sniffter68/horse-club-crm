import type { SiteContent } from './site-definition';

const escape = (value:string) => value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
export function renderWebsiteHead(template:string,content:SiteContent,origin:string):string {
  const values=content.values;
  const text=(key:string)=>typeof values[key]==='string'?values[key] as string:'';
  const image=escape(new URL(text('seo.ogImage'),origin).href);
  const title=escape(text('seo.title'));
  const description=escape(text('seo.description'));
  const ogTitle=escape(text('seo.ogTitle'));
  const ogDescription=escape(text('seo.ogDescription'));
  const ogAlt=escape(text('seo.ogAlt'));
  const payload=JSON.stringify(content).replace(/</g,'\\u003c').replace(/>/g,'\\u003e').replace(/&/g,'\\u0026');
  // Replace only known metadata from the checked-in Vite template; the remaining head and body are unchanged.
  return template.replace(/<\/head>/i,()=>'<script type="application/json" id="website-content">'+payload+'</script></head>')
    .replace(/<title>[^<]*<\/title>/i,()=>'<title>'+title+'</title>')
    .replace(/<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,()=>'<meta name="description" content="'+description+'" />')
    .replace(/<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,()=>'<meta property="og:title" content="'+ogTitle+'" />')
    .replace(/<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,()=>'<meta property="og:description" content="'+ogDescription+'" />')
    .replace(/<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,()=>'<meta property="og:image" content="'+image+'" />')
    .replace(/<meta\s+property="og:image:alt"\s+content="[^"]*"\s*\/?>/i,()=>'<meta property="og:image:alt" content="'+ogAlt+'" />');
}
