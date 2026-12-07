---
title: "【AIGC】米家摄像头接 HA 为什么只能看不能流：从 vivo 智能生活到 go2rtc 的三档真相"
date: 2026-12-06T21:20:00+08:00
lastmod: 2026-12-07T20:05:00+08:00
draft: false
tags: ["AIGC", "米家", "Home Assistant", "vivo", "摄像头", "go2rtc"]
categories: ["折腾记录"]
---

## 一、一句话结论：三段链路，各自卡住一件事

> 米家设备 →（E2E 加密）→ 米家云/App 是第一段，画面只在这里解密；HA（旧手机 Termux）→（vivohomebridge）→ vivo 便捷控家 是第二、三段，能搬的只有控制类实体，搬不过去的永远是视频流。所以「vivo 上只有开关」不是 vivo 阉割，而是这条链路在米家侧就已经断了。

拆开说，三段各限制一件事：

- **米家段**：实时流端到端加密，只在米家 App 内解密——任何第三方（包括官方 HA 集成）按设计都拿不到画面。
- **HA 段**：能拿到控制与状态实体（米家这一路 45 个），但拿不到视频实体；而且它跑在旧手机 Termux 里，形态上的坑比功能上的坑更多。
- **vivo 段**：`vivohomebridge` 是 HA → vivo 的单向桥，只把 HA 已有实体镜像成 vivo 设备；HA 没有的东西，vivo 不会凭空有。

这篇就按这条主线走：先说链路长什么样，再逐段拆开（米家为什么给不了、HA 怎么在旧手机上搭起来、vivo 拿到的究竟是什么），最后回答「为什么只能看不能流」和「想要画面还能怎么办」。

确定性口径先说清：「拿不到视频流」是官方维护者原话（文档级实测）；HA 侧数据来自作者自己的实例（2026-12-06）；go2rtc 对具体机型能否拉流属待验证，文中不下成功结论。

## 二、这条链路长什么样：两条并行路径，只有一个断点

把整条链路画成两条并行路径，断点只有一个，但它决定了下游所有段的上限。

看画面这条路：设备到云这一段是通的，云到第三方这一段永远不通。

```
米家设备  →(E2E 加密)→  米家云  →  米家 App（唯一解密点）
                                    ✗ 断在这里：HA 拿不到视频流
```

只遥控是另一条独立路径，它搬运的是「控制」，不是「画面」：

```
HA（旧手机 Termux）  →(vivohomebridge)→  vivo 便捷控家（HA 中控）
```

两条路径的形状不一样：

- **看画面**：`手机 → 米家 App → 米家云`。画面在设备侧加密、云端也解不开，只有米家 App 持有密钥。
- **只遥控**：`HA（有实体 / 无视频流） → vivohomebridge → vivo「HA 中控」`。vivo 侧看到的是 HA 里已有的实体，不是米家的设备。

![图1 两条链路对比](/images/mijia-ha-vivo/fig1-arch-comparison.png)

> 图 1 是示意图（我画的），不是实拍。

图里红框那句就是断点：视频流被 E2E 加密挡在米家侧，HA 拿不到，所以下游的 vivo 也拿不到。

补充一句：**vivo App 里能调开关，是因为它写回的是 HA 的实体**（如 `xiaomi_miot` 的 switch），不是直连米家。

下面按三段的顺序拆：第一段讲米家为什么给不了，第二段讲 HA 在旧手机上到底怎么搭起来（全文技术核心），第三段讲 vivo 拿到的究竟是什么。

## 三、第一段：米家侧——实时流端到端加密，只在米家 App 内解密

不是你没配好，是设计上就不给。

小米官方 HA 集成 `XiaoMi/ha_xiaomi_home` 的维护者在 Discussion #78 里原话是：

> "does not support getting videos or pictures from the camera by design. This function will never be implemented."

给出的原因是：

> "the stream is encrypted e2e, can only be decrypted at the Mi Home app"

翻成中文：视频/图片是端到端加密的，只有米家 App 能解密，所以这个功能按设计永不实现。这句话是整篇文章的地基——任何「官方集成能出画面」的说法都与此冲突。

- 集成仓库：<https://github.com/XiaoMi/ha_xiaomi_home>
- 原贴 Discussion #78：<https://github.com/XiaoMi/ha_xiaomi_home/discussions/78>

确定性：维护者公开原话，属「官方文档级」结论，不是推断。

为什么会这么设计（推断，未验官方说明）：摄像头画面是最敏感的家庭隐私数据，端到端加密意味着连云端都解不开，只在用户手机里解密，能最大程度避免中间环节泄露。代价就是任何第三方平台都拿不到流——这不是懒，是安全模型的必然结果。

这一段还顺带解释了一个反直觉的点：**能控制不等于能看画面**。

- **控制类**：开关、云台转动、隐私模式、夜视开关——这些是指令，不含视频内容，桥接层可以转发。
- **媒体类**：实时画面、录像回放——这些是加密流，只有持有密钥的米家 App 能解。

所以「控制能用、画面不能」在米家这套体系里是两件事，这也决定了后面 HA 里能接进来的东西只有前者。顺带说清设备本身：本文这台是小米智能摄像机 `chuangmi.camera.ipc009`（创米代工），功能完整、不是被阉割的版本，看不了 HA 纯粹是「加密 + 官方不做」的产品策略，与硬件能力无关。

## 四、第二段：HA 侧（旧手机 + Termux）——整条链路的技术核心

> 这一节只记录我们在这台旧手机上真实踩过的坑，不写成教程，也不保证照着能一次成功。它回答的是「为什么难」和「我们最后怎么绕过去」。

为什么值得单独用一节：这条链路上，米家侧是产品策略（改不了），vivo 侧是单向镜像（没什么可配），只有 HA 侧是真正「自己搭」的一段——它的形态限制直接决定了后面能看到什么、看不到什么。

### 4.1 为什么用旧手机：闲置、常开、省电，代价是没有 Docker

用旧手机的理由很朴素：手里正好有闲置设备、能长期插电常开、功耗比 PC 低。但它付出的代价是形态上的：**Android 上既没有 Docker，也没有 Supervisor**。

于是 HA 的 add-on 生态在这里整段缺席：Mosquitto、ESPHome、File editor 这些常见 add-on 一个都装不了。可行的形态只有一个——Termux 里用 proot 起一个 Ubuntu，再在 Ubuntu 里跑 HA Core。

这意味着两件事：

- 所有 add-on 提供的便利都要自己用别的方式补，或者干脆不要。
- 开机自启没有 runit/systemd 可依赖，只能靠 termux-boot 的钩子：`.termux/boot/start-ha`。

一句话：这是「用时间换硬件」的方案，不是「更便宜的官方方案」。

### 4.2 最坑的一条：musl 链接的 Python 装不上 PyPI 的 manylinux wheel

**症状**：前端能启动，日志里却反复出现某个 Python 模块 import 失败；`pip install` 有的包能装、有的装不上，装上了也可能在运行期崩。

**定位**：根因不在包，而在这套 Python 的链接方式：

- 解释器：`/lib/ld-musl-aarch64.so.1`
- Python：`/root/ha-musl/bin/python`

也就是说，它**不是常见的 glibc 链接，而是 musl 链接**。而 PyPI 上 `pymicro-vad`、`pyspeex-noise` 只提供 manylinux（也就是 glibc）wheel。直接 `pip install` 要么找不到匹配的 wheel，要么装上一个在 musl 下根本加载不起来的 `.so`。

更隐蔽的是「源码编译」这条看似正确的路：用系统自带的 g++ 编出来的 `.so`，在 musl 环境里会因为 `libstdc++.so.6` 和两套 libc 不兼容而加载失败。报错不一定直接说 libc，往往表现为 import 失败或运行期崩溃——这就是为什么很多人会误判成「包本身有 bug」。

### 4.3 解法：用 zig 自带的 musl 工具链做交叉编译

绕过去的办法是不用系统 g++，改用 zig 当交叉编译器——zig 自带 musl 交叉工具链，产物天然链 musl。（为什么 zig 能做到，见第九节 FAQ。）

```bash
pip install ziglang
```

然后写两个包装脚本 `/root/zigcc`、`/root/zigcxx`。除了调用 zig，还要顺带过滤掉 zig 的 lld 不认的参数，典型的是 `-Wl,--exclude-libs,ALL`。

```bash
export CC=/root/zigcc
export CXX=/root/zigcxx
export LDSHARED="/root/zigcxx -shared"
```

再按 HA manifest 里锁定的精确版本编译并安装，不要用「最新版」：

```bash
pip install --no-binary :all: pymicro-vad==1.0.1 pyspeex-noise==1.0.2
```

验收标准不是「装上了」，而是两条硬指标：

- 产物的 `NEEDED` 里是 `libc.so`（musl），不是 `libc.so.6`。
- 用 `readelf` 查，GLIBC 相关符号为 0 个。

装完这一步，症状才会真正消失；只装一半的话，下一节的症状链条会原样重演。

### 4.4 症状链条：前端卡 Loading data，但 API 和 WS 都正常

这套问题的表象很有迷惑性，必须把整条症状链走一遍才定位得到：

- 前端一直停在 `Loading data`。
- `/api/` 能通，WebSocket 也能连——所以很容易误判成「前端 bug」。
- 但 WS 的 `get_services` 返回 `unknown_error`。
- `error_log` 里能看到 `assist_pipeline/audio_enhancer.py` 的 `ModuleNotFoundError`。

链条读法：前端启动时第一个大调用是 `get_services`，它挂在 Python import 上 → 前端拿不到服务列表 → 一直停在 `Loading data`。所以「页面卡住」看起来像网络或前端问题，实际是依赖问题。

关键教训是：**只装一个包不够**。`audio_enhancer.py` 同时 import 两个包，装完一个只会把报错从 A 换成 B，前端依旧卡住。必须两个都按上面 musl 的方式装好。

### 4.5 重启与自启：没有服务管理器，只能手动优雅退出

**症状**：改完代码，发现没有 `systemctl restart` 可用；重启方式不统一，经常出现「起了两个进程」或者「旧进程还占着端口」。

**定位**：这套形态里没有 systemd/runit，进程管理全靠自己。

**解法**是三步：

1）找到进程 PID，`kill -TERM <pid>`，等它自己优雅退出（别直接 `-9`）。

2）再重新拉起：

```bash
setsid nohup bash ~/ha-musl-start.sh >> ~/ha-musl-prod.log 2>&1 &
```

3）开机自启脚本是独立的一份（termux-boot 的 `.termux/boot/start-ha`），改代码、改启动参数都不会自动同步到它，别忘了它也要跟着改。

### 4.6 其它坑：不致命，但会让人误判

这一类问题不会直接让 HA 挂掉，但会让人得出错误结论：

- **libturbojpeg 缺失**：症状是摄像头快照功能降级；定位是依赖库缺失，不是摄像头坏了；解法是补库或接受降级，别据此判断「设备不支持 HA」。
- **Android 电池优化杀进程**：症状是跑着跑着 HA 就没了；定位是系统后台限制；解法是把 Termux 加入电池优化白名单。
- **内存和存储吃紧**：症状是同时跑几个服务就卡；定位是旧手机硬件上限；解法是别指望在它上面同时跑 add-on 替代品和数据库重活。

这一段装完之后，HA 里到底有什么？米家这一路接进来 45 个可读实体（sensor / switch / number / light / camera…），但**摄像机只有控制与状态，没有可用视频流**。下面这张图是作者 HA 里那台摄像机实体的真实属性（token / URL 已打码）：

![图2 HA 里米家接进来的摄像机实体：只有控制与状态](/images/mijia-ha-vivo/ha-camera-detail.png)

> 图 2 是真实数据（作者 HA，2026-12-06），已脱敏。`camera.chuangmi_ipc009_9517_camera_control` 状态 `idle`、`supported_features=0`，属性里的 m3u8 地址和 token 都要米家密钥解密，HA 侧播不了。

## 五、第三段：vivo 侧——vivohomebridge 是 HA → vivo 的单向桥

这一段最容易被说反。很多人（包括本文初稿）会把链路说成 `vivo → HA → 米家` 三段式，**方向是反的**。真实方向是：

```
HA（已有实体，如 xiaomi_miot 的 switch）  →  vivohomebridge（HA 集成）  →  vivo「HA 中控」/ 便捷控家（遥控面板）
```

依据来自上游仓 [vivo/ha_vivohomebridge](https://github.com/vivo/ha_vivohomebridge)（本轮实查，装的是 `2026.09.22.1790076481`）：仓库里**没有任何实体平台模块**（没有 `switch.py`、`light.py`、`sensor.py`），`VBridgeEntity` 不是 `Entity` 子类，`__init__.py` 里也没有 `async_add_entities`。

它靠 `vmodel.py` 用 `entity_registry.async_get(entity_id)` **读取 HA 已有实体**，再转成 vivo 的设备模型推给手机。也就是说，它在 HA 里是「**消费**实体」，不是「**生产**实体」。

这解释了实体注册表里为什么 `platform == vivohomebridge` 的条目是 **0 条**——不是被禁用，是**根本不存在**，这属于正常设计。

作者实例里的数字可以佐证：这个集成登记了 **21 台设备镜像**（hub 自身 1 台 + 20 台从 HA 实体同步出去的源设备：电热毯 `xiaomi.plug.04` ×14、摄像机 `chuangmi.camera.ipc009` ×5，以及 1 台「备份 状态」sensor、model=`Home Assistant Backup`）；配置项 `HA中控` 的 `state=loaded`、`reason` 为空，21 台镜像的 `disabled_by` 全部为 `null`。

最硬的一条反证：那台「备份 状态」是 **HA 自己的备份实体**，反向桥（vivo → HA）根本不可能产生「HA 自己的备份实体」。所以方向只能是 `HA → vivo`。

于是正确的因果链是：

**HA 里有实体 → vivohomebridge 把它们同步到 vivo 的「HA 中控」面板 → 用户在 vivo App 里点开关，实际是写回 HA。**

所以 vivo 上「只有开关、没有画面」，是因为 **HA 这一侧本来就只有摄像机的控制类 switch、没有视频流**（米家 E2E 加密，见第三节），vivo 只是如实呈现了 HA 有的东西——不是 vivo 阉割。

反过来说，若想把 vivo 设备弄进 HA，这个集成做不到：它的方向就是 `HA → vivo`；要把设备搬进 HA 得靠设备本身的集成（例如 `xiaomi_miot`）。

数据怎么取的：给 HA 配一个长期访问令牌后，`GET /api/states` 直接返回全量实体；哪个集成拥有哪些实体 / 设备，再用 WebSocket 的实体（`config/entity_registry/list`）、设备（`config/device_registry/list`）、配置项（`config/entries/get`）注册表核对，不是靠实体名猜的。上游集成版本为 `2026.09.22.1790076481`。

## 六、为什么只能看不能流：三处归因，一处断点

把「看不到画面」拆到三段上，每段各有一个明确原因：

- **米家侧（根因）**：实时流端到端加密，只在米家 App 内解密。维护者原话是 "the stream is encrypted e2e, can only be decrypted at the Mi Home app"，并明确 "This function will never be implemented."。这一段决定了下游永远拿不到流。
- **HA 侧（承接不了）**：官方集成按设计不提供视频/图片实体；作者实例里米家只接进 45 个可读实体，摄像机只有控制与状态（状态 `idle`、`supported_features=0`）。即便米家愿意给，HA 侧也没有对应的视频实体可挂。
- **vivo 侧（只是镜像）**：`vivohomebridge` 是单向桥，只搬运 HA 已有实体；HA 没有视频流，vivo 就不可能显示画面。这一层没有任何「解码」或「拉流」能力。

结论：断点只有一处（米家 E2E），但它决定后两段的上限。反过来看，「vivo 只有开关」不是最后一段的问题，而是第一段就注定了。

也可以用一句话判断归属：**画面问题归米家，实体问题归 HA，显示问题归 vivo**——三段各管一段，别把锅扣错。

## 七、想要画面、或者想进 HA：三条路

三条路解决的不是同一个问题，先看清各自解决什么，再决定要不要动手。

### 7.1 只想看画面：米家 App（唯一开箱即用）

- 这是唯一「开箱即用能看画面」的路径，因为密钥只在这里。
- 代价：画面不进 HA，做不了「有人按门铃自动截图推送到 HA」这类联动。

### 7.2 想让 HA 也出画面：go2rtc 的 xiaomi 模块（要试）

既然官方不给出流，社区的另一条路是**自己向米家云拉流**：用 `AlexxIT/go2rtc` 的 **xiaomi 模块**（**1.9.13+**）把流取出来，再喂给 HA。

```
米家云  →  go2rtc（xiaomi 模块）  →  Home Assistant
```

![图3 go2rtc 拉流方案](/images/mijia-ha-vivo/fig3-go2rtc-flow.png)

> 图 3 是示意图，不是实拍。

一个**示意性**的配置骨架（字段以 go2rtc 官方文档为准，别照抄当成品）：

```yaml
# 仅示意：go2rtc 的 xiaomi 源写法以官方文档为准
streams:
  mi_camera:
    - "xiaomi://<设备did>:<token>@<地址>"   # 占位，实际字段见 go2rtc 文档
```

几个必须说清的点：

1. **go2rtc 是第三方开源项目，非小米官方支持**。能通，说明你这条机型/固件能取到流；不能通，通常就是机型或固件不支持，不代表设备坏了。
2. **较老 1080P 机型不一定在已实测支持列表里**，要自己试。本文这台 `ipc009` 属于「值得试」的一类，不保证成功。
3. 只有 go2rtc 真的取到流之后，**HA 里才有画面可看**；否则 HA 里依旧只有控制属性。
4. 仓库：<https://github.com/AlexxIT/go2rtc>

确定性：go2rtc 存在 xiaomi 模块、需要 1.9.13+ 是实查；「`ipc009` 能否成功」属待验证，本文不做成功承诺。

### 7.3 想让蓝牙设备也进 HA：ESP32 做 BLE proxy

旧手机上还有个隐性缺口：**手机上没有 HA 原生的蓝牙栈**，别指望插上蓝牙设备就能用。

- **症状**：蓝牙设备在 HA 里根本发现不了。
- **定位**：HA 的蓝牙集成需要主机侧蓝牙适配器，Android + Termux + proot 这套形态给不了。
- **解法**：用一块 ESP32 跑 ESPHome 的 `bluetooth_proxy`，把 BLE 设备通过 Wi-Fi 代理回 HA，文档见 <https://esphome.io/components/bluetooth_proxy.html>。

所以这条链路上「蓝牙要不要接」不是 HA 的事，而是「你愿不愿意再加一块板子」的事。

## 八、三档结论：一句话判断你现在在哪档

把「能不能接」分成三档，先对号入座，再决定要不要折腾：

![图4 三档结论](/images/mijia-ha-vivo/fig2-three-tier.png)

> 图 4 是示意图，不是实拍。

- **① 开箱即用**：官方集成直接出视频/画面。本款设备 ✗ 不在这档——官方明确不做视频/图片。
- **② 要折腾**：go2rtc 拉流或破解，较老 1080P 机型要试。本款 ✓ 画面只能靠这条路；控制属性可以由 vivo「HA 中控」遥控（`HA → vivo` 单向同步）。
- **③ 只能看原厂 App**：开关、隐私模式只能在米家 App / vivo 智能生活里点。本款 ✓ vivo 智能生活就是这一档。

一句话：**这款摄像头落在②和③之间**——画面只在原厂 App（③），想进 HA 得自己折腾拉流（②）。

## 九、FAQ：三个最容易被误判的问题

### 9.1 vivo 上只显示开关，是 vivo 把功能阉割了吗？

不是。方向是 `HA → vivo` 单向同步，vivo 侧拿到的是 HA 里已有的东西；HA 这一侧对这台摄像头本来就只有控制类 switch、没有视频流（米家 E2E 加密），所以 vivo 只能显示开关。想让 vivo 出画面，得先让 HA 拿到画面（go2rtc 拉流），这道题不归 vivo 管。

另一个常见疑惑是「为什么 vivo 侧只看到设备、看不到实体明细」：`vivohomebridge` 在实体注册表里 0 条，它消费实体而不生产实体，设备镜像只是它推给手机的载体。

### 9.2 HA 里看不到 vivo 的实体，是桥坏了吗？

不是，是方向理解反了。`vivohomebridge` 是 HA 的一个集成，但它的职责是「把 HA 实体推给 vivo」，不是「把 vivo 设备拉进 HA」。所以：

- 你在 HA 的集成页里能看到 `HA中控` 这个配置项（`state=loaded`），这是正常的。
- 你在实体列表里搜 `vivohomebridge` 会得到 0 条，这也是正常的。
- 想把 vivo 设备搬进 HA，得用设备本身的集成（例如 `xiaomi_miot`），不是这个桥。

### 9.3 为什么 zig 能解决 musl 的问题？

因为问题从来不是「代码要改」，而是「产物链错 libc」。系统 g++ 默认按 glibc 编，产出的 `.so` 需要 `libstdc++.so.6` 和 glibc 符号；而 musl 环境里没有那套 glibc，于是加载失败。zig 自带一整套 musl 交叉工具链（连 libc 一起提供），把它当 CC/CXX 时，产物天然链接 musl 的 `libc.so`，`readelf` 查不到 GLIBC 符号——问题就从「兼容性」变成了「编译参数」。

代价是要处理 zig 的 lld 与 setuptools 传参不兼容（例如 `-Wl,--exclude-libs,ALL` 要过滤掉），以及必须按 manifest 锁定精确版本编译，否则版本漂移会把已解决的问题重新变回 import 失败。

## 十、已知问题与参考链接

### 10.1 已知问题（本机环境）

这套 HA 本机环境缺 `pymicro_vad`，会导致前端 `get_services` 失败、页面卡在 **Loading data**。它**不影响 vivo 桥**：`vivohomebridge` 走的是 `py_vhome` 的 websocket 通道，不经过前端这个 `get_services` 调用。

换句话说：**页面卡住不等于桥断了**。判断桥是否正常，看配置项状态和设备镜像数量，不要看首页能不能打开。

### 10.2 参考链接

1. XiaoMi/ha_xiaomi_home（官方 HA 集成）：<https://github.com/XiaoMi/ha_xiaomi_home>
2. Discussion #78（视频/图片「by design 永不支持」原话）：<https://github.com/XiaoMi/ha_xiaomi_home/discussions/78>
3. AlexxIT/go2rtc（xiaomi 模块）：<https://github.com/AlexxIT/go2rtc>
4. Home Assistant 官网：<https://www.home-assistant.io/>
5. vivo/ha_vivohomebridge（HA → vivo 单向桥，上游仓）：<https://github.com/vivo/ha_vivohomebridge>
6. ESPHome 蓝牙代理（bluetooth_proxy）：<https://esphome.io/components/bluetooth_proxy.html>
7. 小米智能摄像机产品页（示例）：<https://home.mi.com/views/introduction.html?region=cn&pdid=73488&model=chuangmi.camera.049a01>
8. 创米（Imilab）官网：<https://www.imilab.com/>
9. vivo 官网：<https://www.vivo.com.cn/>

图片说明：图 1、图 3、图 4 为示意图（我绘制，用于架构/流程说明）；图 2 为作者 HA 真实数据生成的脱敏截图（白底、等宽），不含真实个人信息。