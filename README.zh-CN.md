# Proof CI

[English](README.md) | **简体中文** | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md) | [Français](README.fr.md) | [Português (Brasil)](README.pt-BR.md)

![Proof CI 可节省约 90% 的 CI 费用。以 1,000 次拉取请求更新为例，GitHub 费用从 180 美元降至 10 美元，Vercel 试点费用从 70 美元降至 14 美元，总计从 250 美元降至 24 美元。](assets/hero.png)

**可信机器上刚通过的测试，无需再付费让 GitHub Actions 重跑一遍。**

借助 Proof CI，开发者和编程智能体在已登记的机器上提交代码时，可以为本地测试结果签名。GitHub Actions 只需几秒钟就能验证签名，跳过重复的依赖安装、构建和测试。在我们自己的仓库中，这让托管 CI 费用降低了约 90%，测试矩阵较大的项目甚至节省了 99% 以上。

[为什么选择 Proof CI](#为什么选择-proof-ci) | [能节省多少费用](#能节省多少费用) | [工作原理](#工作原理) | [信任模型](#信任模型) | [快速开始](#在其他项目中使用-proof-ci) | [命令](#命令)

## 为什么选择 Proof CI

过去，托管 CI 的账单很少引起关注。人手编写和推送代码的速度有限，即使团队很活跃，每天的提交和拉取请求（PR）数量也不算大。每次更新都让 GitHub 跑一遍完整测试，成本还算合理。

编程智能体改变了这笔账。智能体开始编写补丁、修复失败的测试、创建和更新 PR 后，一个仓库每天就可能有数百次提交和 PR 更新。随着智能体的产出增加，托管 CI 的费用也随之攀升。

关掉 CI 也不可取。面对如此频繁的变更，自动化检查是保障代码库稳定的关键。测试仍然要跑，但既然本机已经跑过，就没必要再花钱让云端执行器重复一遍。

Proof CI 把一部分验证工作交给你已经信任并付费使用的机器。先在基准分支中提交一份信任策略，列出认可的签名密钥、测试命令和运行环境。开发者或智能体在已登记的机器上提交代码时，Git 钩子会执行指定检查，并将带签名的测试回执写入提交信息。GitHub Actions 只需几秒即可验证签名，跳过重复工作。对于来自 fork 的 PR、未经认可的密钥、过期回执、基准分支发生变化或受保护文件被修改等情况，系统都会自动运行常规云端 CI。

本仓库发布 0.3.0 版时，发布 PR 只用了 8 秒就完成了回执验证，[跳过了全部 6 个测试作业](https://github.com/ObservedObserver/proof-ci/actions/runs/51255915911)。

## 能节省多少费用

### GitHub Actions

![GitHub 计费分钟数对比。使用 Proof CI 后，原本的 10、30 和 60 分钟均降至 1 分钟，分别节省 90%、96.7% 和 98.3%。](assets/savings.png)

GitHub 对每个作业按整分钟计费。无论测试套件需要 10 分钟还是 2 小时，验证回执都只需几秒钟，按 1 分钟的 Linux 用量计费。

编程智能体全天推送更新时，PR 触发的 CI 运行次数可能只用一两周就达到 1,000 次。下表列出了私有仓库中 1,000 次 PR 更新的费用。

| 每次更新运行的 CI | 未使用 Proof CI | 使用有效回执 | 节省比例 |
| --- | ---: | ---: | ---: |
| Linux 上运行 10 分钟 | $60 | $6 | 90% |
| Linux 上运行 30 分钟 | $180 | $6 | 96.7% |
| Linux 上运行 60 分钟 | $360 | $6 | 98.3% |
| Linux、Windows 和 macOS 各运行 60 分钟 | $4,680 | $6 | 99.87% |

这些数字按 2026 年 12 月的 [GitHub 公开定价](https://docs.github.com/en/billing/reference/actions-runner-pricing) 计算，未扣除套餐内含分钟数。Linux、Windows 和 macOS 的每分钟费用分别为 0.006、0.010 和 0.062 美元。最后一行假设一次可信的本地测试通过即可替代三个平台的检查，适合已经让智能体在本地沙箱中验证各平台的团队。如果仍需依赖 CI 覆盖其他平台，请将对应作业保留在 GitHub 上，只节省本地已运行的部分。每项检查都可以单独配置。

实际节省的金额取决于有多少次运行附带有效回执。没有有效回执的运行，以及你选择保留在 GitHub 上的检查，费用与之前相同。对于标准执行器免费的公开仓库，节省的是排队和运行时间。

### Vercel（试点）

Vercel 的构建也按整分钟计费，标准机器[每分钟 0.014 美元起](https://vercel.com/docs/pricing)。[预览试点](docs/vercel.md)会在本机构建草稿 PR 的预览并上传产物，Vercel 只需处理上传。按估算的 1 分钟计费，原本 5 分钟的构建费用从 0.070 美元降至 0.014 美元，节省 80%。试点还会在每次推送时运行两个短暂的 GitHub 作业，合计约 0.004 美元。PR 标记为可供审查后，Vercel 会照常从源码构建。

页首账单汇总了 1,000 次更新的两项费用，每次更新包括 30 分钟的 Linux CI 和 5 分钟的草稿预览构建。GitHub 费用从 180 美元降至 10 美元，其中回执验证占 6 美元，预览作业占 4 美元。Vercel 费用从 70 美元降至 14 美元。

## 工作原理

![提交时在本地运行测试并为通过结果签名。推送后 GitHub 验证签名。验证通过则跳过完整 CI，按 1 分钟计费。否则照常运行完整 CI。](assets/how-it-works.png)

回执随提交信息一起传递，因此无需托管额外服务，也不用把回执上传到其他地方。在 GitHub Actions 中，验证器直接检查 GitHub 事件和本地 Git 对象，绝不执行 PR 中的代码。

回执在提交信息中只占一行。以下示例来自 0.3.0 版本，签名已截短。

```text
Proof-CI: v2.unit.0.0.1798003467.DstEDKUH5F...UZLLBA
```

签名涵盖仓库、检查项、基准提交、文件树、策略、密钥、环境、时间和结果。任一项不匹配都会触发完整 CI。具体规则见[回执协议](docs/protocol.md)。

### 哪些提交可以跳过 CI

![在 CI 启动前，Proof CI 逐个检查提交，确认签名者可信、CI 版本为最新且代码一致。全部满足时跳过完整 CI，按 1 分钟计费。任一条件不满足就照常运行完整 CI。](assets/routing.png)

Proof CI 在常规 CI 之前检查 PR 中的每个提交。只要有一项检查未通过，就会运行完整 CI。信任关系针对签名者，因此已获信任和尚未获信任的开发者可以在同一仓库中协作。

**回执与特定的 CI 版本绑定。** 仅仅信任签名者还不够。每份回执都记录了测试所依据的确切基准提交和策略。此后如果工作流、测试命令或基准分支上的任何其他内容发生变化，回执就会失效，最新的 CI 将完整运行。旧版 CI 的结果无法用于通过新版检查。

## 功能

![GitHub Actions 凭有效回执跳过安装、构建和测试，将 30 分钟缩短为 1 分钟。Vercel 试点在本地构建草稿预览，将 5 分钟缩短为 1 分钟。自动签名，必要时回退到常规 CI，智能体可读取 JSON 结果，无需托管服务。](assets/features.png)

Proof CI 只需 Node.js 22 或更高版本和 Git，没有运行时依赖。CLI 无需 GitHub API 令牌，CI 也不持有签名私钥。

## 信任模型

Proof CI 采用显式的信任委托机制，不提供远程证明。签名能证明持有获准密钥的签名者声明某个文件树在指定基准和策略下通过了检查，但无法独立证明签名者控制的机器上实际执行了什么。

请只登记你信任其能如实作出上述声明的人员和机器。特定平台、发布和安全敏感的检查应保留在 GitHub 上。来自 fork 的 PR 始终运行完整的云端 CI。启用跳过检查功能前，请阅读[安全说明](SECURITY.md)。

## 在其他项目中使用 Proof CI

先安装经过审查的 CLI 包。检出 Proof CI 的 `v0.3.0` 标签，运行 `npm pack`，再用 `npm install --global ./proof-ci-0.3.0.tgz` 全局安装。然后进入一个将 origin 指向 GitHub 且包含 npm 锁文件的 Node 项目，运行以下命令。

```sh
proof-ci init --tree --workflow
```

审查生成的策略和[工作流](docs/github-actions.md)，确认本地命令和回退命令都适用于你的测试套件。通过常规 CI 合并配置 PR，然后在每个可信克隆中依次运行 `git fetch origin main` 和 `proof-ci install`。如果已有测试工作流，可省略 `--workflow`，将验证器接入现有作业。

如何为检查启用文件树签名并登记开发者密钥，请参阅 [Git 钩子指南](docs/hooks.md)。安装后，你和智能体照常提交、推送并创建 PR，签名结果会随提交信息末尾的简短尾注（Git trailer） 一起传递。需要绑定到具体提交的检查可使用以下模式。

## 精确提交模式

在你管理的项目中，使用 GitHub 上的完整仓库名初始化策略。

```sh
proof-ci init example/widget
```

该命令会在需要时创建本地私钥，并将公钥、`unit` 检查、当前操作系统、CPU 架构和精确的 Node 版本写入 `.proof-ci.json`。请审查生成的命令（默认为 `node --test`），确保未发现任何测试时命令会失败，并保持本地和 CI 命令一致。

提交策略并[安装工作流](docs/github-actions.md)，通过常规 CI 将改动合入目标分支。然后在历史中包含最新基准提交的新分支上提交改动，准备好依赖后运行以下命令。

```sh
git fetch origin main
proof-ci run unit --base origin/main
proof-ci verify unit --base origin/main
```

`run` 将测试日志实时写入 stderr，并向 stdout 输出一条 HTML 注释。将这条注释单独粘贴在 PR 描述的一行中。注释包含与该提交绑定的公开签名回执，因此每次新提交都需要新回执。回执缺失、过期或无效时，常规 CI 仍会运行。

如果只在本地试用，可指定已有提交的本地基准分支，例如 `--base main`。CLI 不会推送分支或修改 PR。

## 命令

| 命令 | 作用 |
| --- | --- |
| `proof-ci init [OWNER/REPO] [--tree] [--workflow]` | 从 origin 推断 GitHub 仓库，可选择启用提交信息尾注并生成工作流。 |
| `proof-ci install [CHECK...] [--base REF] [--manual]` | 配置自动检查，默认使用 `unit` 和 `origin/main`。 |
| `proof-ci uninstall` | 移除 Proof CI 管理的钩子及本地配置。 |
| `proof-ci prepare` | 提交前对暂存内容运行检查或复用结果，向[智能体](docs/agents.md)输出 JSON。 |
| `proof-ci status` | 根据本地配置的基准验证当前 HEAD 的尾注，并输出 JSON。 |
| `proof-ci keygen` | 若签名密钥不存在则创建。仅将公钥输出到 stdout。 |
| `proof-ci run CHECK --base REF` | 从 Git 仓库根目录运行一项获准的检查，通过后签名并输出标记。 |
| `proof-ci verify CHECK --base REF` | 对照当前检出的内容验证本地缓存的回执。退出码非零表示无法复用。 |
| `proof-ci marker CHECK --base REF` | 验证缓存的回执，并以 PR 描述中的注释标记格式输出。 |
| `proof-ci body CHECK --base REF` | 从 stdin 读取 PR 描述，替换对应检查的标记，再将更新后的描述写入 stdout。 |

默认签名密钥位于 `~/.proof-ci/signing.pem`。如需专用密钥，请将 `PROOF_CI_KEY` 指向**仓库检出目录之外**的私钥文件。回执缓存在 Git 目录下的 `proof-ci/` 中，生成的文件不会进入工作树。

## 可选的 Vercel 预览

对于可信的静态网站或 Next.js 项目，还可以[配置草稿预览](docs/vercel.md)。独立的 pre-push 钩子在 Docker 中构建已提交的快照，主分支上的工作流发布预览链接和提交状态。若没有匹配的预览或 PR 已标记为可供审查，则改用 Vercel 托管构建。该试点要求开发者机器具有 GitHub 和 Vercel 访问权限，与测试回执工作流相互独立。

## 参与 Proof CI 开发

在本仓库的可信克隆中，准备好 Node 22 或更高版本和 Git，然后运行以下命令。

```sh
npm run setup
```

运行测试或钩子无需全局安装，也无需安装依赖（可选的 `npm run typecheck` 需要先运行 `npm ci`）。安装脚本会从本地已拉取的 `origin/main` 中读取提交钩子，并将其安装到 Git 目录。如果基准策略尚未认可你的密钥或环境，脚本会输出一份可公开提交审查的登记请求。请求合并后，拉取最新基准并重新运行安装脚本。切勿分享私钥。设备尚未登记的贡献者可以运行 `npm test`，并使用常规 CI。

对于从同一仓库合入 `main` 的 PR，[本项目的工作流](.github/workflows/test.yml)会在分配测试矩阵资源前验证回执，另有独立作业始终执行类型检查。来自 fork 的 PR、缺失或无效的回执，以及对受保护内容的修改都会触发全部 6 个作业。本地测试通过并不能保证所有平台都能通过，因此每次推送到 `main` 时，都会独立地在 Linux、Windows 和 macOS Intel 上使用 Node 22 和 24 运行测试。

## 延伸阅读

- [GitHub Actions 集成](docs/github-actions.md)介绍安装、自动化和回退机制。
- [回执协议与策略](docs/protocol.md)列出具体输入和验收规则。
- [智能体集成](docs/agents.md)介绍 JSON 状态命令和面向编程智能体的仓库指引。
- [更新日志](CHANGELOG.md)列出各版本的改动和升级说明。
- [安全说明](SECURITY.md)涵盖密钥保管、审查和局限性。

采用 [Apache-2.0](LICENSE) 许可证。
