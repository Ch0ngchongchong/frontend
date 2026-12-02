import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CardHead, Icon, PageHeader, Pill } from '../components/ui.tsx'
import {
  useInspections,
  useInspectionHistory,
  useInspectionMetrics,
  useReadingLogs,
  type HistoryEntryRaw,
  type HistoryValue,
  type InspectionMetrics,
} from '../api/inspections'
import { useProducts } from '../api/workspace'
import type { Product } from '../api/products'

// 변경 이력 (사장님) 화면 (PRD 5절 / US-07 / F-07)
// 입고 검수 건별 변경자·시각·이전 값·새 값을 시간순으로 보여 준다. 조회만, 수정·삭제 불가

// 서버 kind를 화면 말로 (kind와 값 모양은 api/inspections.ts)
const KIND_LABELS: Record<string, string> = {
  '판독 원본': '판독',
  '직원 수정': '줄 수정',
  '직원 확정': '확정',
  approve: '사장 승인',
  reject: '반려',
  'cancel-confirmation': '확정 취소',
  reinspect: '재검수 시작',
  close: '검수 종료',
}

// 상태가 바뀌는 이력: old { status }, new { status, reason }
const STATUS_KINDS = new Set([
  '직원 확정',
  'approve',
  'reject',
  'cancel-confirmation',
  'reinspect',
  'close',
])

const LINE_FIELD_LABELS: Record<string, string> = {
  product_id: '품목',
  quantity: '수량',
  unit: '단위',
  unit_price: '단가',
  amount: '금액',
  damaged: '파손',
  checked: '확인',
  manual_base_quantity: '기준 수량',
}

// 직원이 고친 줄 비율 목표 (topic-selection 4-4 ③)
const FIXED_LINE_TARGET = 0.1

function errorMessage(error: unknown) {
  return error instanceof Error
    ? error.message
    : '불러오지 못했어요. 다시 시도해 주세요.'
}

function formatAt(iso: string) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getMonth() + 1}월 ${date.getDate()}일 ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function showValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '-'
  if (typeof value === 'boolean') return value ? '예' : '아니요'
  if (typeof value === 'object')
    return (
      Object.entries(value as Record<string, unknown>)
        .filter(([, item]) => item !== null && item !== undefined)
        .map(([key, item]) => `${key} ${showValue(item)}`)
        .join(' · ') || '-'
    )
  return String(value)
}

function productLabel(products: Product[], value: unknown) {
  if (value === null || value === undefined) return '-'
  const product = products.find((item) => item.id === Number(value))
  return product
    ? `${product.product_code} · ${product.name ?? '이름 없음'}`
    : `상품 #${String(value)}`
}

function quantityLabel(value: HistoryValue) {
  const unit = value?.unit ? ` ${String(value.unit)}` : ''
  return `수량 ${showValue(value?.quantity)}${unit}`
}

function toTimelineEntry(
  entry: HistoryEntryRaw,
  products: Product[],
  // 줄 id → 줄 번호 (`직원 수정` 이력은 줄 id만 남긴다)
  lineNos: Map<number, number>,
) {
  const base = {
    at: formatAt(entry.changed_at),
    by: entry.changed_by === null ? '시스템' : `사용자 #${entry.changed_by}`,
    kind: KIND_LABELS[entry.kind] ?? entry.kind,
  }
  const old = entry.old_value
  const next = entry.new_value
  const lineName = (lineId: unknown) => {
    const no = lineNos.get(Number(lineId))
    return no === undefined ? `줄 #${String(lineId)}` : `${no}행`
  }

  if (entry.kind === '판독 원본') {
    return {
      ...base,
      field: `${showValue(next?.line_no)}행`,
      oldValue: '-',
      newValue: `${showValue(next?.name)} · ${quantityLabel(next)}`,
    }
  }
  if (entry.kind === '직원이 추가한 줄') {
    return {
      ...base,
      field: `${showValue(next?.line_no)}행`,
      oldValue: '-',
      newValue: `${productLabel(products, next?.product_id)} · ${quantityLabel(next)}`,
    }
  }
  if (entry.kind === '직원 수정') {
    const values = next ?? old ?? {}
    const name = Object.keys(values).find((key) => key !== 'line_id') ?? ''
    const isProduct = name === 'product_id'
    return {
      ...base,
      field: `${lineName(values.line_id)} ${LINE_FIELD_LABELS[name] ?? name}`,
      oldValue: isProduct
        ? productLabel(products, old?.[name])
        : showValue(old?.[name]),
      newValue: isProduct
        ? productLabel(products, next?.[name])
        : showValue(next?.[name]),
    }
  }
  if (entry.kind === '재고 반영') {
    return {
      ...base,
      field: `${productLabel(products, next?.product_id)} 재고`,
      oldValue: '-',
      newValue: `+${showValue(next?.quantity)}`,
    }
  }
  if (STATUS_KINDS.has(entry.kind)) {
    const reason = next?.reason ? ` (사유: ${String(next.reason)})` : ''
    return {
      ...base,
      field: '상태',
      oldValue: showValue(old?.status),
      newValue: `${showValue(next?.status)}${reason}`,
    }
  }
  return {
    ...base,
    field: base.kind,
    oldValue: showValue(old),
    newValue: showValue(next),
  }
}

const percent = (ratio: number) => Math.round(ratio * 100)
const percentText = (ratio: number | null) =>
  ratio === null ? '—' : String(percent(ratio))

function formatDuration(seconds: number) {
  const total = Math.round(seconds)
  if (total < 60) return [[total, '초']] as const
  if (total < 3600)
    return [
      [Math.floor(total / 60), '분'],
      [total % 60, '초'],
    ] as const
  return [
    [Math.floor(total / 3600), '시간'],
    [Math.floor((total % 3600) / 60), '분'],
  ] as const
}

const ACCURACY_FIELDS = ['품목', '수량', '단위', '단가', '금액'] as const

// 판독 정확도 (US-07 인수 조건). 서버 `/inspections/{id}/metrics`가 계산한 값을 보여 준다
function AccuracySection({
  inspectionId,
  metrics,
  error,
}: {
  inspectionId: number
  metrics: InspectionMetrics | undefined
  error: unknown
}) {
  const head = (note?: string, right?: ReactNode) => (
    <CardHead
      id="accuracy-title"
      icon={<Icon name="review" />}
      title={`검수 #${inspectionId} 판독 정확도`}
      note={note}
      right={right}
    />
  )
  if (error || !metrics || metrics.line_count === 0) {
    return (
      <section className="card" aria-labelledby="accuracy-title">
        {head()}
        {error ? (
          <p className="field-error" role="alert">
            {errorMessage(error)}
          </p>
        ) : (
          <div className="empty-state">
            <p>
              {metrics
                ? '판독된 줄이 없어 정확도를 계산할 수 없어요'
                : '정확도를 불러오는 중이에요'}
            </p>
          </div>
        )}
      </section>
    )
  }

  const lineCount = metrics.line_count
  const corrected = metrics.corrected_line_ratio
  const added = metrics.added_line_ratio
  const overTarget = corrected !== null && corrected > FIXED_LINE_TARGET
  const seconds = metrics.upload_to_confirm_seconds
  return (
    <>
      <section className="card" aria-labelledby="accuracy-title">
        {head(
          seconds === null
            ? '직원이 아직 확정하지 않아 값이 바뀔 수 있어요'
            : '판독 원본값과 직원이 확인한 값을 칸별로 비교했어요',
          <span className="chip">{lineCount}줄</span>,
        )}
        <ul className="accuracy-fields">
          {ACCURACY_FIELDS.map((label) => {
            const ratio = metrics.field_accuracy[label]
            return (
              <li key={label} className="accuracy-field">
                <span className="accuracy-field-label">{label}</span>
                <div
                  className="bar-meter"
                  role="img"
                  aria-label={`${label} 정확도 ${percentText(ratio)}%`}
                >
                  <span style={{ width: `${(ratio ?? 0) * 100}%` }} />
                </div>
                <span className="accuracy-field-value">
                  {percentText(ratio)}%
                </span>
                <span className="accuracy-field-sub">
                  {ratio === null
                    ? '계산할 수 없어요'
                    : `${lineCount}줄 중 ${Math.round(ratio * lineCount)}줄 그대로`}
                </span>
              </li>
            )
          })}
        </ul>
      </section>

      <section className="stats" aria-label="판독 품질">
        <article className="card stat">
          <div className="stat-top">
            <span>직원이 고친 줄</span>
            <span className="stat-icon">
              <Icon name="draft" size={18} />
            </span>
          </div>
          <p className="stat-value">
            {percentText(corrected)}
            <small>%</small>
          </p>
          <p className={`stat-sub${overTarget ? ' is-warning' : ''}`}>
            {corrected !== null &&
              `${lineCount}줄 중 ${Math.round(corrected * lineCount)}줄 · `}
            목표 {percent(FIXED_LINE_TARGET)}% 이하
            {overTarget && ' (넘었어요)'}
          </p>
        </article>
        <article className="card stat">
          <div className="stat-top">
            <span>행 누락률</span>
            <span className="stat-icon">
              <Icon name="plus" size={18} />
            </span>
          </div>
          <p className="stat-value">
            {percentText(added)}
            <small>%</small>
          </p>
          <p className="stat-sub">
            {added === null
              ? '계산할 수 없어요'
              : `${lineCount}줄 중 직원 추가 ${Math.round(added * lineCount)}줄`}
          </p>
        </article>
        <article className="card stat">
          <div className="stat-top">
            <span>업로드부터 확정까지</span>
            <span className="stat-icon">
              <Icon name="clock" size={18} />
            </span>
          </div>
          <p className="stat-value">
            {seconds === null
              ? '—'
              : formatDuration(seconds).map(([n, unit]) => (
                  <span key={unit}>
                    {n}
                    <small>{unit}</small>{' '}
                  </span>
                ))}
          </p>
          <p className="stat-sub">
            {seconds === null
              ? '아직 직원이 확정하지 않았어요'
              : '명세서를 올린 때부터 마지막 확정까지'}
          </p>
        </article>
      </section>
    </>
  )
}

function ChangeHistory() {
  const { data: inspectionData, error: listError } = useInspections()
  const { data: productData } = useProducts()
  const products: Product[] = productData ?? []
  const ids = useMemo(
    () =>
      [...(inspectionData ?? [])].map((item) => item.id).sort((a, b) => b - a),
    [inspectionData],
  )

  const [pickedId, setPickedId] = useState<number | null>(null)
  // pickedId가 없거나 더 이상 목록에 없으면(예: 새 데이터로 교체) 첫 건으로 돌아간다
  const selectedId =
    pickedId !== null && ids.includes(pickedId) ? pickedId : (ids[0] ?? null)

  const { data: historyData, error: historyError } =
    useInspectionHistory(selectedId)
  const { data: readingLogs } = useReadingLogs(selectedId)
  const { data: metrics, error: metricsError } =
    useInspectionMetrics(selectedId)

  const scrollRef = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ left: false, right: false })
  useEffect(() => {
    const scroller = scrollRef.current
    if (!scroller) return
    const row = scroller.firstElementChild as HTMLElement | null
    const layout = () => {
      if (row)
        row.style.paddingInline = `${Math.max(0, (scroller.clientWidth - 140) / 2)}px`
      update()
    }
    const update = () => {
      const buttons = Array.from(
        scroller.querySelectorAll<HTMLButtonElement>('.filter-chip'),
      )
      if (buttons.length === 0) return
      const center =
        scroller.getBoundingClientRect().left + scroller.clientWidth / 2
      const index = buttons.reduce((closest, button, current) => {
        const rect = button.getBoundingClientRect()
        const nearest = buttons[closest].getBoundingClientRect()
        return Math.abs(rect.left + rect.width / 2 - center) <
          Math.abs(nearest.left + nearest.width / 2 - center)
          ? current
          : closest
      }, 0)
      setPickedId(ids[index] ?? null)
      setEdges({
        left: scroller.scrollLeft > 1,
        right:
          scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 1,
      })
    }
    let wheelDelta = 0
    let wheelTarget: number | null = null
    let wheelTimer: number | undefined
    const onWheel = (event: WheelEvent) => {
      const area = scroller.parentElement?.getBoundingClientRect()
      const header = document.querySelector('.topbar')?.getBoundingClientRect()
      if (
        !area ||
        !header ||
        event.clientY < header.bottom ||
        event.clientY > area.bottom
      )
        return
      const delta =
        Math.abs(event.deltaY) > Math.abs(event.deltaX)
          ? event.deltaY
          : event.deltaX
      if (!delta) return
      event.preventDefault()
      const buttons = Array.from(
        scroller.querySelectorAll<HTMLButtonElement>('.filter-chip'),
      )
      if (buttons.length === 0) return
      const center =
        scroller.getBoundingClientRect().left + scroller.clientWidth / 2
      const firstInput = wheelTarget === null
      if (wheelTarget === null)
        wheelTarget = buttons.reduce((closest, button, index) => {
          const rect = button.getBoundingClientRect()
          const nearest = buttons[closest].getBoundingClientRect()
          return Math.abs(rect.left + rect.width / 2 - center) <
            Math.abs(nearest.left + nearest.width / 2 - center)
            ? index
            : closest
        }, 0)
      const scaledDelta =
        delta *
        (event.deltaMode === 1
          ? 16
          : event.deltaMode === 2
            ? scroller.clientWidth
            : 1)
      if (!firstInput) wheelDelta += Math.max(-100, Math.min(100, scaledDelta))
      window.clearTimeout(wheelTimer)
      wheelTimer = window.setTimeout(() => {
        wheelDelta = 0
        wheelTarget = null
      }, 300)
      if (!firstInput && Math.abs(wheelDelta) < 500) return
      const direction = Math.sign(firstInput ? scaledDelta : wheelDelta)
      if (!firstInput) wheelDelta -= direction * 500
      const next = Math.max(
        0,
        Math.min(buttons.length - 1, wheelTarget + direction),
      )
      if (next === wheelTarget) {
        wheelDelta = 0
        return
      }
      wheelTarget = next
      scroller.scrollTo({
        left: next * 148,
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'instant'
          : 'smooth',
      })
    }
    layout()
    scroller.addEventListener('scroll', update, { passive: true })
    document.addEventListener('wheel', onWheel, { passive: false })
    const observer = new ResizeObserver(layout)
    observer.observe(scroller)
    if (scroller.firstElementChild) observer.observe(scroller.firstElementChild)
    return () => {
      scroller.removeEventListener('scroll', update)
      document.removeEventListener('wheel', onWheel)
      window.clearTimeout(wheelTimer)
      observer.disconnect()
    }
  }, [ids])

  const latestLog =
    readingLogs && readingLogs.length > 0
      ? readingLogs[readingLogs.length - 1]
      : null
  const lineNos = useMemo(
    () =>
      new Map(
        (inspectionData ?? [])
          .find((item) => item.id === selectedId)
          ?.lines.map((line) => [line.id, line.line_no]) ?? [],
      ),
    [inspectionData, selectedId],
  )
  const history = (historyData ?? []).map((entry) =>
    toTimelineEntry(entry, products, lineNos),
  )

  return (
    <>
      <PageHeader title="변경 이력" screen="history" />

      {listError && (
        <p className="field-error" role="alert">
          {errorMessage(listError)}
        </p>
      )}

      {!listError && ids.length === 0 && (
        <div className="empty-state">
          <p>조회할 입고 검수 건이 없어요</p>
        </div>
      )}

      {ids.length > 0 && (
        <div
          className={`history-filter-wrap${edges.left ? ' fade-left' : ''}${edges.right ? ' fade-right' : ''}`}
        >
          <span
            className="history-wheel-marker marker-top"
            aria-hidden="true"
          />
          <div className="history-filter-scroll" ref={scrollRef}>
            <div
              className="filter-row"
              role="group"
              aria-label="입고 검수 건 고르기"
            >
              {ids.map((id, index) => (
                <button
                  type="button"
                  key={id}
                  className={`filter-chip wheel-distance-${Math.min(3, Math.abs(index - ids.indexOf(selectedId ?? ids[0])))}${id === selectedId ? ' is-selected' : ''}`}
                  aria-pressed={id === selectedId}
                  onClick={(event) => {
                    const scroller = scrollRef.current
                    if (!scroller) return
                    const button = event.currentTarget.getBoundingClientRect()
                    const container = scroller.getBoundingClientRect()
                    scroller.scrollBy({
                      left:
                        button.left +
                        button.width / 2 -
                        (container.left + scroller.clientWidth / 2),
                      behavior: window.matchMedia(
                        '(prefers-reduced-motion: reduce)',
                      ).matches
                        ? 'instant'
                        : 'smooth',
                    })
                  }}
                >
                  <Icon name="cart" size={16} /> #{id}
                </button>
              ))}
            </div>
          </div>
          <span
            className="history-wheel-marker marker-bottom"
            aria-hidden="true"
          />
        </div>
      )}

      {latestLog && (
        <section className="stats" aria-label="판독 기록">
          <article className="card stat">
            <div className="stat-top">
              <span>LLM 호출 비용</span>
              <span className="stat-icon">
                <Icon name="coin" size={18} />
              </span>
            </div>
            <p className="stat-value">
              {latestLog.cost ?? '—'}
              {latestLog.cost !== null && <small>USD</small>}
            </p>
            <p className="stat-sub">
              검수 #{selectedId} 판독 {latestLog.outcome}
            </p>
          </article>
          <article className="card stat">
            <div className="stat-top">
              <span>처리 시간</span>
              <span className="stat-icon">
                <Icon name="clock" size={18} />
              </span>
            </div>
            <p className="stat-value">
              {latestLog.elapsed_seconds}
              <small>초</small>
            </p>
            <p className="stat-sub">업로드부터 직원 확인 대기까지</p>
          </article>
          <article className="card stat">
            <div className="stat-top">
              <span>토큰</span>
              <span className="stat-icon">
                <Icon name="scan" size={18} />
              </span>
            </div>
            <p className="stat-value">
              {latestLog.input_tokens !== null &&
              latestLog.output_tokens !== null
                ? (
                    latestLog.input_tokens + latestLog.output_tokens
                  ).toLocaleString('ko-KR')
                : '—'}
              <small>개</small>
            </p>
            <p className="stat-sub">
              {latestLog.input_tokens !== null &&
              latestLog.output_tokens !== null
                ? `입력 ${latestLog.input_tokens.toLocaleString('ko-KR')} · 출력 ${latestLog.output_tokens.toLocaleString('ko-KR')}`
                : '규칙 기반 판독이라 토큰이 없어요'}
            </p>
          </article>
        </section>
      )}

      {selectedId !== null && (
        <AccuracySection
          inspectionId={selectedId}
          metrics={metrics}
          error={metricsError}
        />
      )}

      <section className="card" aria-labelledby="timeline-title">
        <CardHead
          id="timeline-title"
          icon={<Icon name="clock" />}
          title={
            selectedId !== null ? `검수 #${selectedId} 변경 기록` : '변경 기록'
          }
          note="기록은 누구도 고치거나 지울 수 없어요"
          right={<span className="chip">{history.length}개</span>}
        />
        {historyError ? (
          <p className="field-error" role="alert">
            {errorMessage(historyError)}
          </p>
        ) : history.length === 0 ? (
          <div className="empty-state">
            <p>표시할 변경 기록이 없어요</p>
          </div>
        ) : (
          <ol className="timeline">
            {history.map((entry, index) => (
              <li key={index} className="timeline-item">
                <span className="timeline-dot" aria-hidden="true" />
                <div className="timeline-body">
                  <p className="timeline-meta">
                    <span>{entry.at}</span>
                    <span>{entry.by}</span>
                    <Pill tone="muted" icon="clock">
                      {entry.kind}
                    </Pill>
                  </p>
                  <p className="timeline-change">
                    <span className="timeline-field">{entry.field}</span>
                    <span className="old-value">{entry.oldValue}</span>
                    <span aria-hidden="true">→</span>
                    <span className="visually-hidden">에서</span>
                    <strong>{entry.newValue}</strong>
                  </p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  )
}

export default ChangeHistory
