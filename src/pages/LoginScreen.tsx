import { useState, type FormEvent } from 'react'
import { ACCOUNTS, login, sessionExpired } from '../session'
import { Icon } from '../components/ui.tsx'

// 로그인 (client-meeting-2 피드백 7). 계정을 고르고 비밀번호를 넣으면 `POST /auth/login`으로
// 토큰을 받는다. 역할은 고른 계정으로 정해지고, 그 역할의 화면과 메뉴만 보인다.
// 로그인하면 App이 원래 보려던 화면이나 역할별 첫 화면으로 옮긴다.
export default function LoginScreen() {
  const [userId, setUserId] = useState<string | null>(null)
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  // 토큰이 만료돼 돌아온 경우 한 번 안내한다.
  const [expired] = useState(sessionExpired)
  const account = ACCOUNTS.find((item) => item.userId === userId)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!account || submitting) return
    if (!password) {
      setError('비밀번호를 입력해 주세요')
      return
    }
    setSubmitting(true)
    setError('')
    try {
      await login(account.userId, password)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '로그인하지 못했어요')
      setSubmitting(false)
    }
  }

  return (
    <main className="login-page">
      <section className="login-card" aria-labelledby="login-title">
        <div className="login-brand">
          <span className="brand-mark" aria-hidden="true">
            <Icon name="box" size={22} />
          </span>
          <strong>딱 재고</strong>
        </div>
        <h1 id="login-title">
          {account ? `${account.role} 로그인` : '누구로 들어갈까요?'}
        </h1>
        {expired && !account && (
          <p className="login-expired" role="status">
            로그인 시간이 지났어요. 다시 로그인해 주세요.
          </p>
        )}

        {account ? (
          <form className="login-form" onSubmit={submit} noValidate>
            <div className="login-selected">
              <span className="login-account-icon" aria-hidden="true">
                <Icon
                  name={account.role === '직원' ? 'camera' : 'store'}
                  size={26}
                />
              </span>
              <span className="login-account-text">
                <strong>{account.role}</strong>
                <small>{account.description}</small>
              </span>
              <button
                type="button"
                className="button-secondary login-change"
                disabled={submitting}
                onClick={() => {
                  setUserId(null)
                  setPassword('')
                  setError('')
                }}
              >
                계정 바꾸기
              </button>
            </div>
            {/* 비밀번호 관리자가 계정별로 저장하도록 사용자 ID를 함께 둔다. */}
            <input
              type="text"
              name="username"
              autoComplete="username"
              value={account.userId}
              readOnly
              hidden
            />
            <div className="field">
              <label htmlFor="login-password">비밀번호</label>
              <input
                id="login-password"
                type="password"
                name="password"
                autoComplete="current-password"
                autoFocus
                value={password}
                className={error ? 'input-error' : undefined}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? 'login-error' : undefined}
                onChange={(event) => {
                  setPassword(event.target.value)
                  if (error) setError('')
                }}
              />
            </div>
            {error && (
              <p id="login-error" className="field-error" role="alert">
                {error}
              </p>
            )}
            <button
              type="submit"
              className="button-primary login-submit"
              disabled={submitting}
            >
              {submitting ? '로그인하는 중…' : '로그인'}
            </button>
          </form>
        ) : (
          <>
            <p className="login-note">역할에 맞는 화면과 메뉴만 보여 드려요.</p>
            <div className="login-accounts">
              {ACCOUNTS.map((item) => (
                <button
                  type="button"
                  key={item.userId}
                  className="login-account"
                  onClick={() => setUserId(item.userId)}
                >
                  <span className="login-account-icon" aria-hidden="true">
                    <Icon
                      name={item.role === '직원' ? 'camera' : 'store'}
                      size={26}
                    />
                  </span>
                  <span className="login-account-text">
                    <strong>{item.role}으로 시작</strong>
                    <small>{item.description}</small>
                  </span>
                  <span aria-hidden="true">›</span>
                </button>
              ))}
            </div>
          </>
        )}
        <p className="login-footnote">
          시험용 계정이에요. 처음 쓰는 서버라면 계정마다 비밀번호를 한 번
          등록해야 해요 (README 참고).
        </p>
      </section>
    </main>
  )
}
