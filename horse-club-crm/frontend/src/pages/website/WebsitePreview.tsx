import { useEffect, useRef, useState } from 'react'
import { Button, Segmented } from 'antd'
import { DesktopOutlined, MobileOutlined } from '@ant-design/icons'
import type { SiteContent } from '../../../../backend/src/website/site-definition'
export function WebsitePreview({content, openSaved=false}:{content:SiteContent;openSaved?:boolean}) {
  const iframe=useRef<HTMLIFrameElement>(null)
  const stage=useRef<HTMLDivElement>(null)
  const [device,setDevice]=useState<'desktop'|'mobile'>('desktop')
  const [width,setWidth]=useState(440)
  const [ready,setReady]=useState(false)
  const current=useRef(content)
  const send=()=>iframe.current?.contentWindow?.postMessage({type:'website-preview-content',content:current.current},window.location.origin)
  useEffect(()=>{
    const listener=(e:MessageEvent)=>{
      if(e.origin===window.location.origin&&e.source===iframe.current?.contentWindow&&e.data?.type==='website-preview-ready') {
        setReady(true);iframe.current?.contentWindow?.postMessage({type:'website-preview-content',content:current.current},window.location.origin)
      }
    }
    window.addEventListener('message',listener)
    return()=>window.removeEventListener('message',listener)
  },[])
  useEffect(()=>{current.current=content;iframe.current?.contentWindow?.postMessage({type:'website-preview-content',content},window.location.origin)},[content])
  useEffect(()=>{
    const el=stage.current;if(!el)return
    const observer=new ResizeObserver(([entry])=>setWidth(Math.max(100,entry.contentRect.width-20)))
    observer.observe(el);return()=>observer.disconnect()
  },[])
  const viewport=device==='desktop'?1280:390, height=device==='desktop'?1200:844
  const scale=Math.min(1,width/viewport)
  return <section className="website-panel website-preview">
    <div className="website-panel-head"><strong>Предпросмотр черновика</strong><small>Без публикации</small></div>
    <div className="website-preview-tools">
      <Segmented size="small" value={device} onChange={value=>setDevice(value as 'desktop'|'mobile')} options={[{value:'desktop',label:'ПК',icon:<DesktopOutlined/>},{value:'mobile',label:'Телефон',icon:<MobileOutlined/>}]} aria-label="Устройство предпросмотра"/>
      {openSaved&&<Button size="small" href="/site-preview/" target="_blank" rel="noopener noreferrer">Открыть полностью ↗</Button>}
    </div>
    <div className="website-preview-stage" ref={stage}>
      <div className="website-preview-browser" style={{width:viewport*scale,height:height*scale+28}}>
        <div className="website-preview-address">club.horseclub68.ru · черновик</div>
        <div style={{width:viewport*scale,height:height*scale,overflow:'hidden'}}>
          <iframe ref={iframe} title="Предпросмотр сайта" src="/site-preview/" sandbox="allow-scripts allow-same-origin" onLoad={send}
            style={{width:viewport,height,border:0,transform:`scale(${scale})`,transformOrigin:'top left',display:'block'}}/>
        </div>
      </div>
    </div>
    <p className="website-preview-note">{ready?'Настоящие компоненты сайта. В предпросмотре реальные заявки не отправляются.':'Загружается предпросмотр сайта…'}</p>
  </section>
}
