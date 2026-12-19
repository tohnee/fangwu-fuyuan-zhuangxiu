# 叠墅四层立体复原

**[在线查看四层三维模型](https://tohnee.github.io/fangwu-fuyuan-zhuangxiu/after.html)** · **[查看 14 组修复前后对照](https://tohnee.github.io/fangwu-fuyuan-zhuangxiu/)** · [打开原版模型](https://tohnee.github.io/fangwu-fuyuan-zhuangxiu/before.html)

用四张平面图、人工校对配置和图像边缘检测生成交互式三维白模。双击 [离线模型](dist/叠墅4层立体复原.html) 即可查看，需支持 WebGL 的浏览器。原图内嵌，分享前应确认使用范围。

[修复报告](修复验证/修复报告.md) · [14 组前后对照](修复验证/修复对照.html) · [分层指标](修复验证/metrics.csv) · [全部回归测试日志](修复验证/tdd/final.log)

下载仓库后，可直接打开 `修复验证/修复对照.html`，同步放大同一视角的两版截图。保留同目录的 `before.html` 和 `after.html` 即可从对照页进入新旧三维模型。

![分层视图](docs/02_exploded.png)

**模型用途**　用于讨论户型。层高、板厚、门窗高度、楼梯方向及开口为假设，未做现场测绘。负二层推定梯宽只有 0.70 m，低于配置参考值 0.90 m，起步位置与通行路径待核实。不可作为施工或合规依据。

## 重新生成和测试

在仓库根目录运行。复核环境为 Python 3.11、Node 22、macOS arm64。安装 Chromium 只用于截图和浏览器测试。

```bash
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install -r requirements.txt
python3 -m playwright install chromium
(cd viewer && npm ci)
python3 pipeline/plan2model.py
python3 pipeline/validate.py
python3 pipeline/compare.py
python3 viewer/build.py
python3 viewer/shot.py
python3 -m unittest discover -s tests -v
node --test tests/*.cjs
```

- `pipeline/config.json` 记录图名、尺寸链数字、各层标高、人工墙网、房间与主板边界。当前只覆盖这套户型，换图需重新标定。
- `pipeline/extract.py` 检测刻度与像素边缘，横纵方向分别换算，竖向使用 sy。缺口类型来自启发式规则。自动分区用于分析，交付房间来自 rooms_px。
- `pipeline/plan2model.py` 默认 merge 使用校对墙网。无洞口墙在四边差距均不超过 5 cm 且唯一匹配时使用图像墙段。沿法向补足连续像素支持的边缘，保护门窗和楼梯。自动候选保存在每层 extraction 内，可追溯。聚合模型的 26 个洞口均按配置定位。不要把这个数字当作自动门窗识别准确率。
- `--walls auto` 输出纯图像墙体和候选洞口，`--walls curated` 仅按人工墙网。三个模式都会写入 pipeline/geom.json 和 viewer/geom.json，其他模式试验后需重新生成默认版再打包。
- `pipeline/compare.py` 只读，比较楼面上方 1 m 的非玻璃实墙截面。按当前配置比较两种模式和人工墙网，输出双方覆盖率与交并比。三者共享信息，指标仅反映一致性。
- `pipeline/validate.py` 检查分区、洞口、梯段、平台、楼板及房间三角化前的面。merge 与 curated 还检查配置对应和遮挡。遮挡检查使用 1 m 高截面，未模拟行人或全部净空。程序分别报告墙截面相对清理后墙体掩膜的精确率、召回率和 IoU。模型自身的图像输入不能充当独立真值。
- `viewer/build.py` 从配置指定的图片生成 plans.json，核对原图像素尺寸后打包。图片内容变化时应重新跑完整流水线。shot.py 默认离线渲染 14 组场景，也可指定场景名。
- `tests/` 包含实图、合成几何、故障注入、浏览器交互及离线发布边界测试。上传测试用本地替身模拟并发修改，不访问远端。

## 自动部署

每次推送到 `main` 后，[GitHub Actions](https://github.com/tohnee/fangwu-fuyuan-zhuangxiu/actions/workflows/pages.yml) 会检查并发布下面三个已生成的 HTML 文件。也可以在工作流页面选择 `main` 手动部署。

| 在线页面 | 仓库中的发布文件 |
|---|---|
| 前后对照首页 | `修复验证/修复对照.html` |
| 新版模型 `after.html` | `dist/叠墅4层立体复原.html` |
| 原版模型 `before.html` | `修复验证/before.html` |

工作流只发布静态文件。修改建模或查看器源码后，请按上面的步骤重新生成并提交新版 HTML。更新对照截图或指标后，在 `修复验证` 目录运行 `python3 gallery.py` 并提交更新的对照页。

## 数据解释

房间标签展示图面标注，点选后另列平面分区面积、扣洞后楼面面积及平面分区与标注的偏差。扣洞后面积以分区和板面的交集再扣除楼梯井得到，未扣除所有墙体和设备。推定露台不参与标注偏差统计。两间储物间分界有水印遮挡，按可辨线段推断。楼梯区域的短线另存 stair_details_px，避免作为贯穿梯段的普通墙。

层高 2.80 m、板厚 0.12 m、踏面宽度参考下限 0.22 m 和踏步高参考上限 0.20 m 均为本例建模参数。楼梯参数旧版条文引用有误，历史参照见 [GB 50096-2011 第 5.7.3、5.7.4 条](https://gf.cabr-fire.com/article-7235.htm)。具体项目适用规定及真实尺寸需另行核对。
