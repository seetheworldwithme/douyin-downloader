# uni-app x 迁移:遗留问题清单

分支 `refactor/uni-app-x` 的工作快照(2026-11-29)。

> **这个分支现在不能部署。** `start.sh` 和 nginx 配置还指向旧目录。尤其不要在这里跑 `start.sh`:
> 它会先停掉正在运行的后端,然后才在编译后端(`server-go/` 已经不存在)时失败,结果是服务直接下线。等第二节做完再部署。

## 已完成并验证过的

| 项 | 结果 | 怎么验的 |
|----|------|----------|
| 后端 `server-go/` → `backend/` | 通过 | `cd backend && go build ./... && go vet ./... && go test ./...` |
| 安卓编译(蒸汽模式,字节码) | 通过 | `bash build-frontend.sh check`。只是编译,没有打包也没有运行 |
| Web 生产构建 → `backend/static` | 通过 | 同上 |
| 类型检查(App / Web 两套条件编译结果) | 通过 | 用 HBuilderX 自带的 uni-app x 类型声明跑 `tsc --noEmit`,工具在 `/tmp/typecheck`(临时目录) |
| Web 端到端 | 22 / 25 | 无头 Chrome + 模拟后端,工具在 `/tmp/e2e`(临时目录) |
| PWA | 通过 | manifest、图标、`sw.js` 可访问,Service Worker 注册成功,断网后仍能渲染应用壳 |

**没有验证过的:**

- 安卓端在真机或模拟器上运行。本机没有设备,也没有 KVM。
- 新前端对着真实 Go 后端跑。端到端用的是照着 `server.go` 语义写的模拟后端。
- 真实抖音链接的解析和下载。
- `build-frontend.sh` 在 Windows(Git Bash)和 macOS 上的表现;`dev` 和 `install` 两个子命令在任何平台上都没实际跑过。

## 一、已知 bug

### 1. 下载地址里多带了 `index=-1`,图集图片会 400

位置:`frontend/utils/url.ts` 的 `streamUrl()`。

`downloadUrl()` 的 `index` 默认值是 `-1`,而 `streamUrl()` 里的判断是 `opt.index != null`,`-1` 也满足,于是查询串里总是出现 `index=-1`。真实的 Go 后端在 `streamImages()` 里会解析它,得到 `-1 < 0`,返回 `400 invalid image index`。

受影响的功能:

- 单图下载(Web 和安卓都受影响)
- Web 端多图图集的「下载图片」(ZIP)

不受影响:视频下载、图集「合成视频」、安卓端逐张下载图集(这一项的 `index` 是真实序号)。

端到端测试没直接报 400,因为模拟后端不看 `index`;它是从下载文件名不对暴露出来的。

修法是一行:

```ts
if (opt.index != null && opt.index >= 0) q.push(`index=${opt.index}`)
```

修完给 `streamUrl` 补单元测试(不带 `index` 的调用,查询串里不应出现 `index=`)。

### 2. 单图确认下载时没带 `mode=images`

旧的 Web 版和原生安卓版在单图下载时都传 `mode=images`,现在传的是空。后端按链接类型判断,不带也能工作(前提是 bug 1 修掉)。建议对齐旧版,行为一致更好对照:`mode = info.type == 'images' ? 'images' : ''`。

## 二、没做完的迁移

1. **旧目录没删**:`web/`、`android-app/`、`build-android-app.sh`。注意 `web/` 里的图标文件已经移到 `frontend/`,旧 Web 工程现在自己是坏的。
2. **`start.sh` 没改**:还是 npm 构建 + `cd web` + `cd server-go`。要改成 `bash build-frontend.sh web` + `cd backend`,并去掉 nvm / Node 那一段(构建改用 HBuilderX 自带的 node)。
3. **`nginx/douyin.xuziyue.work.conf` 没改**:
   - `root` 从 `server-go/static` 改成 `backend/static`,顶部注释同步。
   - `.webmanifest` 不在现有的静态资源正则里,建议加一条 `location = /manifest.webmanifest`,设 `default_type application/manifest+json` 和 `Cache-Control: no-cache`。
   - `/sw.js` 不缓存那条已经有了,保留。
4. **文档没改**:`README.md`、`README.zh-CN.md`、`AGENTS.md`、`CLAUDE.md`、`docs/APK.md` 描述的都还是旧结构(`server-go/`、`web/`、`android-app/`、`build-android-app.sh`)。
5. **`.gitignore`**:根目录里 `web/node_modules/`、`web/dist/` 两行等旧目录删除后一并去掉。

## 三、测试欠账

1. **单元测试没写。** `frontend/utils/url.ts` 是纯函数(`extractUrl` / `normalizeUrl` / `sanitizeName` / `galleryImageName` / `streamUrl`),可以直接用 `node --test` 测,需要先加一个 `"type": "module"` 的 `frontend/package.json`。原生安卓工程里原有的 `UrlExtractorTest.kt`(7 例)和 `SanitizeTest.kt`(5 例)可以原样移植过来。
2. **端到端还有 3 项没过:**
   - 多图图集「下载图片」:就是已知 bug 1。
   - 单图确认下载:模拟后端按查询参数而不是链接类型决定文件名,所以文件名对不上(测试台的问题);另外它背后还有已知 bug 1 和 2。
   - 后端不可达时登录的提示:单独跑能过,放在整套里会超时,原因还没查。
3. **端到端测试台不在仓库里。** 它在 `/tmp/e2e`,重启就没了;依赖 puppeteer 和无头 Chrome,浏览器、字体的路径都是按这台机器写死的。要保留就得整理后放进仓库。
4. **没做真实后端联调。** 至少要在本机起 Go 后端,用真实抖音链接过一遍登录、解析、下载。

## 四、安卓端没验证或没完成的部分

1. **没有 APK。** 云打包要求登录 DCloud 账号,本机没登。`frontend/manifest.json` 里的 `appid` 是空的,需要登录 HBuilderX 后在 `manifest.json` 可视化界面点「重新获取」。
2. **没在设备上运行过。** 下面这些只有编译和类型检查背书,真机上要重点看:
   - 页面布局:自定义导航栏的状态栏留白、卡片宽度、`AppDialog` 遮罩是否盖住顶栏。
   - 相册保存:`uni.saveImageToPhotosAlbum` / `uni.saveVideoToPhotosAlbum` 首次调用时的系统权限弹窗。
   - 下载:`uni.downloadFile` 传 `filePath` 的写法,以及临时文件路径 `${uni.env.CACHE_PATH}/dydl/<文件名>`(照官方文档示例和源码推的)。
   - 进度条(`<progress>` 组件)和按钮的 `hover-class`。
3. **云打包的证书类型参数没法定。** CLI 帮助说 uni-app x 只能用 `0`(自有证书)和 `3`(云端证书),文档页说 `1`(公共证书)也适用,两边矛盾,又没法登录验证。所以 `build-frontend.sh` 没有提供 `apk` 子命令,打包请走 HBuilderX 的「发行 → App-Android-云打包」,或参考 [CLI 云打包文档](https://hx.dcloud.net.cn/cli/pack)。
4. **相册目录和旧版不一样。** 框架内置的保存 API 固定存到 `DCIM/Camera/`,不是旧原生版的 `Movies/抖音下载器` 和 `Pictures/抖音下载器`;文件名会保留,但会被追加 `_时间戳`。要自定义目录得写 UTS 插件直接写 MediaStore,代码里用 `ponytail:` 注释标了升级路径。
5. **没做隐私协议弹窗。** uni-app x 不强制;只有要上应用商店时才需要。
6. **覆盖安装。** 新工程里没有配置包名,云打包时填。可以填旧版的 `io.github.nick.dydl`,但签名证书多半和旧原生版不同,覆盖安装会失败,需要先卸载旧版。

## 五、工具链上踩到的坑

1. **`cli publish`(发行)要求登录 DCloud 账号。** 所以 `build-frontend.sh web` 没走它,而是直接调用 HBuilderX 自带的编译器(`uni.js build -p h5`,等价于 HBuilderX「发行 → Web」)。这是 HBuilderX 的内部调用方式,只在 `5.34.2026102909` 上验证过,升级 HBuilderX 后要重跑 `bash build-frontend.sh check`。
2. **Linux 版 CLI 只能编译。**
   - 起不了常驻的开发服务器,`dev` 子命令在 Linux 上直接报错退出。
   - `cli lsp lint` 不可用,有类型错误也报 `No diagnostics found`。
   - `cli launch web --compile true` 是开发模式的按需编译,跑完什么产物都没有,不能拿来验证代码。安卓的 `launch app-android --compile true` 是真的会编译。
3. **CLI 编译失败时退出码仍然是 0。** 脚本是靠产物是否存在来判断成败的(失败时只会留下 `manifest.json`),别改回看退出码。
4. **构建不做类型检查。** TS 类型错误两端构建都会照过。`/tmp/typecheck` 里那套是把 `.uvue` 的 `<script setup>` 抽出来、按平台做条件编译预处理后跑 `tsc`,同样是临时工具。
5. **Web 是 VDOM 模式,安卓是蒸汽模式。** 两端的渲染路径不同,Web 上验证过的东西不能直接等同于安卓上也对。另外 uni-ui x 在 5.34 之后的组件不再测 VDOM 模式,所以前端只用了内置组件。
6. **服务器部署依赖变重。** 需要 HBuilderX(解压后约 3.3GB),不再需要 Node。无桌面环境的服务器还要装几个系统库,Ubuntu / Debian 上是:
   `sudo apt install -y libglvnd0 libglx0 libharfbuzz0b libgraphite2-3 libfontconfig1`
7. **开发服务器上没有 `/sw.js`。** `sw.js` 和 `manifest.webmanifest` 在 `frontend/pwa/`,由 `build-frontend.sh web` 复制到站点根;编译器不认 `public/` 目录。在 HBuilderX 里手动「发行 → Web」的话要自己补这两个文件,否则控制台会有一条 404(不影响使用)。
8. **这台开发机(Linux)的特殊情况。** 没有桌面环境,也没有 sudo。HBuilderX 装在 `~/.local/share/hbuilderx-cli/HBuilderX`,缺的系统库放在 `~/.local/share/hbuilderx-cli/syslibs/`。跑 `build-frontend.sh` 之前要先:
   ```bash
   export LD_LIBRARY_PATH="$HOME/.local/share/hbuilderx-cli/HBuilderX:$HOME/.local/share/hbuilderx-cli/syslibs/root/usr/lib/x86_64-linux-gnu"
   ```

## 六、和旧版有意不同的地方

- **Web 端界面**从 Element Plus 浅色换成了抖音暗色,和原生安卓版一致。两端的页面都是 `frontend/pages/index/index.uvue`。
- **PWA 的 Service Worker** 从 vite-plugin-pwa 换成了手写的 `frontend/pwa/sw.js`:页面走网络优先(保证发版即时生效),其它同源静态资源缓存优先,`/api` 永不缓存。注意 `/static/` 下的图标文件名不带 hash,换图标时要同时改 `sw.js` 里的 `CACHE` 名。
- **已经装过的旧 PWA** 怎么过渡到新的 `sw.js` 没有实测。按机制,旧的 vite-plugin-pwa 工作线程会在下次访问时拉到新的 `/sw.js` 并被接管,前提是 nginx 对 `/sw.js` 不缓存(现有配置已满足)。上线后请在已安装过旧版的手机上确认一次。
- **登录态沿用** `dd_token`(明文存 localStorage,和旧 Web 版一致),已登录的用户升级后不用重新登录。`dd_server` 覆盖服务器地址的用法也保留了。
- **弹窗**是自定义组件 `AppDialog`,没有用 `uni.showModal`(它放不下三个按钮)。错误提示仍然用 `uni.showModal` 和 `uni.showToast`。

## 七、顺带发现、但没动的旧问题

1. **默认账号密码是写死的。** `backend/internal/server/server.go` 里有一组默认的用户名和密码,`config.example.yml` 里也是同一组,而仓库是公开的。建议改掉生产环境实际使用的密码,并去掉代码里的默认值。
2. **Go 服务自己的静态托管是不完整的。** 所有非 `/api/` 的路径都返回 `index.html`,包括 `/assets/*`。静态资源实际只靠 nginx 托管,直接访问 `:8000` 看到的是没有样式的页面。这是原有行为。
3. **`gofmt` 不通过。** 后端有一批文件 `gofmt -l` 会列出来,是搬迁之前就有的。

## 建议的继续顺序

1. 修已知 bug 1 和 2,重跑 `bash build-frontend.sh check` 和端到端。
2. 写单元测试。
3. 删旧目录,改 `start.sh`、nginx 配置和各份文档。做完这一步才可以在服务器上试部署。
4. 登录 HBuilderX 拿到 appid,真机上把安卓端过一遍,再云打包。
5. 合并到 `main` 之前,先在服务器上装好 HBuilderX 并完整跑一次 `start.sh`。
