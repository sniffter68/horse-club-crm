import { useState } from 'react'
import { Modal } from 'antd'
import { VetPrint } from '../stable/vet-print'
import { vetPrintTitles } from '../stable/vet-record-types'
import type { StallPrintLayout } from '../stable/vet-print-settings'
import type { MapStall } from './mapTypes'

type StallSignSource = { stall: MapStall; horseId?: never } | { stall?: never; horseId: string }

export function StallSign({ stall, horseId, onClose }: StallSignSource & { onClose: () => void }) {
  const [layout, setLayout] = useState<StallPrintLayout>(stall ? 'detailed' : 'club')
  return <Modal open title={vetPrintTitles.stall} width={1100} onCancel={onClose} footer={null}>
    <VetPrint kind="stall" horseId={stall?.horseId ?? horseId} stall={stall}
      stallLayout={layout} onStallLayoutChange={setLayout} />
  </Modal>
}
