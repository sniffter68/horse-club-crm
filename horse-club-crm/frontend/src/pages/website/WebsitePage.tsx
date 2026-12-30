import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, App, Button, Empty, Input, Modal, Result, Space, Spin, Switch, Tag } from 'antd'
import { ArrowDownOutlined, ArrowUpOutlined, UploadOutlined, LockOutlined, LinkOutlined } from '@ant-design/icons'
import { Link, useNavigate } from 'react-router-dom'
import { usePermissions } from '@refinedev/core'
import type { Role } from '../../authStorage'
import { isAdministrativeRole } from '../../administrativeRole'
import { API_URL, httpClient, toHttpError } from '../../httpClient'
import { optimizeCatalogImage } from '../../imageOptimization'
import { SITE_FIELDS, SITE_GROUPS, SITE_SECTIONS, type SiteContent, type SiteValue } from '../../../../backend/src/website/site-definition'
import { WebsiteField } from './WebsiteFields'
import { websiteImageUrl } from './websiteMedia'
import { WebsitePreview } from './WebsitePreview'
import { WebsiteTabs } from './WebsiteTabs'
import './website.css'
interface Draft {revision:number;content:SiteContent;updatedAt:string}
interface Version {version:number;publishedAt:string;content?:SiteContent}
interface Media {url:string;label:string;builtin?:boolean;createdAt?:string}
interface AdminData {draft:Draft;published:Version&{content:SiteContent};versions:Version[];media:Media[]}
const formatDate=(value?:string)=>value?new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Moscow'}).format(new Date(value)):'—'
function difference(a:SiteContent,b:SiteContent) {
  return SITE_GROUPS.filter(group=>a.enabled[group.id]!==b.enabled[group.id]||a.order.indexOf(group.id)!==b.order.indexOf(group.id)||
    SITE_FIELDS.filter(field=>field.section===group.id).some(field=>JSON.stringify(a.values[field.key])!==JSON.stringify(b.values[field.key]))).map(s=>s.label)
}
export function WebsitePage() {
  const {data:role,isLoading}=usePermissions<Role>({})
  if(isLoading)return <Spin aria-label="Проверка доступа"/>
  if(!isAdministrativeRole(role))return <Result status="403" title="Управление сайтом доступно администратору" extra={<Link to="/">Вернуться на главную</Link>}/>
  return <WebsiteEditor/>
}
function WebsiteEditor() {
  const {modal,message}=App.useApp()
  const navigate=useNavigate()
  const [data,setData]=useState<AdminData|null>(null)
  const [draft,setDraft]=useState<SiteContent|null>(null)
  const [section,setSection]=useState('hero')
  const [tab,setTab]=useState('structure')
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [uploading,setUploading]=useState(false)
  const [picker,setPicker]=useState<((url:string)=>void)|null>(null)
  const [mediaQuery,setMediaQuery]=useState('')
  const [historyPreview,setHistoryPreview]=useState<SiteContent|null>(null)
  const [versionPreview,setVersionPreview]=useState<number|null>(null)
  const [loading,setLoading]=useState(true)
  const uploadInput=useRef<HTMLInputElement>(null)
  const uploadAbort=useRef<AbortController|null>(null)
  const mutation=useRef(false)
  const dirty=!!(draft&&data&&difference(draft,data.draft.content).length)
  const unpublished=!!(draft&&data&&difference(draft,data.published.content).length)
  const load=useCallback(async(signal?:AbortSignal)=>{
    setLoading(true);setError('')
    try{
      const response=await httpClient.get<AdminData>(`${API_URL}/website`,{signal})
      if(signal?.aborted)return
      setData(response.data);setDraft(response.data.draft.content)
    }catch(e){if(!signal?.aborted)setError(toHttpError(e).message)}
    finally{if(!signal?.aborted)setLoading(false)}
  },[])
  useEffect(()=>{const controller=new AbortController();void Promise.resolve().then(()=>{if(!controller.signal.aborted)return load(controller.signal)});return()=>{controller.abort();uploadAbort.current?.abort()}},[load])
  useEffect(()=>{
    if(!dirty&&!busy&&!uploading)return
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=''}
    window.addEventListener('beforeunload',warn)
    const guard=(event:MouseEvent)=>{
      if(event.defaultPrevented||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||event.button!==0)return
      const link=event.target instanceof Element?event.target.closest<HTMLAnchorElement>('a[href]'):null
      if(!link||link.target==='_blank'||link.hasAttribute('download'))return
      const url=new URL(link.href,window.location.href)
      if(url.origin!==window.location.origin||url.pathname===window.location.pathname)return
      event.preventDefault();event.stopPropagation()
      if(busy||uploading){void message.warning('Дождитесь сохранения или загрузки');return}
      modal.confirm({title:'Уйти без сохранения черновика?',content:'Несохранённые изменения будут потеряны. Опубликованный сайт останется прежним.',okText:'Уйти',cancelText:'Остаться',onOk:()=>navigate(url.pathname+url.search+url.hash)})
    }
    document.addEventListener('click',guard,true)
    return()=>{window.removeEventListener('beforeunload',warn);document.removeEventListener('click',guard,true)}
  },[dirty,busy,uploading,modal,message,navigate])
  const setField=(key:string,value:SiteValue)=>setDraft(previous=>previous?{...previous,values:{...previous.values,[key]:value}}:previous)
  const setVisible=(id:string,enabled:boolean)=>setDraft(previous=>previous?{...previous,enabled:{...previous.enabled,[id]:enabled}}:previous)
  const move=(id:string,delta:number)=>setDraft(previous=>{
    if(!previous)return previous
    const order=[...previous.order],i=order.indexOf(id),j=i+delta
    if(i<=0||i>=order.length-1||j<=0||j>=order.length-1)return previous
    ;[order[i],order[j]]=[order[j],order[i]]
    return {...previous,order}
  })
  const selectImage=(onPick:(url:string)=>void)=>{setMediaQuery('');setPicker(()=>onPick)}
  const chooseMedia=(url:string)=>{picker?.(url);setPicker(null)}
  async function upload(file:File){
    if(uploadAbort.current)return
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size<=0||file.size>5*1024*1024){setError('Выберите непустое изображение JPG, PNG или WebP до 5 МБ');return}
    const controller=new AbortController();uploadAbort.current=controller;setUploading(true);setError('')
    try{
      const optimized=await optimizeCatalogImage(file,controller.signal)
      const form=new FormData();form.append('file',optimized)
      const {data:result}=await httpClient.post<{url:string}>(`${API_URL}/upload/image`,form,{signal:controller.signal})
      const {data:media}=await httpClient.post<Media>(`${API_URL}/website/media`,{url:result.url,label:file.name.slice(0,160)},{signal:controller.signal})
      if(controller.signal.aborted)return
      setData(previous=>previous?{...previous,media:[media,...previous.media.filter(row=>row.url!==media.url)]}:previous)
      if(picker)chooseMedia(media.url)
      void message.success('Изображение добавлено в медиатеку')
    }catch(e){if(!controller.signal.aborted)setError(toHttpError(e).message)}
    finally{if(uploadAbort.current===controller){uploadAbort.current=null;setUploading(false)}}
  }
  async function save(){
    if(!data||!draft||mutation.current||uploading)return
    mutation.current=true;setBusy(true);setError('')
    try{
      const {data:saved}=await httpClient.put<Draft>(`${API_URL}/website/draft`,{revision:data.draft.revision,content:draft})
      setData(previous=>previous?{...previous,draft:saved}:previous);setDraft(saved.content);void message.success('Черновик сохранён')
    }catch(e){setError(toHttpError(e).message)}
    finally{mutation.current=false;setBusy(false)}
  }
  async function publish(){
    if(!data||!draft||dirty||!unpublished||mutation.current)return
    mutation.current=true;setBusy(true);setError('')
    try{
      const {data:result}=await httpClient.post<{published:Version&{content:SiteContent};revision:number}>(`${API_URL}/website/publish`,{revision:data.draft.revision})
      setData(previous=>previous?{...previous,draft:{revision:result.revision,content:result.published.content,updatedAt:result.published.publishedAt},published:result.published,versions:[result.published,...previous.versions.filter(row=>row.version!==result.published.version)].slice(0,100)}:previous)
      setDraft(result.published.content);void message.success('Новая версия сайта опубликована')
    }catch(e){setError(toHttpError(e).message)}
    finally{mutation.current=false;setBusy(false)}
  }
  function confirmPublish(){
    if(!data||!draft)return
    modal.confirm({title:'Опубликовать изменения на сайте?',content:<div><p>Гости увидят сохранённый черновик. Предыдущая версия останется в истории.</p><p><strong>Изменены:</strong> {difference(draft,data.published.content).join(', ')||'структура'}</p></div>,okText:'Опубликовать',cancelText:'Отмена',onOk:publish})
  }
  async function restore(version:number){
    if(!data||dirty||mutation.current)return
    mutation.current=true;setBusy(true);setError('')
    try{
      const {data:saved}=await httpClient.post<Draft>(`${API_URL}/website/versions/${version}/restore`,{revision:data.draft.revision})
      setData(previous=>previous?{...previous,draft:saved}:previous);setDraft(saved.content);setTab('structure');void message.success('Версия восстановлена в черновик. Рабочий сайт не изменён.')
    }catch(e){setError(toHttpError(e).message)}
    finally{mutation.current=false;setBusy(false)}
  }
  async function previewVersion(version:number){
    setError('');setVersionPreview(version)
    try{
      const {data:result}=await httpClient.get<Version&{content:SiteContent}>(`${API_URL}/website/versions/${version}`)
      setHistoryPreview(result.content)
    }catch(e){setError(toHttpError(e).message);setVersionPreview(null)}
  }
  if(loading&&!data)return <div className="website-loading"><Spin aria-label="Загрузка редактора"/></div>
  if(!data||!draft)return <Alert type="error" showIcon message={error||'Не удалось загрузить сайт'} action={<Button onClick={()=>void load()}>Повторить</Button>}/>
  const disabled=busy||uploading||loading
  const current=SITE_GROUPS.find(s=>s.id===section)
  const media=data.media.filter(row=>row.label.toLocaleLowerCase('ru').includes(mediaQuery.toLocaleLowerCase('ru')))
  const mediaGrid=(pick:boolean)=><div className="website-media-grid">{media.length?media.map(row=><button type="button" className="website-media-card" key={row.url} disabled={disabled||!pick} onClick={()=>chooseMedia(row.url)}>
    <img alt={row.label} src={websiteImageUrl(row.url)} loading="lazy"/><span>{row.label}</span>{row.builtin&&<small>Из сайта</small>}
  </button>):<Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Изображения не найдены"/>}</div>
  const editorFields=SITE_FIELDS.filter(field=>field.section===section)
  const heroOrder=['title','description','benefits','photo','alt','location','cta','secondary'].map(k=>'hero.'+k)
  if(section==='hero')editorFields.sort((a,b)=>heroOrder.indexOf(a.key)-heroOrder.indexOf(b.key))
  const changed=difference(draft,data.published.content)
  const structure=<div className="website-editor-grid">
    <section className="website-panel website-structure">
      <div className="website-panel-head"><strong>Блоки страницы</strong><small>{SITE_SECTIONS.length+1}</small></div>
      <div className="website-block-list">{draft.order.map((id,index)=>{
        const block=SITE_SECTIONS.find(s=>s.id===id);if(!block)return null
        return <div className={`website-block-row${section===id?' is-selected':''}`} key={id}>
          <div className="website-block-arrows">
            {!block.required&&<><Button type="text" size="small" icon={<ArrowUpOutlined/>} aria-label={`Поднять блок ${block.label}`} onClick={()=>move(id,-1)} disabled={disabled||index<=1}/><Button type="text" size="small" icon={<ArrowDownOutlined/>} aria-label={`Опустить блок ${block.label}`} onClick={()=>move(id,1)} disabled={disabled||index>=draft.order.length-2}/></>}
          </div>
          <button type="button" className="website-block-select" onClick={()=>setSection(id)} aria-pressed={section===id}><strong>{block.label}</strong><small>{block.description}</small></button>
          {block.required?<LockOutlined title="Обязательный блок"/>:<Switch size="small" aria-label={`Показывать блок ${block.label}`} checked={draft.enabled[id]} disabled={disabled} onChange={value=>setVisible(id,value)}/>}
        </div>
      })}<div className={`website-block-row${section==='chrome'?' is-selected':''}`}><span/><button type="button" className="website-block-select" onClick={()=>setSection('chrome')} aria-pressed={section==='chrome'}><strong>Меню и подвал</strong><small>Бренд и ссылки</small></button><LockOutlined title="Обязательный блок"/></div></div>
      <p className="website-structure-note">Стрелки изменяют порядок необязательных блоков. Первый экран и форма записи защищены от отключения.</p>
    </section>
    <section className="website-panel website-edit-panel">
      <div className="website-panel-head"><strong>{current?.label}</strong><Tag color={section!=='chrome'&&draft.enabled[section]===false?'default':'warning'}>{section!=='chrome'&&draft.enabled[section]===false?'Выключен':'Черновик'}</Tag></div>
      <div className="website-editor-fields">
        {['services','horses','trainers'].includes(section)&&<Alert className="website-linked-catalog" type="info" showIcon message="Данные из CRM" description={<span>Поля каталога редактируются в исходном разделе. Тумблер скрывает только блок сайта. <Link to={section==='trainers'?'/staff?role=TRAINER':'/'+section}>Открыть каталог <LinkOutlined/></Link></span>}/>}
        {editorFields.map(field=><WebsiteField key={field.key} field={field} value={draft.values[field.key]} onChange={value=>setField(field.key,value)} selectImage={selectImage} disabled={disabled}/>)}
        {section==='chrome'&&<Alert type="info" showIcon message="Юридические документы" description="Политика конфиденциальности и версия согласия защищены от случайного изменения. Их обновление согласуется отдельно."/>}
      </div>
      <div className="website-editor-footer"><small>{dirty?'Есть несохранённые изменения':'Черновик сохранён'}</small><Button type="primary" size="small" disabled={!dirty||disabled} onClick={()=>void save()} loading={busy}>Сохранить черновик</Button></div>
    </section>
    <WebsitePreview content={draft} openSaved={!dirty}/>
  </div>
  return <section className="website-page" aria-label="Управление сайтом">
    <input type="file" ref={uploadInput} hidden accept="image/jpeg,image/png,image/webp" aria-label="Загрузить изображение сайта" onChange={event=>{const file=event.target.files?.[0];event.target.value='';if(file)void upload(file)}}/>
    <header className="website-page-head"><div><h1>Управление сайтом</h1><p>club.horseclub68.ru · {data.published.version?('Версия '+data.published.version+' опубликована'):'Исходный сайт'}</p></div><div className="website-page-actions"><Tag color="success">Сайт опубликован</Tag><Button href="https://club.horseclub68.ru/" target="_blank" rel="noopener noreferrer">Открыть сайт ↗</Button><Button disabled={disabled||!dirty} onClick={()=>void save()}>Сохранить черновик</Button><Button type="primary" disabled={disabled||dirty||!unpublished} onClick={confirmPublish}>Опубликовать изменения</Button></div></header>
    {error&&<Alert type="error" showIcon message={error} action={<Button size="small" disabled={disabled} onClick={()=>modal.confirm({title:'Загрузить актуальный черновик?',content:'Несохранённые изменения в редакторе будут заменены последним сохранённым черновиком.',okText:'Обновить',cancelText:'Отмена',onOk:()=>load()})}>Обновить</Button>}/>}
    <WebsiteTabs activeKey={tab} onChange={setTab} tabBarExtraContent={<span className="website-draft-status"><Tag color={dirty||unpublished?'warning':'success'}>{dirty?'Не сохранено':unpublished?'Есть черновик':'Нет изменений'}</Tag><small>Рабочий сайт не меняется до публикации</small></span>} items={[
      {key:'structure',label:'Структура страницы',children:structure},
      {key:'media',label:'Медиатека',children:<section className="website-panel website-media-panel"><div className="website-panel-head"><strong>Изображения сайта</strong><Button icon={<UploadOutlined/>} disabled={disabled} loading={uploading} onClick={()=>uploadInput.current?.click()}>Загрузить фото</Button></div><div className="website-media-search"><Input aria-label="Поиск изображений" allowClear value={mediaQuery} onChange={e=>setMediaQuery(e.target.value)} placeholder="Найти по названию"/><small>Фото доступны для повторного использования в любых блоках. Удаление исторических изображений запрещено.</small></div>{mediaGrid(false)}</section>},
      {key:'seo',label:'SEO',children:<div className="website-seo-grid"><section className="website-panel"><div className="website-panel-head"><strong>Метаданные сайта</strong><Tag color="warning">Черновик</Tag></div><div className="website-editor-fields">{SITE_FIELDS.filter(f=>f.section==='seo').map(field=><WebsiteField key={field.key} field={field} value={draft.values[field.key]} onChange={value=>setField(field.key,value)} selectImage={selectImage} disabled={disabled}/>)}</div><div className="website-editor-footer"><small>Публикация изменяет HTML-метаданные сайта.</small><Button size="small" type="primary" disabled={!dirty||disabled} onClick={()=>void save()}>Сохранить черновик</Button></div></section><section className="website-panel website-seo-preview"><div className="website-panel-head"><strong>Предпросмотр поиска и соцсетей</strong></div><p className="website-seo-url">https://club.horseclub68.ru/</p><h3>{String(draft.values['seo.title'])}</h3><p>{String(draft.values['seo.description'])}</p><div className="website-og-preview"><img src={websiteImageUrl(String(draft.values['seo.ogImage']))} alt="Фото для соцсетей"/><strong>{String(draft.values['seo.ogTitle'])}</strong><p>{String(draft.values['seo.ogDescription'])}</p></div></section></div>},
      {key:'versions',label:'История версий',children:<div className="website-versions-grid"><section className="website-panel website-versions"><div className="website-panel-head"><strong>История публикаций</strong><small>{data.versions.length}</small></div>{data.versions.map(row=><div className="website-version-row" key={row.version}><div><strong>Версия {row.version}</strong> <Tag color={row.version===data.published.version?'success':'default'}>{row.version===data.published.version?'Опубликована':'Архив'}</Tag><small>{formatDate(row.publishedAt)}</small></div><Space wrap><Button size="small" disabled={disabled||versionPreview!==null} onClick={()=>void previewVersion(row.version)}>Предпросмотр</Button>{row.version!==data.published.version&&<Button size="small" disabled={disabled||dirty} onClick={()=>modal.confirm({title:`Восстановить версию ${row.version} в черновик?`,content:'Текущий сохранённый черновик будет заменён. Рабочий сайт не изменится до публикации.',okText:'Восстановить',cancelText:'Отмена',onOk:()=>restore(row.version)})}>Восстановить в черновик</Button>}</Space></div>)}</section><section className="website-panel website-publish-panel"><div className="website-panel-head"><strong>Публикация черновика</strong></div><div className="website-publish-body"><Tag color={unpublished?'warning':'success'}>{unpublished?'Есть изменения':'Нет изменений'}</Tag>{changed.length>0&&<ul>{changed.map(label=><li key={label}>{label}</li>)}</ul>}<p>Публикация атомарная. Система проверит обязательные поля, ссылки и наличие загруженных изображений. Предыдущая версия сохранится.</p>{dirty&&<Alert type="warning" message="Сначала сохраните черновик"/>}<Button type="primary" disabled={disabled||dirty||!unpublished} onClick={confirmPublish}>Опубликовать версию {data.published.version+1}</Button></div></section></div>},
    ]}/>
    <Modal title="Выбрать изображение" open={picker!==null} onCancel={()=>setPicker(null)} width={850} footer={<Button icon={<UploadOutlined/>} disabled={disabled} loading={uploading} onClick={()=>uploadInput.current?.click()}>Загрузить новое фото</Button>}>
      <Input aria-label="Поиск изображения" allowClear value={mediaQuery} onChange={e=>setMediaQuery(e.target.value)} placeholder="Найти по названию"/>{mediaGrid(true)}
      {error&&<Alert type="error" message={error}/>}
    </Modal>
    <Modal title={`Предпросмотр версии ${versionPreview??''}`} open={versionPreview!==null} onCancel={()=>{setHistoryPreview(null);setVersionPreview(null)}} destroyOnHidden width={1000} footer={null}>
      {historyPreview?<WebsitePreview content={historyPreview}/>:<Spin/>}
    </Modal>
  </section>
}
