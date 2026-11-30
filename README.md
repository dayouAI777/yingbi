# 抛硬币 Toss a Coin

安卓自用抛硬币 App。原生 WebView 壳 + 纯前端实现，完全离线可用。

## 功能

- 真实硬币照片：人民币壹元（2019 版）、美元壹元、欧元壹元、英镑壹镑
- **自定义硬币**：上传正反面照片，拖动取景、滑块缩放，保存到手机会话本地
- 连抛次数 / 每次枚数可调
- **刮刮乐开奖**：抛完不直接给结果，手指刮开才揭晓
- 正面 / 反面次数统计 + 投币记录
- 应用内检查更新：找到新版本 → App 内下载 → 自动拉起系统安装器

## 更新源

`version.json` 是本项目的版本清单，App 用它判断是否有新版本：

- 主源：`https://gitee.com/dayouAI777/toss-a-coin/raw/master/version.json`
- 备用：GitHub 同名仓库

APK 发布在 Releases 中，文件名固定为 `coinflip.apk`。

## 目录结构

```
www/            前端（HTML/CSS/JS + 硬币图）
android/        Android 壳工程（WebView）
tools/          构建与发版脚本
version.json    版本清单
```

## 构建

```bash
bash tools/build_apk.sh
```

产物：`投硬币_v<版本>.apk`
