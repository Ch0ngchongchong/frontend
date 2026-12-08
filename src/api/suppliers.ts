import useSWR from 'swr'
import { request } from './client'
import { userKey } from '../session'

// 거래처 API (백엔드 app/routers/suppliers.py). 이 API만 필드를 camelCase로 주고받는다.
// - GET /suppliers: 내 매장 거래처 배열 (매장 사용자 누구나)
// - POST /suppliers, PATCH /suppliers/{id}: 저장된 객체 (사장님만, 아니면 403)
// - DELETE /suppliers/{id}: 204 (사장님만)
// name 말고는 비어 있으면 서버가 null로 저장해 돌려준다. 폼에서 비운 칸은 ""로 보낸다.
// (이슈 #49에서 목데이터로 되돌렸던 것을 백엔드 /suppliers 추가 뒤 다시 연결, 2026-12-02)
// 배송 요일·주문 마감은 2026-12-08 PM 결정으로 자유 문자열에서 요일·시각으로 구조화됨
// (chongchongchongchong#65). 요일은 ISO 번호(1=월 ~ 7=일)를 쓴다.

export const WEEKDAYS = [
  { value: 1, label: '월' },
  { value: 2, label: '화' },
  { value: 3, label: '수' },
  { value: 4, label: '목' },
  { value: 5, label: '금' },
  { value: 6, label: '토' },
  { value: 7, label: '일' },
] as const

const WEEKDAY_LABELS: Record<number, string> = Object.fromEntries(
  WEEKDAYS.map((day) => [day.value, day.label]),
)

export function formatDeliveryWeekdays(weekdays: number[] | null | undefined) {
  if (!weekdays || weekdays.length === 0) return ''
  return weekdays.map((day) => WEEKDAY_LABELS[day] ?? '?').join('·')
}

export function formatOrderCutoff(
  weekday: number | null | undefined,
  time: string | null | undefined,
) {
  const weekdayLabel = weekday != null ? `${WEEKDAY_LABELS[weekday] ?? '?'}요일` : ''
  return [weekdayLabel, time].filter(Boolean).join(' ')
}

export type SupplierInput = {
  name: string
  category: string
  deliveryWeekdays: number[]
  orderCutoffWeekday: number | null
  orderCutoffTime: string
  since: string
}
export type Supplier = {
  id: number
  name: string
  category: string | null
  deliveryWeekdays: number[] | null
  orderCutoffWeekday: number | null
  orderCutoffTime: string | null
  since: string | null
}
export const supplierKey = () => ['suppliers', userKey()]

export function useSuppliers() {
  return useSWR(supplierKey(), () => request<Supplier[]>('/suppliers'), {
    revalidateOnMount: true,
  })
}

export function saveSupplier(id: Supplier['id'] | null, input: SupplierInput) {
  return request<Supplier>(id === null ? '/suppliers' : `/suppliers/${id}`, {
    method: id === null ? 'POST' : 'PATCH',
    body: JSON.stringify(input),
  })
}

export function deleteSupplier(id: Supplier['id']) {
  return request<void>(`/suppliers/${id}`, { method: 'DELETE' })
}
