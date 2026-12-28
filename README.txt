码坞 DevDock —— 源码包说明
==========================

一、里面有什么
  devdock-app/       网页 App 源码（React 19 + Vite + Tailwind）
  devdock-android/   安卓安装包工程（把网页打成 APK 的原生壳，Java + WebView）
  README.txt         本说明

二、网页版怎么跑
  cd devdock-app
  npm install          （或 bun install）
  npm run dev          本地开发，浏览器打开提示的地址
  npm run build        产出 dist/（静态文件，扔到任何静态托管即可）

三、安卓 APK 怎么重新编译
  1) 先有网页产物：cd devdock-app && npm install && npm run build
  2) 回上一层，编译安装包：bash devdock-android/build.sh
  3) 产物在 devdock-android/devdock-1.0.0.apk
  依赖：Android SDK（build-tools 35 / platform android-35）、JDK 17，不需要 gradle。
  注意：build.sh 默认从 ../devdock-app/dist（可用环境变量 DIST 覆盖） 取网页产物，目录名不同就改脚本顶部的 DIST 变量。

四、签名说明
  旧签名证书已作废并从包中删除（曾随包外传，拿到的人能签同签名升级包）。
  首次运行 devdock-android/build.sh 时会在本机生成新证书 devdock-release.jks，
  口令读环境变量 DEVDOCK_KS_PASS，或本地文件 devdock-android/.keystore-pass
  （自动生成、600 权限）。证书和口令只存本机、请自行备份，绝不要随包外传；
  丢了口令/证书将无法再签同签名升级包。
  注意：换了证书后，装过旧版的手机必须先卸载旧版，再装新版（签名不同无法覆盖安装）。

五、App 结构
  App 没有把模型打包进去（网页也做不到）。它把网页直接内置在安装包里（assets/ 下），
  打开即用、不依赖网络加载页面；对话时请求的是你自己在「设置」里填的接口地址 + API Key，
  对话记录和密钥只存在手机本地，不经过其它服务器。
  支持的接口：任何兼容 OpenAI /chat/completions 的服务（DeepSeek、通义千问兼容模式、OpenAI、
  以及自建网关）。

六、装到手机
  把 apk 传到手机（微信/QQ 传文件、数据线、网盘都行）→ 点开 → 允许「安装未知应用」→ 安装。
  首次打开是空对话，点「去设置」填接口地址、Key、模型 ID，点「测试连接」显示连接正常就能用。

七、能改什么
  界面文案和配色：devdock-app/src/index.css 与 tailwind.config.js
  场景快捷提示：devdock-app/src/lib/scenes.ts
  系统提示词：devdock-app/src/lib/prompt.ts
  接口请求逻辑：devdock-app/src/lib/api.ts
  改完重新 build，再跑一次 build.sh 出新 apk。


八、本地模型（Ornith-1.5-9B 无审查）
  安卓版：设置里选「本地模型 Ornith-1.5-9B 无审查」已预置好，不用填 Key。
  点下载把模型（Ornith-1.5-9B-uncensored.Q4_K_M.gguf，5.63 GB）下到 App 私有目录，
  支持断点续传，主源 Hugging Face、失败自动切 hf-mirror。建议 12GB+ 内存手机、Wi-Fi 下载。
  构建 APK 时要带本地推理：装 Android NDK + CMake，git clone llama.cpp 到
  devdock-android/cpp/llama.cpp（需支持 qwen35 架构的新版），设 ANDROID_NDK_HOME 后跑 build.sh；
  缺这些也能出包，只是本地模型会提示推理库未编译。
  网页版：打开页面选中本地模型会自动加载 WebLLM 模型 Hermes-3-8B（WebGPU），
  与安卓 Ornith 不是同一个模型——Ornith 只有 GGUF 版、没有浏览器能跑的 MLC 编译版。
  桌面 Chrome/Edge 较稳；手机浏览器多半跑不动，会降级 Qwen3-4B 或明确报错。
  换签名证书后旧版须先卸载再装（见签名说明）。

注：仓库未包含二进制图标文件（devdock-android/**/mipmap-*/ic_launcher*.png、devdock-app/public/icon-*.png 等），本地构建时请自行补图标资源。
