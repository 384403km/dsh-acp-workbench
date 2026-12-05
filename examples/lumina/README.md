# Lumina · 实时光学实验室

这组衍生项目来自另一轮同题实现。两版都能在浏览器里搭光路、拖动光学元件、调参数，并实时观察反射、折射和色散。推荐在两版都打开「牛顿分光」，改变棱镜的材料或角度，再切换到双透镜场景。

| 版本 | 适合探索 | 验证 |
| --- | --- | --- |
| [Codex 原生版](codex-native/) | 牛顿分光、光纤波导、双镜会聚、反射花房。平移和缩放时复用已有光路。 | 15 项测试 |
| [Codex + ACP 版](codex-acp/) | 牛顿分光、光纤回声、双透镜接力、折镜共舞。精密测量模式还能在光束上放置光强探针。 | 12 项测试 |

<table>
<tr>
<td><img src="codex-native/docs/preview.png" alt="Lumina 原生版的牛顿分光实验" width="440"></td>
<td><img src="codex-acp/docs/preview.png" alt="Lumina ACP 版的牛顿分光实验" width="440"></td>
</tr>
</table>

## 在本机打开

使用 Node.js 22.12 或更新版本。在各自项目目录运行 `npm ci` 和 `npm run dev`。若想同时打开两版，给启动命令加上不同端口，例如原生版 `npm run dev -- --port 53641`，ACP 版 `npm run dev -- --port 53673`。每个项目都支持 `npm test` 和 `npm run build`。

## 色度数据

两版均使用国际照明委员会（CIE）发布的 1931 2° 标准观察者色匹配函数（2019，CIE 018:2019 表 6）。[数据与引用](https://cie.co.at/datatable/cie-1931-colour-matching-functions-2-degree-observer)

- 原生版在 [`src/spectrum.ts`](codex-native/src/spectrum.ts) 中使用 380–700 nm、10 nm 间隔的内嵌子集。
- ACP 版随附 [`src/cie-1931.csv`](codex-acp/src/cie-1931.csv)，保留 1 nm 原表。

原表和采样子集均按 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) 提供。资料来源和光学模型边界见各版说明。
