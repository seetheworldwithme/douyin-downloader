// 纯函数,不依赖 uni 运行时:可用 `node --test tests/` 直接测试。

const WITH_SCHEME = /https?:\/\/[^\s，。、,）)】]+/ // 带协议的链接(v.douyin.com/xxx、www.douyin.com/video/xxx…)
const BARE_SHORT = /\bv\.douyin\.com\/[A-Za-z0-9_-]+/ // 兜底:不带协议的裸短链

/** 去掉链接尾部的斜杠和标点 */
export function normalizeUrl(u: string): string {
  return u.replace(/\/+$/, '').replace(/[.,，。!！?？]+$/, '').replace(/\/+$/, '')
}

/** 从粘贴文本(可能是整段分享文案)里提取第一个抖音链接;识别不到返回空串 */
export function extractUrl(text: string): string {
  const m = WITH_SCHEME.exec(text)
  if (m) return normalizeUrl(m[0])
  const s = BARE_SHORT.exec(text)
  return s ? normalizeUrl('https://' + s[0]) : ''
}

/** 去掉文件名里的非法字符;空名回退 douyin */
export function sanitizeName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '_').trim() || 'douyin'
}

/** 图集第 index 张(index 从 0 起)的文件名:标题_01.jpg,序号位数与总张数对齐(至少 2 位) */
export function galleryImageName(base: string, index: number, total: number): string {
  const seq = `000${index + 1}`.slice(-Math.max(2, String(total).length))
  return `${sanitizeName(base)}_${seq}.jpg`
}

export interface StreamOptions {
  /** 'images' 下载图片 / 'video' 图集合成 MP4 / 不传 = 视频 */
  mode?: string
  /** 仅 mode=images:只取第几张原图(从 0 起) */
  index?: number
  /** 为 true 时让服务端 302 直连抖音 CDN(仅视频有效) */
  redirect?: boolean
}

/**
 * 构造流式下载地址。GET 下载带不了 Authorization 头,所以 token 走 query。
 * mode:'images' 下载图片 / 'video' 图集合成 MP4 / 不传 = 视频;index:仅 mode=images,取第几张原图。
 */
export function streamUrl(base: string, url: string, token: string, opt: StreamOptions = {}): string {
  const q = [`url=${encodeURIComponent(url)}`, `token=${encodeURIComponent(token)}`]
  if (opt.mode) q.push(`mode=${opt.mode}`)
  if (opt.index != null) q.push(`index=${opt.index}`)
  // 合成视频(mode=video)要服务端跑 ffmpeg,只能中转;其余可 302 直连抖音 CDN(快 3 倍+)
  if (opt.redirect && opt.mode !== 'video') q.push('redirect=1')
  return `${base}/api/v1/stream?${q.join('&')}`
}
