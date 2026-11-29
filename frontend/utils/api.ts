// REST API 封装(uni.request / uni.downloadFile / 相册),页面只调这里导出的函数。
import { store } from './store'
import { streamUrl } from './url'

const TOKEN_KEY = 'dd_token'

/** App 端内置的服务器地址:原生网络请求没有「同源」可言,必须写死绝对地址 */
const APP_SERVER = 'https://douyin.xuziyue.work'

function serverBase(): string {
	// #ifdef APP
	return APP_SERVER
	// #endif
	// #ifndef APP
	// Web 端同源部署,留空走相对路径;localStorage 的 dd_server 可覆盖(自托管场景)
	return String(uni.getStorageSync('dd_server') || '')
		.trim()
		.replace(/\/+$/, '')
	// #endif
}

export function getToken(): string {
	const t = uni.getStorageSync(TOKEN_KEY)
	return typeof t == 'string' ? t : ''
}

export function clearToken() {
	uni.removeStorageSync(TOKEN_KEY)
}

function detailOf(data: any): string {
	return data && typeof data.detail == 'string' ? data.detail : ''
}

/** 401:清 token 并退回登录页(token 过期 / 服务端换过 secret) */
function unauthorized(fallback: string): Error {
	clearToken()
	store.loggedIn = false
	return new Error(fallback)
}

/** 统一请求:自动带 token;非 2xx 抛 Error(消息取服务端的 detail) */
function request(path: string, body?: object): Promise<any> {
	return new Promise((resolve, reject) => {
		const token = getToken()
		const header: Record<string, string> = { 'Content-Type': 'application/json' }
		if (token) header.Authorization = `Bearer ${token}`
		const base = {
			url: `${serverBase()}/api/v1${path}`,
			header,
			success: (res: RequestSuccess<any>) => {
				if (res.statusCode == 401) {
					reject(unauthorized(detailOf(res.data) || '登录已过期,请重新登录'))
				} else if (res.statusCode < 200 || res.statusCode >= 300) {
					reject(new Error(detailOf(res.data) || `请求失败(HTTP ${res.statusCode})`))
				} else {
					resolve(res.data)
				}
			},
			fail: () => reject(new Error('无法连接服务器,请检查网络')),
		}
		// 请求体统一发 JSON 字符串:各端对 object 的默认序列化不一致
		if (body === undefined) uni.request(base)
		else uni.request({ ...base, method: 'POST', data: JSON.stringify(body) })
	})
}

export const getHealth = () => request('/health')

/** 登录,成功后写入 token 并切换到下载卡片 */
export async function login(username: string, password: string) {
	const data = await request('/login', { username, password })
	if (!data || !data.token) throw new Error('登录失败:响应缺少 token')
	uni.setStorageSync(TOKEN_KEY, data.token)
	store.loggedIn = true
}

export interface ResolveInfo {
	title: string
	/** 视频:xxx.mp4;图集:不带扩展名 */
	filename: string
	aweme_id: string
	/** 'video' | 'images' */
	type: string
	image_count: number
	/** 仅图集返回 */
	has_music?: boolean
}

/** 解析视频/图集链接(预览) */
export const resolve = (url: string): Promise<ResolveInfo> => request('/resolve', { url })

/**
 * 下载地址。GET 下载带不了 Authorization 头,token 走 query。
 * mode:'' 视频 / 'images' 图片 / 'video' 图集合成 MP4;index:仅 mode=images,取第几张原图。
 */
export function downloadUrl(url: string, mode = '', index = -1, redirect = false): string {
	return streamUrl(serverBase(), url, getToken(), { mode, index, redirect })
}

// #ifdef WEB
/** Web 端:<a download> 触发浏览器另存为,文件名由服务端 Content-Disposition 决定(走中转,不直连 CDN) */
export function triggerBrowserDownload(url: string) {
	const doc: any = (globalThis as any).document
	const a = doc.createElement('a')
	a.href = url
	a.download = ''
	doc.body.appendChild(a)
	a.click()
	doc.body.removeChild(a)
}
// #endif

// #ifdef APP
/** downloadFile 的 HTTP 错误:errMsg 是响应体,状态码在 cause.code */
function downloadError(err: DownloadFileFail): Error {
	const code = Number((err.cause as any)?.code) || 0
	let detail = ''
	try {
		detail = JSON.parse(err.errMsg).detail || ''
	} catch (e) {
		/* 非 JSON 错误体 */
	}
	if (code == 401) return unauthorized(detail || '登录已过期,请重新登录')
	return new Error(detail || (code ? `下载失败(HTTP ${code})` : `下载失败:${err.errMsg}`))
}

/** 下载到 filePath;onProgress(percent) 为 0-100,响应没有 Content-Length 时为 -1 */
function download(url: string, filePath: string, onProgress: (percent: number) => void): Promise<void> {
	return new Promise((resolve, reject) => {
		let task: DownloadTask | null = null // 非法 URL 时 complete 会同步先于赋值执行,必须先声明
		task = uni.downloadFile({
			url,
			filePath,
			// 图集「合成视频」的首字节要等服务端跑完 ffmpeg,读超时给足(与原生版一致 300s)
			timeout: 300000,
			success: (res) => {
				if (res.statusCode == 200) resolve()
				else reject(new Error(`下载失败(HTTP ${res.statusCode})`))
			},
			fail: (err) => reject(downloadError(err)),
			complete: () => {
				task = null
			},
		})
		task!.onProgressUpdate((p) => onProgress(p.totalBytesExpectedToWrite > 0 ? p.progress : -1))
	})
}

/**
 * App 端:下载到临时文件 → 存入系统相册(系统相册的 Camera 目录,文件名保留)。
 * ponytail: 相册目录由框架内置 API 决定(固定 DCIM/Camera);要自定义目录(如 Movies/抖音下载器)
 * 需升级为 UTS 插件直接写 MediaStore。
 */
export async function downloadToAlbum(
	url: string,
	filename: string,
	kind: string,
	onProgress: (percent: number) => void
): Promise<void> {
	// uni.env.CACHE_PATH 形如 unifile://cache/,框架会把它换算成设备上的绝对路径
	const filePath = `${uni.env.CACHE_PATH}/dydl/${filename}`
	try {
		await download(url, filePath, onProgress)
		await new Promise<void>((resolve, reject) => {
			const opts = {
				filePath,
				success: () => resolve(),
				// 1101005 = 未获取权限
				fail: (err: { errCode: number }) => reject(new Error(err.errCode == 1101005 ? '未获得存储权限' : '保存到相册失败')),
			}
			// 保持 uni.xxx(...) 的方法调用形式,不要把 API 取出来单独调用
			if (kind == 'image') uni.saveImageToPhotosAlbum(opts)
			else uni.saveVideoToPhotosAlbum(opts)
		})
	} finally {
		// 相册里是拷贝,临时文件用完即删(视频可能很大,不能留给系统清缓存)
		try {
			uni.getFileSystemManager().unlinkSync(filePath)
		} catch (e) {
			/* 没下载成功时文件不存在 */
		}
	}
}
// #endif
