import { Modal } from 'antd'
import { VetPrint } from '../stable/vet-print'
import { vetPrintTitles } from '../stable/vet-record-types'
import type { MapStall } from './mapTypes'

export function StallSign({ stall, onClose }: { stall: MapStall; onClose: () => void }) {
  return <Modal open title={vetPrintTitles.stall} width={1100} onCancel={onClose} footer={null}>
    <VetPrint kind="stall" horseId={stall.horseId} stall={stall} />
  </Modal>
}
