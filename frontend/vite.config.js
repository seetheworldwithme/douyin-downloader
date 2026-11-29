import { defineConfig } from 'vite'
import uni from '@dcloudio/vite-plugin-uni'

// 开发时(cli launch web):开发服务器把 /api 代理到本地 Go 后端,页面与接口同源,不存在跨域。
// 生产:构建产物与后端同源部署(nginx),不需要代理。
export default defineConfig({
	plugins: [uni()],
	server: {
		proxy: {
			'/api': {
				target: 'http://127.0.0.1:8000',
				changeOrigin: true,
			},
		},
	},
})
