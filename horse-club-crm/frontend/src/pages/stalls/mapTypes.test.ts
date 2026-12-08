import { describe, expect, it } from 'vitest'
import { feedingRows, serializeFeedingNotes } from './mapTypes'
describe('stall sign feeding', () => {
  it('keeps meals, multiline instructions, hay and supplements', () => {
    const result = feedingRows('Особый рацион\nУтро: овёс 1 кг\nзамочить\nДень: 0.5 кг\nВечер: 1 кг\nСено: 8 кг\nПодкормки: соль')
    expect(result.rows.map(row => row.value)).toEqual(['овёс 1 кг\nзамочить', '0.5 кг', '1 кг', 'Сено: 8 кг\nПодкормки: соль'])
    expect(result.rest).toBe('Особый рацион')
  })
  it('preserves unstructured rations and represents missing data', () => {
    expect(feedingRows('Только сено').rest).toBe('Только сено')
    expect(feedingRows(null).rows.every(row => !row.value)).toBe(true)
    expect(feedingRows('Утро:\nДень:\nВечер:\nСено, подкормки и особенности:').rows.every(row => !row.value)).toBe(true)
  })
  it('uses the meal order for exactly three numeric rows and leaves mixed text as notes', () => {
    expect(feedingRows('1\r\n\r\n1,5\r\n0').rows.map(row => row.value)).toEqual(['1', '1,5', '0', ''])
    expect(feedingRows('1\nсено\n1').rest).toBe('1\nсено\n1')
    expect(feedingRows('1\n2').rest).toBe('1\n2')
  })
  it('round-trips optional notes, decimal amounts and legacy meal text', () => {
    const notes = 'Сено: 8 кг\nУжин: записать отдельно'
    const encoded = serializeFeedingNotes(['1.5', '', 'овёс\nзамочить'], notes)
    expect(feedingRows(encoded).rows.map(row => row.value)).toEqual(['1,5', '', 'овёс\nзамочить', notes])
    expect(serializeFeedingNotes(['', ' ', ''], ' ')).toBeNull()
  })
})
