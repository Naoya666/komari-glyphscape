# 字景 · Glyphscape (Komari)

[![License](https://img.shields.io/github/license/Naoya666/komari-glyphscape?style=flat-square&color=5f8a52)](LICENSE)
[![Komari](https://img.shields.io/badge/Komari-%E7%9B%91%E6%8E%A7%E4%B8%BB%E9%A2%98-2f5a92?style=flat-square)](https://github.com/komari-monitor/komari)

[Komari](https://github.com/komari-monitor/komari) 监控状态页主题：页首嵌一片可随时切换的字符场景（**锦鲤池塘** / **幽灵鬼域**），随场景联动配色与图标，配有可交互点阵地球仪、卡片三网延迟色块、双币种成本折算与详情页监控图表。

> 本仓库是 [Ethan2258/monitor-theme-Glyphscape](https://github.com/Ethan2258/monitor-theme-Glyphscape)（原 Monitor 探针主题）向 Komari 的移植版。视觉与交互完整保留，数据层已改为对接 Komari 的 `/api/nodes` + WebSocket `/api/clients` + `/api/records/*`。主题标识 `glyphscape`。

![字景 · Glyphscape 主题封面](screenshots/cover.png)

## 核心特性

- **双字符场景，随时切换或收起**：字符角色只在页首范围活动，游过文字、卡片与图标下方会自动退让或变淡，下方节点卡片读数不受干扰；浏览器标签页图标与页头站名图标随场景切换，收起时恢复默认图标与配色（站长自己上传的站点图标除外）。
- **场景配色与丝滑切换**：锦鲤配暖纸与暖墨，幽灵配灰绿阴天与无月长夜。切换场景或深浅色时，旧页面化作快照淡出，只动透明度；切换场景时下方列表平滑移到新位置，进出节点详情页同样淡入淡出，总览网速数字平滑滚动。
- **点阵地球仪**：陆地由细密墨点构成，节点所在国家标以彩色脉动珠子（锦鲤为赤陶橙、幽灵为冷蓝），支持拖拽旋转；点击珠子或下方地区标签即可按地区筛选。
- **人民币 / 美元实时折算**：总览统计月均支出与剩余价值合计（主要货币在上、另一种在下），卡片与详情页按选定货币标价并支持悬停查看原价。汇率每日自动从三个公开源取最新一日汇率（长开页面每小时检查一次），也可关闭以禁用第三方请求。
- **三网延迟**：节点卡片底部列出电信、联通、移动（或站长指定的探测点）的当前延迟、最近一段时间的色块条（绿 `<100 ms`、黄 `100–250 ms`、红 `≥250 ms` 或超时，悬停单格可查看时段与数值）和丢包率，点击延迟区直达节点详情页「网络延迟」图表，列表支持按延迟排序。需在 Komari 后台创建 ping 任务（见下方「三网延迟配置」）。
- **筛选、双视图与详情页**：支持分组标签与「离线 / 流量预警 / 即将到期」状态快捷筛选，提供关键词搜索、10 种排序（含按延迟排序）与卡片 / 表格双视图切换；节点详情页包含在线率条、CPU 峰值带、内存与 Swap、实时网速、硬盘、TCP/UDP 连接数与进程数，以及带削峰与探测开关的多线延迟曲线。
- **本地缓存与快速呈现**：本地缓存最近状态与配置，刷新页面时首帧直接呈现。

## 场景与截图

| | 锦鲤池塘（`pond`） | 幽灵鬼域（`wraith`） |
|---|---|---|
| 交互玩法 | 字符锦鲤在页首游动，点击空白水面撒鱼食吸引鱼群 | 幽灵在坟地上空飘荡，鼠标悬停时围拢，点击一下会被惊散 |
| 浅色外观 | 暖纸 | 雾白的灰绿阴天 |
| 深色外观 | 暖墨 | 没有月亮的长夜 |
| 字符引擎 | [ascii-pond](https://github.com/stqfdyr/ascii-pond) | [ascii-ghost](https://github.com/Ethan2258/ascii-ghost) |

| 锦鲤池塘（浅色） | 幽灵鬼域（浅色） |
|---|---|
| ![锦鲤池塘场景](screenshots/scene-pond.png) | ![幽灵鬼域浅色场景](screenshots/scene-wraith.png) |
| **幽灵鬼域（深色）** | **节点详情页** |
| ![幽灵鬼域深色场景](screenshots/scene-wraith-dark.png) | ![节点详情页](screenshots/node-detail.png) |

**卡片三网延迟**

![卡片三网延迟](screenshots/latency.png)

## 安装与更新

### 从 GitHub 导入（推荐）

Komari 后台 **主题管理 → 导入主题**，填入仓库地址即可，Komari 会自动拉取最新 Release 的主题包安装：

```text
https://github.com/Naoya666/komari-glyphscape
```

之后有新版本，在主题卡片点「更新」即可， Komari 会再次从最新 Release 拉取。

### 手动上传

在 Komari 后台 **主题管理** 上传安装包 `komari-glyphscape-theme.zip`，设为当前主题即可。安装包可从 [Releases](https://github.com/Naoya666/komari-glyphscape/releases/latest) 下载，或自行构建：

```bash
npm ci
npm run pack:komari   # 构建并打包生成 komari-glyphscape-theme.zip
```

> ⚠️ 请上传 `komari-glyphscape-theme.zip`，不要上传 `glyphscape-source.zip`（那是源码包，里面没有 `komari-theme.json`，会报「主题配置文件不存在」）。

主题静态资源由 Komari 挂载在 `/themes/glyphscape/` 下，同时通过其 SPA 回退映射到站点根路径（`/assets/...`、`/flags/...`、`/boot.js`），因此主题内的绝对路径引用可正常工作。

### 地区显示与 GeoIP

地球仪位置点、国旗和地区筛选芯片来自节点的 `region` 字段。Komari 的 GeoIP 会在节点上报时按 IP 把 `region` 写成国旗 emoji（如 🇭🇰），主题会自动转换回 ISO 代码。请在 Komari 后台开启 **GeoIP**，否则 `region` 为空、地图上不会有位置点。若你手动填写地区，写 ISO 两位码（如 `HK`、`US`）或常见中文/英文名称均可识别。

## 主题设置

所有配置项在 Komari 主题设置中调整，保存后刷新公开页生效（设置公开可读，只控制展示不管权限）：

| 设置项 | 默认值 | 说明 |
|---|---|---|
| 公告 | 空 | 显示在页首，纯文本 |
| 显示总览 / 地球仪 / 搜索与排序 | 开 | 各自独立开关 |
| 默认配色 | 跟随系统 | 可设为跟随系统、浅色或深色；访客手动切换后以其选择为准 |
| 页脚文字 | 空 | 显示在页面底部 |
| 显示价格 | 开 | 卡片和详情页的价格与剩余价值 |
| 显示月均支出 | 开 | 总览里的月均支出与剩余价值合计 |
| 主要货币 | 人民币 | 合计与折算以它为主，另一种写在旁边（人民币 / 美元） |
| 实时汇率 | 开 | 关闭后使用内置参考汇率，页面不向第三方发请求 |
| 显示三网延迟 | 开 | 卡片底部、详情页信息栏和表格视图显示延迟；需在 Komari 配置 ping 任务（见下方） |
| 显示的探测点 | 空 | 按名称用逗号分隔，如「电信,联通,移动」；留空自动匹配含电信、联通、移动（或 CT/CU/CM）的任务 |
| 色块时间范围 | 最近 1 小时 | 卡片色块条覆盖的时间：1 / 6 / 24 小时 |
| 显示背景场景 | 开 | 关闭后不渲染页首场景；开启时访客可在页头切换「锦鲤 / 幽灵 / 收起」 |
| 默认场景 | 锦鲤池塘 | 锦鲤池塘或幽灵鬼域，各自对应一套浅/深色配色；访客自选优先于默认 |
| 允许投喂 / 锦鲤数量 | 开 / 按窗口大小 | 仅对锦鲤池塘有效 |

### 三网延迟配置

主题默认已开启「显示三网延迟」，当 Komari 尚未配置 ping 任务时，卡片底部的延迟区会自动隐藏。配置步骤：

1. **挑选三网探测目标**：可前往 [Zstatic CDN 节点查询（zstaticcdn.com）](https://www.zstaticcdn.com/) 查找国内电信、联通、移动 TCP 测速节点，也可填写任意自建或公开的 `主机:端口`。
2. **在 Komari 后台创建 ping 任务**：分别为电信、联通、移动创建延迟监控任务。以北京三网为例：

   | 任务名称 | 目标地址（示例，可按需替换） |
   |---|---|
   | `北京电信` | `bj-ct-v4.ip.zstaticcdn.com:80` |
   | `北京联通` | `bj-cu-v4.ip.zstaticcdn.com:80` |
   | `北京移动` | `bj-cm-v4.ip.zstaticcdn.com:80` |

3. **自动识别规则**：任务名称中包含 `电信`、`联通`、`移动`（或 `CT` / `CU` / `CM`）时，主题会自动匹配并按 **电信 → 联通 → 移动** 顺序展示；如需固定自定义顺序或展示其他探测点，可在主题设置「显示的探测点」中用逗号分隔填写任务名称。
4. **生效时间**：保存后等待约 1 分钟各节点上报首批数据，刷新首页即可在卡片底部、表格视图与节点详情页看到延迟色块条、最新延迟和丢包率。

> 提示：第三方公开节点可能因资源调整发生变更，实际可用地址请以 [zstaticcdn.com](https://www.zstaticcdn.com/) 页面最新列表为准。

## 本地开发

```bash
npm ci
npm run dev                      # 本地开发（需指向一个 Komari 实例）
npm run build && npm run lint && npm test   # 构建、静态检查与单元测试
npm run pack:komari              # 构建并打包生成主题安装包
```

陆地位图由 `npm run land` 从 Natural Earth 数据生成并已提交至仓库，日常构建无需重新生成。

## 许可与致谢

本项目基于 MIT 协议开源，见 [LICENSE](LICENSE)。

- 版式与基础实现基于 [monitor-theme-default](https://github.com/monitor-probe/monitor-theme-default)
- 原版主题 [Ethan2258/monitor-theme-Glyphscape](https://github.com/Ethan2258/monitor-theme-Glyphscape)
- 锦鲤池塘引擎来自 [ascii-pond](https://github.com/stqfdyr/ascii-pond)
- 幽灵鬼域引擎来自 [ascii-ghost](https://github.com/Ethan2258/ascii-ghost)
- 其他第三方声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)
