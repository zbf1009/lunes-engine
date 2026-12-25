# 轮司 · Lunes Engine

**编排可能，演绎偶然。**

轮司是一款以转盘为核心的剧情创作引擎。作者可以从几行选项开始主持，逐步加入条件、人物成长和跨轮后果。引擎负责判定、记录与演出，故事由作者来讲。

当前是 **P1 单盘主持原型**。从舞台直接试转，进入编辑页填写标题与选项。权重留空按 1 处理，填 0 表示不参与随机抽取。盘库支持切盘、搜索和复制。暂不包含章节编排、人物成长、可续玩存档与视频导出。

[查看原型路线图](https://github.com/zbf1009/lunes-engine/issues/1) · [按里程碑查看进度](https://github.com/zbf1009/lunes-engine/milestones)

## 本地运行

使用 `.nvmrc` 指定的 Node.js 和随附的 npm，在仓库根目录执行：

```sh
npm ci
npm run dev
```

`npm run check` 运行类型检查、导入边界检查、行为测试和静态构建。`npm run build` 生成部署在根路径的 `dist/`，`npm run build:subpath` 生成部署在 `/lunes-engine/` 的 `dist-lunes-engine/`。请使用本机开发服务器或静态 HTTPS 站点，不要直接双击 HTML。

## 主持与作品文件

编辑选项时可以手动换行。盘面优先印出全名；遇到同名或长文会改用原序号和图例，过密时省去盘内编号。宽屏图例放不下全部候选时，聚焦窗会显示指针附近的选项，主持人仍可点「候选一览」查看完整名单。扇区大小不表示命中概率，点舞台标题旁的说明可核对实际概率。

盘库支持按标题、选项或编号搜索。点一行切盘，也可以右键或用 `Shift+F10` 打开操作菜单。暂停只冻结当前位置，点「停盘」会加速结束这次演出，不会重新抽取。

观众画面供外部录屏使用。空格或点按盘面可以开转、暂停和继续；按 Esc 或点右上角退出。转盘停稳才公布结果，演出过程不改变权重。

工程用 JSON 保存。无法写回原文件时请下载副本并确认文件已落盘，浏览器中的暂存不能代替独立文件。打开 `.pwh` 时只读取第 5、6 版的转盘数据，不改原件，不把选项文案解释成规则。文件内容不同视为不同来源，标题相同也不会合并。

也可在本地转换或逐项核对。以下命令只输出统计和差异位置，`--write` 拒绝覆盖已有文件。请把第三方资料与衍生文件放在仓库外。

```sh
node scripts/check-pwh.mjs ../library.pwh --write ../project.json
node scripts/check-pwh.mjs ../library.pwh --compare ../project.json
```

## 项目约定

- [领域术语](GLOSSARY.md)
- [本地优先的 PWA](docs/adr/0001-local-first-pwa.md)与[用户持有的工程文件](docs/adr/0004-user-owned-files.md)
- [创作能力分层](docs/adr/0002-authoring-scope.md)与[本体的功能边界](docs/adr/0003-core-scope.md)
- [工程助手配置](AGENTS.md)

需求与问题使用 GitHub Issues 跟踪。应用具备可验证的静态构建产物后，计划通过 [Cloudflare Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/git-integration/) 连接 GitHub，将 `main` 分支的成功构建部署为静态资源。核心功能不依赖此托管平台。

## 许可

除另有声明外，本仓库的自有代码、文档和示例采用 [Mozilla Public License 2.0](LICENSE)。使用轮司创作的作品不会因此自动适用 MPL。第三方内容和品牌权利见[许可与商业化边界](docs/adr/0005-license.md)。
