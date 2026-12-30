import { useId, useRef, type ReactNode } from 'react'
interface TabItem {key:string;label:string;children:ReactNode}
export function WebsiteTabs({activeKey,onChange,items,tabBarExtraContent}:{activeKey:string;onChange:(key:string)=>void;items:TabItem[];tabBarExtraContent?:ReactNode}){
 const namespace=useId()
 const refs=useRef<Array<HTMLButtonElement|null>>([])
 const selected=items.find(item=>item.key===activeKey)
 return <>
  <div className="website-tabs-head"><div className="website-tabs" role="tablist" aria-label="Разделы управления сайтом">
    {items.map((item,index)=><button type="button" ref={el=>{refs.current[index]=el}} key={item.key} role="tab" id={namespace+item.key} aria-controls={namespace+'-panel-'+item.key} tabIndex={activeKey===item.key?0:-1} aria-selected={activeKey===item.key} onClick={()=>onChange(item.key)} onKeyDown={event=>{
      let target=index
      if(event.key==='ArrowRight')target=(index+1)%items.length
      else if(event.key==='ArrowLeft')target=(index+items.length-1)%items.length
      else if(event.key==='Home')target=0
      else if(event.key==='End')target=items.length-1
      else return
      event.preventDefault();onChange(items[target].key);refs.current[target]?.focus()
    }}>{item.label}</button>)}
  </div>{tabBarExtraContent}</div>
  {selected&&<div role="tabpanel" aria-labelledby={namespace+selected.key} id={namespace+'-panel-'+selected.key}>{selected.children}</div>}
 </>
}
