import { Button, Input, Space } from 'antd'
import { ArrowDownOutlined, ArrowUpOutlined, DeleteOutlined, PlusOutlined, PictureOutlined } from '@ant-design/icons'
import type { SiteColumn, SiteField, SiteRow, SiteValue } from '../../../../backend/src/website/site-definition'
import { websiteImageUrl } from './websiteMedia'
type Props={field:SiteField;value:SiteValue;onChange:(value:SiteValue)=>void;selectImage:(onPick:(value:string)=>void)=>void;disabled:boolean}
function ScalarField({label,kind,value,onChange,disabled,selectImage}:{label:string;kind:SiteColumn['kind'];value:string;onChange:(value:string)=>void;disabled:boolean;selectImage:Props['selectImage']}) {
  return <div className="website-field">
    <label className="website-label">{label}</label>
    {kind==='image'&&<div className="website-image-field">
      {websiteImageUrl(value)?<img src={websiteImageUrl(value)} alt="Предпросмотр изображения" onError={e=>{e.currentTarget.style.visibility='hidden'}} key={value}/>:<span className="website-image-placeholder"><PictureOutlined/></span>}
      <Button size="small" disabled={disabled} onClick={()=>selectImage(onChange)}>Выбрать фото</Button>
    </div>}
    {kind==='textarea'?<Input.TextArea aria-label={label} autoSize={{minRows:2,maxRows:6}} maxLength={3000} value={value} onChange={e=>onChange(e.target.value)} disabled={disabled}/>
      :<Input aria-label={label} maxLength={kind==='url'||kind==='image'?2048:300} value={value} onChange={e=>onChange(e.target.value)} disabled={disabled} placeholder={kind==='url'?'https://…':undefined}/>}
  </div>
}
export function WebsiteField({field,value,onChange,disabled,selectImage}:Props) {
  if(field.kind!=='list')return <ScalarField label={field.label} kind={field.kind} value={typeof value==='string'?value:''} onChange={onChange} disabled={disabled} selectImage={selectImage}/>
  const rows=Array.isArray(value)?value:[]
  const columns=field.columns??[]
  const move=(index:number,delta:number)=>{
    const next=[...rows];[next[index],next[index+delta]]=[next[index+delta],next[index]];onChange(next)
  }
  const change=(index:number,key:string,value:string)=>onChange(rows.map((row,i)=>i===index?{...row,[key]:value}:row))
  const add=()=>onChange([...rows,Object.fromEntries(columns.map(c=>[c.key,''])) as SiteRow])
  const compact=columns.length===1&&columns[0].kind!=='image'&&columns[0].kind!=='textarea'
  return <fieldset className="website-field website-list-field">
    <legend>{field.label} <span className="website-count">{rows.length}</span></legend>
    {rows.map((row,index)=><div className={`website-list-item${compact?' website-list-compact':''}`} key={index}>
      <div className="website-list-item-head"><span>{index+1}.</span><Space size={2}>
        <Button size="small" type="text" icon={<ArrowUpOutlined/>} aria-label={`Поднять ${field.label} ${index+1}`} disabled={disabled||index===0} onClick={()=>move(index,-1)}/>
        <Button size="small" type="text" icon={<ArrowDownOutlined/>} aria-label={`Опустить ${field.label} ${index+1}`} disabled={disabled||index===rows.length-1} onClick={()=>move(index,1)}/>
        <Button size="small" type="text" danger icon={<DeleteOutlined/>} aria-label={`Удалить ${field.label} ${index+1}`} disabled={disabled||rows.length<=(field.minRows??0)} onClick={()=>onChange(rows.filter((_,i)=>i!==index))}/>
      </Space></div>
      <div className="website-list-item-fields">{columns.map(column=><ScalarField key={column.key} label={`${column.label} · ${index+1}`} kind={column.kind} value={row[column.key]??''} onChange={value=>change(index,column.key,value)} disabled={disabled} selectImage={selectImage}/>)}</div>
    </div>)}
    <Button size="small" icon={<PlusOutlined/>} disabled={disabled||rows.length>=(field.maxRows??24)} onClick={add}>Добавить элемент</Button>
  </fieldset>
}
