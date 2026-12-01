import { useSyncExternalStore } from 'react'

// 로그인한 사용자 (client-meeting-2 피드백 7: 로그인한 역할에 따라 보이는 화면이 다르다).
// 계정을 고르고 비밀번호를 넣으면 `POST /auth/login`으로 JWT를 받아 이 브라우저에 저장하고,
// 모든 요청에 `Authorization: Bearer <토큰>`으로 보낸다. 서버가 토큰의 사용자 매장(store_id)과
// 역할(role)로 권한을 판단한다. 토큰이 없거나 만료되면(401) 로그인 화면으로 돌아간다.

export type Role = '사장님' | '직원'

export type Session = { userId: string; role: Role; accessToken: string }

export type Account = Omit<Session, 'accessToken'> & { description: string }

// 백엔드 시드: 1 = 사장님, 2 = 같은 매장 직원 (DATA-MODEL.md 시드)
// 로그인 응답에 역할이 없고 내 정보 조회 API(/me)도 아직 없어서, 역할은 이 매핑으로 정한다.
// 시드가 아닌 사용자가 생기면 이 매핑으로는 알 수 없으므로 /me API가 필요하다.
export const ACCOUNTS: Account[] = [
  {
    userId: '1',
    role: '사장님',
    description: '상품·발주·거래처 관리, 예외 승인, 변경 이력',
  },
  {
    userId: '2',
    role: '직원',
    description: '명세서 촬영·업로드, 입고 확인·확정',
  },
]

const KEY = 'ddakjaego-session'

// JWT의 만료 시각(exp, 초)이 지났는지. 읽을 수 없으면 서버 판단(401)에 맡긴다.
function tokenExpired(token: string) {
  try {
    const payload = token.split('.')[1]
    if (!payload) return false
    const json = atob(payload.replace(/-/g, '+').replace(/_/g, '/'))
    const exp: unknown = JSON.parse(json).exp
    return typeof exp === 'number' && exp * 1000 <= Date.now()
  } catch {
    return false
  }
}

function read(): Session | null {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (
      saved &&
      typeof saved === 'object' &&
      'userId' in saved &&
      'accessToken' in saved &&
      typeof saved.accessToken === 'string' &&
      saved.accessToken
    ) {
      const account = ACCOUNTS.find((item) => item.userId === saved.userId)
      if (account && !tokenExpired(saved.accessToken))
        return {
          userId: account.userId,
          role: account.role,
          accessToken: saved.accessToken,
        }
    }
  } catch {
    /* 저장소를 쓸 수 없거나 값이 깨졌으면 로그인하지 않은 것으로 본다. */
  }
  return null
}

// 브라우저 저장소를 외부 스토어로 다룬다. 스냅샷은 바뀔 때만 새로 읽는다.
const listeners = new Set<() => void>()
let snapshot: Session | null | undefined

function emit() {
  snapshot = undefined
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  // 다른 탭에서 로그인·로그아웃하면 이 탭도 따라간다.
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY || event.key === null) emit()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

export function getSession(): Session | null {
  if (typeof window === 'undefined') return null
  if (snapshot === undefined) snapshot = read()
  return snapshot
}

// 서버 렌더링·하이드레이션 중에는 아직 모른다(undefined). 그 뒤 로그인 상태 또는 null.
export function useSession(): Session | null | undefined {
  return useSyncExternalStore(subscribe, getSession, () => undefined)
}

// 직접 로그아웃했는지. 그때는 로그인 뒤 보던 화면으로 돌아가지 않고 역할별 첫 화면으로 간다.
let signedOut = false
export function signedOutByUser() {
  return signedOut
}

// 토큰이 만료돼 로그인 화면으로 돌아왔는지. 로그인 화면이 안내 문구를 보여 준다.
let expired = false
export function sessionExpired() {
  return expired
}

function store(session: Session | null) {
  try {
    if (session) localStorage.setItem(KEY, JSON.stringify(session))
    else localStorage.removeItem(KEY)
  } catch {
    /* 저장소를 쓸 수 없어도 이 탭에서는 바뀐 상태로 둔다. */
  }
  snapshot = session
  listeners.forEach((listener) => listener())
}

// 공통 오류 형식 {"error": {"code", "message"}} 또는 FastAPI의 {"detail": "..."}에서 메시지를 꺼낸다.
async function errorMessage(response: Response, fallback: string) {
  const body = await response.json().catch(() => null)
  if (typeof body?.error?.message === 'string') return body.error.message
  if (typeof body?.detail === 'string') return body.detail
  return fallback
}

// 비밀번호 로그인 (POST /auth/login). 성공하면 토큰과 시드 매핑의 역할을 저장한다.
// 실패하면 서버 메시지(예: 401 INVALID_CREDENTIALS)를 담은 Error를 던진다.
export async function login(userId: string, password: string) {
  const account = ACCOUNTS.find((item) => item.userId === userId)
  if (!account) throw new Error('없는 계정이에요')
  if (!password) throw new Error('비밀번호를 입력해 주세요')
  let response: Response
  try {
    response = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ store_user_id: Number(userId), password }),
      cache: 'no-store',
    })
  } catch {
    throw new Error('서버에 연결할 수 없어요')
  }
  if (!response.ok)
    throw new Error(
      await errorMessage(
        response,
        response.status === 401
          ? '아이디 또는 비밀번호가 맞지 않아요'
          : `로그인하지 못했어요 (${response.status})`,
      ),
    )
  const body = await response.json().catch(() => null)
  const accessToken: unknown = body?.access_token
  if (typeof accessToken !== 'string' || !accessToken)
    throw new Error('로그인 응답에 토큰이 없어요')
  signedOut = false
  expired = false
  store({ userId: account.userId, role: account.role, accessToken })
}

export function logout() {
  signedOut = true
  expired = false
  store(null)
}

// 서버가 401(토큰 없음·만료·위조)로 거절했을 때. 직접 로그아웃한 것과 달리
// 로그인 뒤 보던 화면으로 돌아가도록 signedOut은 그대로 두고, 만료 안내를 띄운다.
export function expireSession() {
  if (!getSession()) return
  expired = true
  store(null)
}

// 요청에 붙일 Authorization 헤더 값. 로그인하지 않았으면 null.
export function authorization() {
  const token = getSession()?.accessToken
  return token ? `Bearer ${token}` : null
}

// SWR 캐시 키·프로필에 쓰는 현재 사용자 ID. 로그인하지 않았으면 null.
export function currentUserId() {
  return getSession()?.userId ?? null
}

// SWR 캐시 키의 사용자 자리. 사용자마다 캐시를 따로 두어 계정을 바꿔도 섞이지 않는다.
export function userKey() {
  return currentUserId() ?? 'guest'
}

// 역할별 첫 화면: 사장님은 우리 가게 지도, 직원은 휴대폰용 오늘 할 일
export function homePath(role: Role) {
  return role === '직원' ? '/staff' : '/'
}
