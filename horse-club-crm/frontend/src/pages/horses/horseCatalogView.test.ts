import { describe, expect, it } from 'vitest'
import type { Horse } from '../catalogs/types'
import { horseCategory, workloadDisplay } from './horseCatalogView'
import type { DailyHorseWorkload } from '../schedule/types'

const horse={id:'h',name:'Валдай',status:'active',isUnavailable:false,maxDailyMinutes:240,minRestMinutes:15} as Horse
const load:DailyHorseWorkload={horseId:'h',horseName:'Валдай',currentWorkloadMinutes:90,maxDailyWorkloadMinutes:240,status:'AVAILABLE'}
describe('horse catalog workload',()=>{
  it('uses the server workload and does not infer a zero for missing or invalid values',()=>{
    expect(workloadDisplay(horse,load)).toMatchObject({remaining:150,percent:37.5,limit:240,rest:15})
    expect(workloadDisplay(horse,undefined).remaining).toBeUndefined()
    expect(workloadDisplay(horse,{...load,currentWorkloadMinutes:NaN}).row).toBeUndefined()
  })
  it('does not present a reserve for resting, unavailable, treatment or archived horses',()=>{
    for(const row of [{...horse,status:'rest'},{...horse,healthStatus:'TREATMENT'},{...horse,deletedAt:'2026-01-01'}] as Horse[]){
      expect(workloadDisplay(row,load).remaining).toBeUndefined()
    }
    expect(workloadDisplay(horse,{...load,status:'UNAVAILABLE'}).remaining).toBeUndefined()
    expect(horseCategory({...horse,healthStatus:'QUARANTINE'})).toBe('health')
  })
  it('clamps a bar without hiding overloaded minutes',()=>{
    expect(workloadDisplay(horse,{...load,currentWorkloadMinutes:300,status:'OVERLOADED'})).toMatchObject({remaining:0,percent:100})
  })
})
