/** 轻提示:短消息(成功 / 警告) */
export function toast(title: string, duration = 2000) {
	uni.showToast({ title, icon: 'none', duration })
}

/** 错误弹窗:服务端返回的失败原因往往较长(toast 会被截断),用弹窗完整展示 */
export function alert(title: string, content: string) {
	uni.showModal({ title, content, showCancel: false, confirmText: '知道了' })
}
