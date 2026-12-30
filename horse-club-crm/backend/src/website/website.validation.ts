import { BadRequestException } from '@nestjs/common';
import { SITE_BUILTIN_IMAGES, SITE_FIELDS, SITE_SECTIONS, type SiteContent, type SiteField, type SiteRow, type SiteValue } from './site-definition';

export const uploadPattern = /^\/uploads\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$/;
const permittedSections = SITE_SECTIONS.map(s => s.id);
const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const fail = (path: string, reason: string): never => { throw new BadRequestException(path + ': ' + reason); };
function exactly(value: Record<string, unknown>, keys: string[], path: string) {
  if (Object.keys(value).length !== keys.length || keys.some(k => !Object.hasOwn(value, k))) fail(path, 'неверный набор полей');
}
export function isHttps(value:string):boolean {
  try { const url=new URL(value); return url.protocol==='https:' && !!url.hostname && !url.username && !url.password; } catch { return false; }
}
export function isSiteImage(value:string):boolean {
  return SITE_BUILTIN_IMAGES.includes(value) || uploadPattern.test(value) || isHttps(value);
}
function scalar(value:unknown, field:Pick<SiteField,'kind'|'optional'|'label'>, path:string):string {
  if(typeof value !== 'string') return fail(path,'ожидается строка');
  const text=value.trim();
  if(!text && field.optional) return '';
  const max=field.kind==='textarea'?3000:field.kind==='url'||field.kind==='image'?2048:300;
  if(!text || text.length>max || [...text].some(ch=>ch.charCodeAt(0)<32&&![9,10,13].includes(ch.charCodeAt(0)))) return fail(path,'заполните поле, не более '+max+' символов');
  if(field.kind==='url'&&!isHttps(text)) return fail(path,'укажите HTTPS-ссылку');
  if(field.kind==='image'&&!isSiteImage(text)) return fail(path,'выберите изображение из медиатеки или HTTPS-ссылку');
  if(field.kind==='phone'&&!/^\+?\d[\d ()-]{6,22}$/.test(text)) return fail(path,'укажите телефон');
  if(field.kind==='number'&&(!/^[1-9]\d{0,6}$/.test(text)||Number(text)>1000000)) return fail(path,'укажите целое число от 1 до 1 000 000');
  return text;
}
export function validateSiteContent(input:unknown):SiteContent {
  if(!isObject(input)) return fail('Контент','ожидается объект');
  exactly(input,['schemaVersion','order','enabled','values'],'Контент');
  if(input.schemaVersion!==1) return fail('Контент','неподдерживаемая версия схемы');
  if(!Array.isArray(input.order)||input.order.length!==permittedSections.length||
    input.order.some(x=>typeof x!=='string'||!permittedSections.includes(x))||new Set(input.order).size!==permittedSections.length||
    input.order[0]!=='hero'||input.order.at(-1)!=='contacts') return fail('Структура','первый экран и форма записи обязательны, все блоки должны быть указаны один раз');
  if(!isObject(input.enabled)) return fail('Структура','неверные настройки видимости');
  exactly(input.enabled,permittedSections,'Видимость');
  for(const section of SITE_SECTIONS) {
    if(typeof input.enabled[section.id]!=='boolean'||(section.required&&!input.enabled[section.id])) return fail(section.label,'обязательные блоки нельзя отключить');
  }
  if(!isObject(input.values)) return fail('Поля','неверный формат');
  exactly(input.values,SITE_FIELDS.map(f=>f.key),'Поля');
  const values:Record<string,SiteValue>={};
  for(const field of SITE_FIELDS) {
    const value=input.values[field.key];
    if(field.kind!=='list') { values[field.key]=scalar(value,field,field.label); continue; }
    if(!Array.isArray(value)||value.length<(field.minRows??0)||value.length>(field.maxRows??24)) return fail(field.label,'неверное количество элементов');
    const columns=field.columns??[];
    values[field.key]=value.map((row,index):SiteRow=>{
      const path=field.label+' '+(index+1);
      if(!isObject(row)) return fail(path,'неверный формат строки');
      exactly(row,columns.map(c=>c.key),path);
      return Object.fromEntries(columns.map(c=>[c.key,scalar(row[c.key],c,path+' / '+c.label)]));
    });
  }
  const amounts=values['gifts.amounts'] as SiteRow[];
  if(new Set(amounts.map(r=>r.amount)).size!==amounts.length) return fail('Сертификаты','номиналы должны быть уникальными');
  const starter=values['services.starters'] as SiteRow[];
  if(starter.some(r=>r.duration&&Number(r.duration)>1440)) return fail('Дополнительные форматы','длительность не более 1440 минут');
  if(Buffer.byteLength(JSON.stringify(values),'utf8')>160000) return fail('Контент','размер содержимого превышает 160 КБ');
  return {schemaVersion:1,order:input.order as string[],enabled:input.enabled as Record<string,boolean>,values};
}
export function siteImageUrls(content:SiteContent):string[] {
  const urls = new Set<string>();
  for (const field of SITE_FIELDS) {
    const value=content.values[field.key];
    if(field.kind==='image'&&typeof value==='string') urls.add(value);
    if(field.kind==='list'&&Array.isArray(value)) for(const row of value) for(const column of field.columns??[]) if(column.kind==='image'&&row[column.key]) urls.add(row[column.key]);
  }
  return [...urls];
}
