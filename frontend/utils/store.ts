import { reactive } from 'vue'

/** 跨组件共享的登录态:登录成功 / 401 时改它,页面跟着在登录卡片和下载卡片间切换 */
export const store = reactive({ loggedIn: false })
