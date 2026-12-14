# 间作 · 户型建模与装修 Agent 技术对比

> 这份对比保留了前一版的源码调研与测试口径。当前工作室的识别、自动布置和风格导出结果见[本轮代码审查](REVIEW.md)。

审查日期为 2026-12-12。对照组为工作室首版 [0e3c008](https://github.com/tohnee/fangwu-fuyuan-zhuangxiu/tree/0e3c0080a2570e3a8f54ad25aeb607d94b081164/agent)。八个外部仓库均按当日默认分支的具体提交查阅，链接固定到代码行。外部项目按源码与文档评估。实际运行与前后对照只针对间作，未运行第三方模型或下载其权重、数据集、家具资产。

## 哪些方案值得用

对于已经有户型图的住户，第一步要确保尺寸和门窗可信。第二步要能看见家具是否占道。最后才有条件判断同一空间里的两种风格哪种合适。沿着这三个任务，选择了下列八个组件或产品做对照。

| 项目与版本 | 输入、表示和可核查的行为 | 与间作的差距及取舍 | 代码证据与仓库许可 |
| --- | --- | --- | --- |
| CubiCasa5K · c344402 | 分别使用墙交点热图、房间及图标的分割结果。后处理先构墙，再找开口、合并房间，按类别算像素交并比。 | 间作本地只从深色水平和竖直线估计墙与矩形房间，缺少语义标注。保留模型层和房间推断层的区别。门洞的临时闭合只用于分区。 | [后处理](https://github.com/CubiCasa/CubiCasa5k/blob/c34440266665a11f4484eb06cd2e4b7d72ad76c1/floortrans/post_prosessing.py#L350-L403) · [评估](https://github.com/CubiCasa/CubiCasa5k/blob/c34440266665a11f4484eb06cd2e4b7d72ad76c1/floortrans/metrics.py#L16-L55) · [CC BY-NC 4.0](https://github.com/CubiCasa/CubiCasa5k/blob/c34440266665a11f4484eb06cd2e4b7d72ad76c1/LICENSE) |
| Yytsi/floorplan-to-3d · ccc1972 | 分割地面、墙、门、窗，保留长宽比；按类别提取轮廓及内环并简化，送入浏览器渲染。 | 最接近“户型图到立体查看”。间作优先保留可编辑墙段和原图坐标，按原图宽高比换算斜向尺寸。异形房间、洞中洞和斜墙自动分割仍有差距。 | [模型与浏览器](https://github.com/Yytsi/floorplan-to-3d/blob/ccc19723d98b097b521b8289287c5143e535df0d/README.md#L34-L40) · [轮廓](https://github.com/Yytsi/floorplan-to-3d/blob/ccc19723d98b097b521b8289287c5143e535df0d/src/buildingcv/extract_polygons.py#L78-L122) · [MIT](https://github.com/Yytsi/floorplan-to-3d/blob/ccc19723d98b097b521b8289287c5143e535df0d/LICENSE) |
| furnishup/blueprint3d · cac8b62 | 角点和边组成平面图，从闭环找房间。家具移动时检查中心和轮廓是否越界。该提交的家具之间相交检查处在注释内。 | 间作的房间是独立矩形，改墙后仍需同步调整房间。采用单独的越界和物体间检查，使两类错误在界面上可辨认。 | [闭环](https://github.com/furnishup/BluePrint3D/blob/cac8b62c1a3839e929334bdc125bf8a74866be9e/src/model/floorplan.ts#L370-L487) · [移动检查](https://github.com/furnishup/BluePrint3D/blob/cac8b62c1a3839e929334bdc125bf8a74866be9e/src/items/floor_item.ts#L44-L80) · [MIT](https://github.com/furnishup/BluePrint3D/blob/cac8b62c1a3839e929334bdc125bf8a74866be9e/LICENSE.txt) |
| laanlabs/openPlan3D · 05e792b | 用已知距离换算底图比例，支持旋转对齐。门窗基于宿主墙的位置和宽度，按开口区间计算可见墙段，房间计算会拆分交点。 | 对间作最直接的启发是两点标定和原墙切分。间作用线段保存结果，旧 JSON 可读。曲线墙、门窗跟随整墙移动、按拓扑重算房间仍需更丰富的数据模型。 | [标定](https://github.com/laanlabs/openPlan3D/blob/05e792bdbb378dd32e9fbe024636d8cea7a7d13d/src/lib/utils/backgroundImageFit.ts#L56-L80) · [开口](https://github.com/laanlabs/openPlan3D/blob/05e792bdbb378dd32e9fbe024636d8cea7a7d13d/src/lib/utils/planOpening.ts#L30-L49) · [房间](https://github.com/laanlabs/openPlan3D/blob/05e792bdbb378dd32e9fbe024636d8cea7a7d13d/src/lib/utils/roomDetection.ts#L23) · [MIT](https://github.com/laanlabs/openPlan3D/blob/05e792bdbb378dd32e9fbe024636d8cea7a7d13d/LICENSE) |
| Julian-Reyes/roomplanner · a9073b6 | 由家具占地与房间轮廓检查越界、旋转相交、门扇扫掠和门口通行区，并区分贴地物与实体。 | 间作能用已有坐标检查越界和重叠。由于没有门轴和开启方向，门洞只使用两侧各 0.60 m 的示意预留区。实际转角及全屋可达性需要另测。 | [检查流程](https://github.com/Julian-Reyes/roomplanner/blob/a9073b69a0e9bc3cb8262d1cf24cf25363a31ca1/src/checks/index.ts#L38-L125) · [此版本未找到许可文件](https://github.com/Julian-Reyes/roomplanner/tree/a9073b69a0e9bc3cb8262d1cf24cf25363a31ca1) |
| allenai/Holodeck · 362b8ed | 用文字约束生成场景，在房间内枚举候选位置，提前为门窗等预留空间，再过滤碰撞。 | 借鉴“先约束、再选位置”。间作在当前户型内按距离搜索，固定其他房间和家具朝向，必要时同时移动两件。保留本地运行，省去场景模拟器及外部家具库。 | [开口占位](https://github.com/allenai/Holodeck/blob/362b8ed948b867b69a72f1f9491f4caa88419bfc/ai2holodeck/generation/floor_objects.py#L215-L266) · [过滤](https://github.com/allenai/Holodeck/blob/362b8ed948b867b69a72f1f9491f4caa88419bfc/ai2holodeck/generation/floor_objects.py#L750-L780) · [Apache-2.0](https://github.com/allenai/Holodeck/blob/362b8ed948b867b69a72f1f9491f4caa88419bfc/LICENSE) |
| KunalMGupta/interioragent · f72f1b6 | 场景描述语言配合资产检索，约束包括重叠、净空、可达性、可见性。视觉反馈和梯度求解分开。 | 最接近装修 Agent 的决策流程。间作把首版占地问题和渲染图一起交给可选的第二轮模型，校验结果后一次提交。当前只支持内置模型，移动家具的确定性工具由用户触发。 | [约束](https://github.com/KunalMGupta/interioragent/blob/f72f1b675c5e9aea93af56e7cfe049c9b456a6b2/IDSDL/constraints.py#L308-L356) · [视觉与几何求解](https://github.com/KunalMGupta/interioragent/blob/f72f1b675c5e9aea93af56e7cfe049c9b456a6b2/IDSDL/constraints.py#L1314-L1366) · [MIT 与资产条款](https://github.com/KunalMGupta/interioragent/blob/f72f1b675c5e9aea93af56e7cfe049c9b456a6b2/README.md#L375-L383) |
| Tencent IP-Adapter · 62e4af9 | 图像编码经投影后供扩散模型使用，图像条件有独立权重，结果是图像。 | 借鉴用户可以控制参考影响力的交互。间作本地按比例混合墙面、地面、软装三组颜色；视觉模式把偏好和选中帧发给模型。参数与扩散模型权重没有换算关系。 | [图像条件和权重](https://github.com/tencent-ailab/IP-Adapter/blob/62e4af9d0c1ac7d5f8dd386a0ccf2211346af1a2/ip_adapter/ip_adapter.py#L140-L186) · [Apache-2.0](https://github.com/tencent-ailab/IP-Adapter/blob/62e4af9d0c1ac7d5f8dd386a0ccf2211346af1a2/LICENSE) |

这次改动直接基于间作已有的 JS、Python 和 Three.js。八个项目用于比较思路，提交中没有引入其实现、权重、数据集或模型素材。仓库的许可列只描述链接中查到的文本。CubiCasa5K 明示非商业限制，InteriorAgent 也把代码许可与模型资产条款分开列出。若后续评估商用模型，需要逐项确认具体权重、数据来源和资产的使用条件。

## 审查发现与验证

以下优先级按是否会误导空间判断、是否影响用户顺利完成一次设计划分。原版链接固定在首版提交，修复链接指向当前分支。

| 优先级 | 原版可观察的问题 | 本版处理及边界 |
| --- | --- | --- |
| 高 | 家具渲染时自动等比缩小、夹住中心坐标。保存值和画面可能不同。两件实体可完全重合。[原渲染](https://github.com/tohnee/fangwu-fuyuan-zhuangxiu/blob/0e3c0080a2570e3a8f54ad25aeb607d94b081164/agent/scene.js#L318-L339) | 直接量取 Three.js 网格的包围盒，按原尺寸渲染。用旋转矩形的分离轴检查家具、墙和门口。地毯和吊灯可与家具共用平面投影。按所选范围自动避让，找不到可用位置时保留问题项。[尺寸](scene.js#L210) · [检查及避让](layout.js) |
| 高 | 在已有实墙上画门时保留整段墙，3D 中门洞仍被墙挡住。[原绘制](https://github.com/tohnee/fangwu-fuyuan-zhuangxiu/blob/0e3c0080a2570e3a8f54ad25aeb607d94b081164/agent/studio.js#L286-L301) | 将点击投影到同一条直墙，用新开口替换对应区间。冲突时保留原数据。支持反向点击、墙端及单独补空隙。[绘制逻辑](plan.js#L40) |
| 高 | 固定灰度阈值 118 漏掉灰墙。旧分区把短距离内任意两条黑线间的空白填满，会抹掉狭窄走廊。[原提取](https://github.com/tohnee/fangwu-fuyuan-zhuangxiu/blob/0e3c0080a2570e3a8f54ad25aeb607d94b081164/agent/media.js#L151-L241) | 用亮度的第 90 百分位估计纸色，阈值取 190 和纸色减 45 的较小值。只在分区栅格内连接同轴的短断口，门洞开口保留在原墙线中。文字密集和透视照片仍需校对。[提取](media.js#L153) |
| 中 | 用户要自行换算图幅宽。手机竖屏首次载入时示例两侧被裁掉。[原相机](https://github.com/tohnee/fangwu-fuyuan-zhuangxiu/blob/0e3c0080a2570e3a8f54ad25aeb607d94b081164/agent/scene.js#L232-L258) | 由已知长度和底图两点求比例。相机在预设机位按场景包围盒各角点、横纵视场角计算取景距离，用户手动旋转后保留机位。[比例](plan.js#L2) · [相机](scene.js#L268) |
| 中 | 四个视频取样帧全部参加配色，片头或人物可能干扰结果。[旧版参考](https://github.com/tohnee/fangwu-fuyuan-zhuangxiu/blob/0e3c0080a2570e3a8f54ad25aeb607d94b081164/agent/studio.js#L361-L385) | 用户勾选有效画面后再取色或发给模型，参考强度可调。装修请求只选择需要的场景字段，户型底图仅在视觉识别户型时发送。视觉复核增加具体冲突提示。[参考帧](studio.js#L490) · [装修请求](studio.js#L600) |

## 前后对照

用同一浏览器和 600 × 400 的合成图走真实文件导入、JSON 保存入口。每张图使用 6 像素线，灰度 0 为黑色、255 为白色。外框内用竖直隔墙分区，隔墙留一个开口。窄走廊样例的两道隔墙相距 48 像素。表内为输出的墙段数和房间数。

| 测试图 | 预期 | 首版 0e3c008 | 本版 |
| --- | --- | --- | --- |
| 黑墙双室 | 6 / 2 | 6 / 2 | 6 / 2 |
| 灰度 150 双室 | 6 / 2 | 0 / 0 | 6 / 2 |
| 灰度 175 双室 | 6 / 2 | 0 / 0 | 6 / 2 |
| 窄走廊三分区 | 8 / 3 | 8 / 2 | 8 / 3 |
| 全白负例 | 0 / 0 | 0 / 0 | 0 / 0 |

这些数量只检查五个确定的回归样例，无法推断真实房源识别率。原四层流水线的栅格墙体交集、图像像素命中率和此处的房间计数使用不同分母。后续真实评测需要给同一批授权户型标注墙段、门窗位置、房间轮廓和已知尺寸，分别统计开口匹配率、房间轮廓交并比和标定后的长度误差。风格评测可使用相同户型和摄影视角，比较仅文字、文字加参考帧、再增加视觉复核时，用户选择哪一版及需要多少次手调。

## 如何复核

在仓库根目录执行以下命令。几何测试使用 Node 22.7+ 的 ES 模块自动识别。浏览器测试使用 Python、Pillow、Playwright、FFmpeg 及 Chromium。原四层流水线的 Python 依赖见[项目说明](../README.md)。

```sh
npm ci --prefix viewer
python3 agent/build.py
node --test agent/geometry.test.mjs
python3 agent/smoke.py --chromium /usr/bin/chromium
python3 -m unittest discover -s tests -v
```

[几何测试](geometry.test.mjs)覆盖非方形底图、开口、旋转碰撞、门洞预留、双件联动、超大物件、局部调整及旧文件。浏览器[回归脚本](smoke.py)运行本机 HTTP 服务，测试手机取景、五张户型、撤销与重做、位置调整、参考图与 WebM、PNG 导出及 JSON 重新打开。视觉服务由模拟响应替代，覆盖请求内容、选择性发送、第二轮校正和无效结果回滚。真实模型的审美质量、耗时及费用仍待实测。
