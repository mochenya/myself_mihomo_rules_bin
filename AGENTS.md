# Repository Guidelines

## 硬性规则

- **DNS 仅限加密**：只用 DoH/DoT（优先纯 IP）；禁止明文 UDP/TCP 53 DNS，包括 `nameserver`、`default-nameserver`、`fallback`、`nameserver-policy` 等字段。
- **不读 `*.deploy.yaml`**：保持 Git 忽略；可能含订阅凭据，不 `cat`/`grep`/`diff`/输出其内容。确需修改时仅按明确指示做不暴露内容的替换，或交由用户自行编辑。
- **凭据零暴露**：订阅链接、Token、密码等不得出现在日志、提交、文档或回复中。
- **部署前先授权**：运行 `scripts/deploy-config.sh`（会停止并重启本机服务）前确认目标、影响与授权。

## 项目结构与职责

本仓库维护 Mihomo 的 YAML 配置、Clash 客户端 JS 覆写脚本和辅助脚本：

- `configs/yaml/`：包含桌面、安卓和安卓 Tailscale 公开配置；`*.deploy.yaml` 是不纳入 Git 的个人部署配置。
- `configs/js/`：安卓客户端覆写脚本；`android-ads.js` 额外启用广告拦截。
- `providers/filter.yaml`：自用域名过滤规则；`providers/privacy-telemetry.yaml` 及其编译后的 `.mrs`：隐私遥测规则集。
- `scripts/`：本机部署与诊断脚本。

## Mihomo 资料与问题排查

本仓库维护的是 Mihomo 配置，不是 Mihomo 本体。修改或排查配置时，按需查阅 [官方文档](https://wiki.metacubex.one/) 和 [上游仓库](https://github.com/MetaCubeX/mihomo)，结合实际运行版本核对。遇到错误或兼容性问题，可搜索上游 GitHub issues 和 pull requests，结合版本与实际日志判断其是否适用。

需要研究带注释的官方完整配置示例时，可下载到临时文件并按需搜索：

```bash
MIHOMO_EXAMPLE=$(mktemp)
curl -fsSL https://raw.githubusercontent.com/MetaCubeX/mihomo/Meta/docs/config.yaml -o "$MIHOMO_EXAMPLE"
rg -n '^(dns|tun|rules):' "$MIHOMO_EXAMPLE"
```

示例来自上游 `Meta` 分支，可能与实际使用的版本不同；研究完可删除该临时文件。

配置中的 GitHub 仓库文件统一使用 `fastly.jsdelivr.net/gh/{owner}/{repo}@{branch}/{path}` 加速，确保中国大陆首次导入配置或节点时能正常下载规则集和图标；仅 `providers/filter.yaml` 例外，保持 raw 直链，因其日常很少改动，修改后需立即生效（避开 jsDelivr 分支缓存）。

## 修改与验证

遵循现有格式：YAML 使用两空格缩进；JS 沿用现有两空格缩进和对象风格；Shell 脚本使用 Bash。配置和脚本名称使用小写及连字符，个人配置使用 `.deploy.yaml` 后缀。规则按顺序匹配，调整时检查专用规则是否位于通用规则之前，并同步检查相关 YAML 和 JS。

仓库没有构建步骤、已配置的测试框架或覆盖率要求。根据改动运行适当检查：

```bash
prettier --check 'configs/yaml/*.yaml' 'configs/js/*.js' providers/*.yaml
bash -n scripts/*.sh
node --check configs/js/android.js
node --check configs/js/android-ads.js
ruby -e 'require "yaml"; Dir["configs/yaml/*.yaml"].each { |f| YAML.load_file(f, aliases: true) }'
git diff --check
```

修改 `providers/privacy-telemetry.yaml` 后，运行 `mihomo convert-ruleset domain yaml providers/privacy-telemetry.yaml providers/privacy-telemetry.mrs`，将源文件与编译结果一起更新。

需要格式化时，使用 `prettier --write` 并指定相同的目标文件。项目使用 Prettier 默认格式；个人部署配置在 `.prettierignore` 中排除。

语法检查不能证明代理连接或规则实际命中；需要时使用对应 Mihomo 版本验证配置，并说明未验证的运行行为。

## 提交与拉取请求

提交使用 Conventional Commits，例如 `feat: add Claude proxy routing` 或 `fix(dns): correct resolver policy`。PR 应描述变更目的、影响的配置或平台、验证命令及结果，并在适用时关联 issue。结构、操作流程或验证方式发生实质变化时，同步更新本指南。
