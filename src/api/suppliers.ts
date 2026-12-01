import useSWR from 'swr'
import { SUPPLIERS } from '../mocks/sample'
import { userKey } from '../session'

// 거래처 화면은 PRD 5절·mvp-scope.md 밖의 시연용 화면이고, 서버에 /suppliers가 없다
// (결정: 2026-12-01, 김가은 — 이슈 #49). 서버를 만들지는 다음 회의에서 다시 정하고,
// 그때까지는 목데이터를 메모리 저장소로 써서 조회·추가·수정·삭제가 새로고침 전까지
// 동작하게 한다. 서버 호출은 하지 않는다.

export type Supplier = {
  id: string | number
  name: string
  category: string
  deliveryDays: string
  orderCutoff: string
  since: string
}
export type SupplierInput = Omit<Supplier, 'id'>
export const supplierKey = () => ['suppliers', userKey()]

let store: Supplier[] = SUPPLIERS.map((supplier) => ({ ...supplier }))
let nextId = store.length + 1

export function useSuppliers() {
  return useSWR(supplierKey(), () => Promise.resolve(store), {
    revalidateOnMount: true,
  })
}

export function saveSupplier(id: Supplier['id'] | null, input: SupplierInput) {
  if (id === null) {
    const created: Supplier = { id: `local-${nextId++}`, ...input }
    store = [...store, created]
    return Promise.resolve(created)
  }
  store = store.map((item) =>
    String(item.id) === String(id) ? { ...item, ...input } : item,
  )
  const updated = store.find((item) => String(item.id) === String(id))
  if (!updated) return Promise.reject(new Error('거래처를 찾을 수 없어요'))
  return Promise.resolve(updated)
}

export function deleteSupplier(id: Supplier['id']) {
  store = store.filter((item) => String(item.id) !== String(id))
  return Promise.resolve()
}
