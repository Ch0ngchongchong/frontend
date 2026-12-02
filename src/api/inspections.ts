import useSWR from 'swr'
import { request, requestBlob } from './client'
import { userKey } from '../session'

export type InspectionLine = {
  id: number
  line_no: number
  read: {
    name: string
    quantity: number | null
    unit: string | null
    unit_price: number | null
    amount: number | null
  }
  candidates: { product_id: number; score: number; reason: string }[]
  product_id: number | null
  quantity: number | null
  unit: string | null
  base_quantity: number | null
  order_quantity: number | null
  match_status: string
  // 판독이 확신하지 못한 읽은 값 필드 이름 (`quantity`, `unit_price` 등). 서버가 아직 보내지 않는다.
  uncertain_fields?: string[]
}
export type Inspection = {
  id: number
  purchase_order_id: number
  status: string
  ai_draft: boolean
  exception_reason: string | null
  reject_reason: string | null
  document: {
    id: number
    filename: string
    content_type: string
    uploaded_at: string
    read_error: string | null
  } | null
  lines: InspectionLine[]
  missing_order_lines: { product_id: number; order_quantity: number }[]
  check_count: number
  all_match: boolean
  // 지금 값으로 확정하면 반영될 금액(원, 기준 단위 수량 × 단가의 합)
  final_amount?: number
  // final_amount가 발주의 금액 한도(amount_alert_threshold)를 넘으면 true → 예외 건 (R7).
  // 이 필드를 아직 보내지 않는 서버도 있어 선택으로 둔다
  amount_over_limit?: boolean
}
export type InventoryItem = {
  product_id: number
  product_code: string
  name: string | null
  base_unit: string | null
  quantity: number
}

export function useInspections() {
  return useSWR(
    ['inspections', userKey()],
    () => request<Inspection[]>('/inspections'),
    {
      revalidateOnMount: true,
      refreshInterval: (data) =>
        data?.some((item) => item.status === '판독 중') ? 1500 : 0,
    },
  )
}

export function useInspection(id: number | null) {
  return useSWR(
    id === null ? null : ['inspection', userKey(), id],
    () => request<Inspection>(`/inspections/${id}`),
    {
      revalidateOnMount: true,
      refreshInterval: (data) => (data?.status === '판독 중' ? 1500 : 0),
    },
  )
}

export function useInventory() {
  return useSWR(
    ['inventory', userKey()],
    () => request<InventoryItem[]>('/inventory'),
    { revalidateOnMount: true },
  )
}

// 판독 결과에 없는 줄 추가 (US-04, `직원 확인 대기`에서만, 담당 직원만).
// 서버는 등록된 상품만 받는다: 상품·수량(1 이상) 필수, 단위를 비우면 상품의 기준 단위.
// 성공하면 갱신된 검수 건 전체를 돌려받고, 이력에 `직원이 추가한 줄`이 남는다.
export type InspectionLineInput = {
  product_id: number
  quantity: number
  unit: string | null
}

// 서버는 줄이 판독에서 왔는지 직원이 추가했는지 따로 보내지 않는다. 직원이 추가한 줄은
// 판독 값이 상품 이름 말고 모두 비어 있으므로 그것으로 가린다 (판독이 이름 말고 아무것도
// 못 읽은 줄도 여기에 걸리지만, 확정 가능 여부는 어차피 서버 check_count가 정한다).
export function isStaffAddedLine(line: InspectionLine) {
  const { quantity, unit, unit_price, amount } = line.read
  return (
    quantity === null && unit === null && unit_price === null && amount === null
  )
}

export function addInspectionLine(id: number, input: InspectionLineInput) {
  return request<Inspection>(`/inspections/${id}/lines`, {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

// 예외 건 목록 (US-06). 새 엔드포인트가 아니라 기존 목록 조회를 상태로 거른다.
export function useExceptionInspections() {
  return useSWR(['inspections', userKey(), '사장 승인 대기'], () =>
    request<Inspection[]>('/inspections?status=사장 승인 대기'),
  )
}

// 사장 승인·반려와 그 밖의 상태 전이 (US-06, docs/api/US-06-07-inspections.md)
export function approveInspection(id: number) {
  return request<Inspection>(`/inspections/${id}/approve`, { method: 'POST' })
}

export function rejectInspection(id: number, reason: string) {
  return request<Inspection>(`/inspections/${id}/reject`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  })
}

// 직원 확정. 발주와 다른 건(all_match가 false)은 서버가 예외 사유를 필수로 받는다.
export function confirmInspection(id: number, reason: string | null) {
  return request<Inspection>(`/inspections/${id}/confirm`, {
    method: 'POST',
    body: reason === null ? undefined : JSON.stringify({ reason }),
  })
}

// 사장 처리 전 직원 확정 취소 (`사장 승인 대기` → `직원 확인 대기`). 서버가 직원 계정만 허용한다.
export function cancelConfirmation(id: number) {
  return request<Inspection>(`/inspections/${id}/cancel-confirmation`, {
    method: 'POST',
  })
}

// 반려 건 재검수 시작 (`반려` → `직원 확인 대기`). 서버가 직원 계정만 허용한다.
export function reinspect(id: number) {
  return request<Inspection>(`/inspections/${id}/reinspect`, {
    method: 'POST',
  })
}

// 예외 사진 (US-04·US-06). 업로드는 `직원 확인 대기`에서만 되고, 목록·원본은 언제든 조회할 수 있다.
export type ExceptionPhoto = {
  id: number
  filename: string
  content_type: string
  uploaded_at: string
}

export const EXCEPTION_PHOTO_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  heic: 'image/heic',
}
export const EXCEPTION_PHOTO_MAX_BYTES = 10 * 1024 * 1024

export function useExceptionPhotos(id: number | null) {
  return useSWR(id === null ? null : ['exception-photos', userKey(), id], () =>
    request<ExceptionPhoto[]>(`/inspections/${id}/exception-photos`),
  )
}

export function uploadExceptionPhoto(id: number, file: File) {
  const body = new FormData()
  body.append('file', file)
  return request<Omit<ExceptionPhoto, 'uploaded_at'>>(
    `/inspections/${id}/exception-photos`,
    { method: 'POST', body },
  )
}

export function fetchExceptionPhoto(id: number, photoId: number) {
  return requestBlob(`/inspections/${id}/exception-photos/${photoId}`)
}

// 반려 건 검수 종료 (사장님)
export function closeInspection(id: number) {
  return request<Inspection>(`/inspections/${id}/close`, { method: 'POST' })
}

// 변경 이력 (US-07, 사장님만). 시간순 배열로 온다. 값은 JSON 객체(없으면 null)다.
// kind와 값 모양 (백엔드 app/routers/inspections.py·app/services/reading.py):
// - `판독 원본`: new { line_no, name, quantity, unit, unit_price, amount } — 판독 줄마다 한 건
// - `직원 수정`: old/new { line_id, <칸>: 값 } — 줄의 한 칸이 바뀔 때마다 한 건
// - `직원이 추가한 줄`: new { line_id, line_no, product_id, quantity, unit }
// - `합계 확인`, `예외 사진 추가`: 값 모양이 정해져 있지 않아 그대로 보여 준다
// - `직원 확정`: old { status }, new { status, reason }
// - `재고 반영`: new { product_id, quantity } — 상품마다 한 건
// - `approve`·`reject`·`cancel-confirmation`·`reinspect`·`close`: old { status }, new { status, reason }
export type HistoryValue = Record<string, unknown> | null
export type HistoryEntryRaw = {
  id: number
  changed_by: number | null
  changed_at: string
  kind: string
  old_value: HistoryValue
  new_value: HistoryValue
}

export function useInspectionHistory(id: number | null) {
  return useSWR(id === null ? null : ['inspection-history', userKey(), id], () =>
    request<HistoryEntryRaw[]>(`/inspections/${id}/history`),
  )
}

// 판독 정확도 (US-07 인수 조건, 사장님만). 서버가 판독 원본값과 지금 값을 비교해 계산한다.
// 비율은 0~1이고, 줄이 없으면 null이다.
export type InspectionMetrics = {
  line_count: number
  field_accuracy: Record<'품목' | '수량' | '단위' | '단가' | '금액', number | null>
  corrected_line_ratio: number | null
  added_line_ratio: number | null
  upload_to_confirm_seconds: number | null
}

export function useInspectionMetrics(id: number | null) {
  return useSWR(id === null ? null : ['inspection-metrics', userKey(), id], () =>
    request<InspectionMetrics>(`/inspections/${id}/metrics`),
  )
}

// 판독 로그: 토큰·비용·처리 시간 (US-03, US-07)
export type ReadingLogRaw = {
  id: number
  document_id: number
  input_tokens: number | null
  output_tokens: number | null
  cost: number | null
  elapsed_seconds: number
  outcome: string
}

export function useReadingLogs(id: number | null) {
  return useSWR(id === null ? null : ['reading-logs', userKey(), id], () =>
    request<ReadingLogRaw[]>(`/inspections/${id}/reading-logs`),
  )
}
