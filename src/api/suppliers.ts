import useSWR from 'swr'
import { request } from './client'
import { userKey } from '../session'

// 거래처 API (백엔드 app/routers/suppliers.py). 이 API만 필드를 camelCase로 주고받는다.
// - GET /suppliers: 내 매장 거래처 배열 (매장 사용자 누구나)
// - POST /suppliers, PATCH /suppliers/{id}: 저장된 객체 (사장님만, 아니면 403)
// - DELETE /suppliers/{id}: 204 (사장님만)
// name 말고는 비어 있으면 서버가 null로 저장해 돌려준다. 폼에서 비운 칸은 ""로 보낸다.
// (이슈 #49에서 목데이터로 되돌렸던 것을 백엔드 /suppliers 추가 뒤 다시 연결, 2026-12-02)

export type SupplierInput = {
  name: string
  category: string
  deliveryDays: string
  orderCutoff: string
  since: string
}
export type Supplier = {
  id: number
  name: string
  category: string | null
  deliveryDays: string | null
  orderCutoff: string | null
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
