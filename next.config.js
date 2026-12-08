import { fileURLToPath } from 'node:url'

// 배포 백엔드를 기본으로 쓰되, 로컬 백엔드로 바꿔 테스트할 때는
// API_PROXY_TARGET=http://localhost:8000 처럼 환경변수로 덮어쓸 수 있다
// (아무도 안 바꾸면 전과 동일하게 배포 주소를 그대로 씀).
const API_PROXY_TARGET =
  process.env.API_PROXY_TARGET ?? 'https://chongchongchongchong.vercel.app'

export default {
  turbopack: { root: fileURLToPath(new URL('.', import.meta.url)) },
  outputFileTracingRoot: fileURLToPath(new URL('.', import.meta.url)),
  async rewrites() {
    return [
      {
        source: '/api/:path*',
        destination: `${API_PROXY_TARGET}/:path*`,
      },
    ]
  },
}
