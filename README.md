# 轮司 · Lunes Engine

**编排可能，演绎偶然。**

轮司是一款以转盘为核心的剧情创作引擎。作者可以从几行选项开始主持，逐步加入条件、人物成长和跨轮后果。引擎负责判定、记录与演出，故事由作者来讲。

项目处于原型准备阶段，尚无可运行版本。首个目标是让作者能手填一组转盘、录制干净的观众画面，并从本地文件继续一段中断的故事。

[查看原型路线图](https://github.com/zbf1009/lunes-engine/issues/1) · [按里程碑查看进度](https://github.com/zbf1009/lunes-engine/milestones)

## 项目约定

- [领域术语](GLOSSARY.md)
- [本地优先的 PWA](docs/adr/0001-local-first-pwa.md)与[用户持有的工程文件](docs/adr/0004-user-owned-files.md)
- [创作能力分层](docs/adr/0002-authoring-scope.md)与[本体的功能边界](docs/adr/0003-core-scope.md)
- [工程助手配置](AGENTS.md)

需求与问题使用 GitHub Issues 跟踪。应用具备可验证的静态构建产物后，计划通过 [Cloudflare Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/git-integration/) 连接 GitHub，将 `main` 分支的成功构建部署为静态资源。核心功能不依赖此托管平台。

## 许可

除另有声明外，本仓库的自有代码、文档和示例采用 [Mozilla Public License 2.0](LICENSE)。使用轮司创作的作品不会因此自动适用 MPL。第三方内容和品牌权利见[许可与商业化边界](docs/adr/0005-license.md)。
