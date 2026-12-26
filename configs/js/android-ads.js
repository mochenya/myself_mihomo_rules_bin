// 客户端调用入口
function main(config) {
  const proxyCount = config?.proxies?.length ?? 0;
  const originalProviders = config?.["proxy-providers"] || {};
  const proxyProviderCount =
    typeof originalProviders === "object"
      ? Object.keys(originalProviders).length
      : 0;

  if (proxyCount === 0 && proxyProviderCount === 0) {
    throw new Error("配置文件中未找到任何代理");
  }

  // 保留订阅中的代理提供者
  config["proxy-providers"] = {
    ...originalProviders,
  };
  // 使用自定义 DNS 配置
  config["dns"] = dnsConfig;
  // 使用自定义策略组
  config["proxy-groups"] = proxyGroupConfig;
  // 使用自定义规则集与路由规则
  config["rule-providers"] = ruleProviders;
  config["rules"] = rules;
  return config;
}

// DNS 服务器地址
const directDns = [
  // 仅用纯 IP DoH：避免二次解析并兼容公共 Wi-Fi
  "https://223.6.6.6/dns-query",
  "https://223.5.5.5/dns-query",
  "https://1.12.12.12/dns-query",
];
const foreignDns = [
  // 国外 DNS（通过 Proxy）
  "https://1.1.1.1/dns-query#Proxy",
  "https://8.8.4.4/dns-query#Proxy",
];
const fallbackDns = [
  // 备用境外 DNS（通过 Proxy）
  "https://1.1.1.1/dns-query#Proxy",
  "https://1.0.0.1/dns-query#Proxy",
  "https://8.8.8.8/dns-query#Proxy",
  "https://8.8.4.4/dns-query#Proxy",
];
const proxyServerDns = [
  // 仅用纯 IP DoH：规避 119.29.29.29 不支持 DoH 并兼容公共 Wi-Fi
  "https://223.6.6.6/dns-query",
  "https://223.5.5.5/dns-query",
  "https://1.12.12.12/dns-query",
];

// DNS 配置
const dnsConfig = {
  enable: true,
  listen: "0.0.0.0:1053",
  ipv6: false,
  "prefer-h3": false,
  "respect-rules": true,
  "use-system-hosts": false,
  "cache-algorithm": "arc",
  "enhanced-mode": "fake-ip",
  "fake-ip-range": "198.18.0.1/16",
  // "fake-ip-range6": "fdfe:dcba:9876::1/64", // 启用 IPv6 时再取消注释
  "fake-ip-filter": [
    "rule-set:fake_ip_filter_text",
    "rule-set:private_domain",
    "rule-set:cn_domain",
    "rule-set:ollama",
  ],
  "default-nameserver": ["tls://223.5.5.5", "tls://223.6.6.6"],
  nameserver: [...directDns], // 默认 DNS (兜底解析，使用国内 DNS)
  fallback: [...fallbackDns], // 备用境外 DNS（通过 Proxy）
  "proxy-server-nameserver": [...proxyServerDns], // 代理节点域名解析
  "direct-nameserver": [...directDns], // 直连 DNS (国内域名)
  "nameserver-policy": {
    "rule-set:cn_domain": [...directDns], // 国内域名 → 国内 DNS
    "rule-set:geolocation-!cn_domain": [...foreignDns], // 国外域名 → 国外 DNS（通过 Proxy）
  },
};

// 策略组通用配置
const groupBaseOption = {
  interval: 300,
  lazy: true,
  timeout: 5000,
  url: "https://www.gstatic.com/generate_204",
  "max-failed-times": 2,
};

// select 类型策略组（手动选择，无需健康检查）
const selectBase = {};

// 地区分组基础配置（继承 groupBaseOption 的健康检查参数）
const regionBase = {
  ...groupBaseOption,
  type: "url-test",
  "include-all": true,
  tolerance: 50,
  "exclude-filter": "(?i)Traffic|Expire|Premium|频道|订阅|ISP|流量|到期|重置",
};

// 策略组
const proxyGroupConfig = [
  // 主策略组
  {
    ...selectBase,
    name: "Proxy",
    type: "select",
    proxies: [
      "AUTO",
      "🇭🇰 | 香港 HK",
      "🇹🇼 | 台湾 TW",
      "🇯🇵 | 日本 JP",
      "🇰🇷 | 韩国 KR",
      "🇺🇸 | 美国 US",
      "🇩🇪 | 德国 DE",
      "🇸🇬 | 新加坡 SG",
      "🇫🇷 | 法国 FR",
      "🇬🇧 | 英国 UK",
      "DIRECT",
      "REJECT",
    ],
    "include-all": true,
    icon: "https://fastly.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/Global.png",
  },
  {
    ...groupBaseOption,
    name: "AUTO",
    type: "url-test",
    "include-all": true,
    tolerance: 50,
    icon: "https://fastly.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/Speedtest.png",
  },
  // 应用策略组
  {
    ...selectBase,
    name: "AI",
    type: "select",
    proxies: [
      "Proxy",
      "AUTO",
      "🇺🇸 | 美国 US",
      "🇹🇼 | 台湾 TW",
      "🇯🇵 | 日本 JP",
      "🇰🇷 | 韩国 KR",
      "🇸🇬 | 新加坡 SG",
      "🇭🇰 | 香港 HK",
      "🇩🇪 | 德国 DE",
      "🇫🇷 | 法国 FR",
      "🇬🇧 | 英国 UK",
    ],
    "include-all": true,
    icon: "https://fastly.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/AI.png",
  },
  {
    ...selectBase,
    name: "Claude",
    type: "select",
    proxies: [
      "AI",
      "Proxy",
      "AUTO",
      "🇺🇸 | 美国 US",
      "🇹🇼 | 台湾 TW",
      "🇯🇵 | 日本 JP",
      "🇰🇷 | 韩国 KR",
      "🇸🇬 | 新加坡 SG",
      "🇭🇰 | 香港 HK",
      "🇩🇪 | 德国 DE",
      "🇫🇷 | 法国 FR",
      "🇬🇧 | 英国 UK",
    ],
    "include-all": true,
    icon: "https://fastly.jsdelivr.net/gh/lobehub/lobe-icons@master/packages/static-png/dark/claude-color.png",
  },
  {
    ...selectBase,
    name: "Gemini",
    type: "select",
    proxies: [
      "AI",
      "Proxy",
      "AUTO",
      "🇺🇸 | 美国 US",
      "🇹🇼 | 台湾 TW",
      "🇯🇵 | 日本 JP",
      "🇰🇷 | 韩国 KR",
      "🇸🇬 | 新加坡 SG",
      "🇭🇰 | 香港 HK",
      "🇩🇪 | 德国 DE",
      "🇫🇷 | 法国 FR",
      "🇬🇧 | 英国 UK",
    ],
    "include-all": true,
    icon: "https://cdn.jsdelivr.net/gh/guaishouxiaoqi/icons@master/Color/Gemini.png",
  },
  {
    ...selectBase,
    name: "ChatGPT",
    type: "select",
    proxies: [
      "AI",
      "Proxy",
      "AUTO",
      "🇺🇸 | 美国 US",
      "🇹🇼 | 台湾 TW",
      "🇯🇵 | 日本 JP",
      "🇰🇷 | 韩国 KR",
      "🇸🇬 | 新加坡 SG",
      "🇭🇰 | 香港 HK",
      "🇩🇪 | 德国 DE",
      "🇫🇷 | 法国 FR",
      "🇬🇧 | 英国 UK",
    ],
    "include-all": true,
    icon: "https://fastly.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/ChatGPT.png",
  },
  {
    ...selectBase,
    name: "Google",
    type: "select",
    proxies: [
      "Proxy",
      "AUTO",
      "🇭🇰 | 香港 HK",
      "🇹🇼 | 台湾 TW",
      "🇯🇵 | 日本 JP",
      "🇰🇷 | 韩国 KR",
      "🇺🇸 | 美国 US",
      "🇩🇪 | 德国 DE",
      "🇸🇬 | 新加坡 SG",
      "🇫🇷 | 法国 FR",
      "🇬🇧 | 英国 UK",
      "DIRECT",
    ],
    "include-all": true,
    icon: "https://fastly.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/Google_Search.png",
  },
  // 地区策略组（按节点名称筛选）
  {
    ...regionBase,
    name: "🇭🇰 | 香港 HK",
    filter: "(?i)香港|HK|🇭🇰",
    icon: "https://fastly.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/Hong_Kong.png",
  },
  {
    ...regionBase,
    name: "🇹🇼 | 台湾 TW",
    filter: "(?i)台湾|TW|🇹🇼",
    icon: "https://fastly.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/Taiwan.png",
  },
  {
    ...regionBase,
    name: "🇯🇵 | 日本 JP",
    filter: "(?i)日本|JP|🇯🇵",
    icon: "https://fastly.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/Japan.png",
  },
  {
    ...regionBase,
    name: "🇰🇷 | 韩国 KR",
    filter: "(?i)韩国|KR|🇰🇷",
    icon: "https://fastly.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/Korea.png",
  },
  {
    ...regionBase,
    name: "🇺🇸 | 美国 US",
    filter: "(?i)美国|US|🇺🇸",
    icon: "https://fastly.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/United_States.png",
  },
  {
    ...regionBase,
    name: "🇩🇪 | 德国 DE",
    filter: "(?i)德国|DE|🇩🇪",
    icon: "https://fastly.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/Germany.png",
  },
  {
    ...regionBase,
    name: "🇸🇬 | 新加坡 SG",
    filter: "(?i)新加坡|SG|🇸🇬",
    icon: "https://fastly.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/Singapore.png",
  },
  {
    ...regionBase,
    name: "🇫🇷 | 法国 FR",
    filter: "(?i)法国|FR|🇫🇷",
    icon: "https://fastly.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/France.png",
  },
  {
    ...regionBase,
    name: "🇬🇧 | 英国 UK",
    filter: "(?i)英国|GB|🇬🇧",
    icon: "https://fastly.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color/United_Kingdom.png",
  },
  // 直连与拦截策略组
  {
    ...selectBase,
    name: "GlobalDirect",
    type: "select",
    proxies: ["DIRECT", "Proxy"],
    "include-all": true,
    icon: "https://fastly.jsdelivr.net/gh/clash-verge-rev/clash-verge-rev.github.io@main/docs/assets/icons/link.svg",
  },
  {
    ...selectBase,
    name: "PrivacyTelemetry",
    type: "select",
    proxies: ["REJECT", "DIRECT", "Proxy"],
    icon: "https://fastly.jsdelivr.net/gh/clash-verge-rev/clash-verge-rev.github.io@main/docs/assets/icons/block.svg",
  },
  {
    ...selectBase,
    name: "GlobalBlock",
    type: "select",
    proxies: ["REJECT", "DIRECT"],
    icon: "https://fastly.jsdelivr.net/gh/clash-verge-rev/clash-verge-rev.github.io@main/docs/assets/icons/block.svg",
  },
];

// 规则集通用配置
const ip_mrs = {
  type: "http",
  behavior: "ipcidr",
  format: "mrs",
  interval: 86400,
  proxy: "Proxy",
};

const domain_mrs = {
  type: "http",
  behavior: "domain",
  format: "mrs",
  interval: 86400,
  proxy: "Proxy",
};

const domain_text = {
  type: "http",
  behavior: "domain",
  format: "text",
  interval: 86400,
  proxy: "Proxy",
};

const class_yaml = {
  type: "http",
  behavior: "classical",
  format: "yaml",
  interval: 86400,
  proxy: "Proxy",
};

const ruleProviders = {
  applications: {
    ...class_yaml,
    url: "https://fastly.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/applications.txt",
    path: "./ruleset/loyalsoldier/applications.yaml",
  },
  private_domain: {
    ...domain_mrs,
    url: "https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo/geosite/private.mrs",
    path: "./ruleset/meta-rules-dat/geosite/private.mrs",
  },
  fake_ip_filter_text: {
    ...domain_text,
    url: "https://fastly.jsdelivr.net/gh/juewuy/ShellCrash@dev/public/fake_ip_filter.list",
    path: "./ruleset/meta-rules-dat/list/fake_ip_filter.list",
  },
  private_ip: {
    ...ip_mrs,
    url: "https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo/geoip/private.mrs",
    path: "./ruleset/meta-rules-dat/geoip/private.mrs",
  },
  cn_domain: {
    ...domain_mrs,
    url: "https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo/geosite/cn.mrs",
    path: "./ruleset/meta-rules-dat/geosite/cn.mrs",
  },
  cn_ip: {
    ...ip_mrs,
    url: "https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo/geoip/cn.mrs",
    path: "./ruleset/meta-rules-dat/geoip/cn.mrs",
  },
  "geolocation-!cn_domain": {
    ...domain_mrs,
    url: "https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo/geosite/geolocation-!cn.mrs",
    path: "./ruleset/meta-rules-dat/geosite/geolocation-!cn.mrs",
  },
  "tld-cn_domain": {
    ...domain_mrs,
    url: "https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo/geosite/tld-cn.mrs",
    path: "./ruleset/meta-rules-dat/geosite/tld-cn.mrs",
  },
  // 广告拦截
  "category-ads_domain": {
    ...domain_mrs,
    url: "https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo/geosite/category-ads@ads.mrs",
    path: "./ruleset/meta-rules-dat/geosite/category-ads@ads.mrs",
  },
  telegram_ip: {
    ...ip_mrs,
    url: "https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo/geoip/telegram.mrs",
    path: "./ruleset/meta-rules-dat/geoip/telegram.mrs",
  },
  // 境外 AI 服务汇总
  category_ai_non_cn_domain: {
    ...domain_mrs,
    url: "https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo/geosite/category-ai-!cn.mrs",
    path: "./ruleset/meta-rules-dat/geosite/category-ai-!cn.mrs",
  },
  // Gemini
  google_gemini: {
    ...domain_mrs,
    url: "https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo/geosite/google-gemini.mrs",
    path: "./ruleset/meta-rules-dat/geosite/google-gemini.mrs",
  },
  // Claude / Anthropic
  anthropic_domain: {
    ...domain_mrs,
    url: "https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo/geosite/anthropic.mrs",
    path: "./ruleset/meta-rules-dat/geosite/anthropic.mrs",
  },
  // ChatGPT / OpenAI
  openai_domain: {
    ...domain_mrs,
    url: "https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo/geosite/openai.mrs",
    path: "./ruleset/meta-rules-dat/geosite/openai.mrs",
  },
  // Google
  google_domain: {
    ...domain_mrs,
    url: "https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo/geosite/google.mrs",
    path: "./ruleset/meta-rules-dat/geosite/google.mrs",
  },
  // Microsoft CN
  "microsoft@cn_domain": {
    ...domain_mrs,
    url: "https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo/geosite/microsoft@cn.mrs",
    path: "./ruleset/meta-rules-dat/geosite/microsoft@cn.mrs",
  },
  // Apple 国内直连（App Store / 系统更新 / 国内 CDN）
  "apple-cn_domain": {
    ...domain_mrs,
    url: "https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo/geosite/apple-cn.mrs",
    path: "./ruleset/meta-rules-dat/geosite/apple-cn.mrs",
  },
  // Apple 中国区（apple.com.cn / iCloud 中国 / 国内 iTunes）
  "apple@cn_domain": {
    ...domain_mrs,
    url: "https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo/geosite/apple@cn.mrs",
    path: "./ruleset/meta-rules-dat/geosite/apple@cn.mrs",
  },
  // 隐私遥测屏蔽
  privacy_telemetry: {
    ...domain_mrs,
    url: "https://fastly.jsdelivr.net/gh/mochenya/myself_mihomo_rules_bin@main/providers/privacy-telemetry.mrs",
    path: "./ruleset/mochen/privacy-telemetry.mrs",
  },
  // Ollama 模型下载域名（Fake-IP 过滤）
  ollama: {
    ...domain_mrs,
    url: "https://fastly.jsdelivr.net/gh/mochenya/myself_mihomo_rules_bin@main/providers/ollama.mrs",
    path: "./ruleset/mochen/ollama.mrs",
  },
  // 自用过滤
  filter: {
    ...domain_mrs,
    url: "https://fastly.jsdelivr.net/gh/mochenya/myself_mihomo_rules_bin@main/providers/filter.mrs",
    path: "./ruleset/mochen/filter.mrs",
  },
};

// 路由规则
const rules = [
  // 本地绕行
  "RULE-SET,private_ip,DIRECT,no-resolve",
  "RULE-SET,filter,GlobalDirect",
  "RULE-SET,private_domain,DIRECT",
  // "RULE-SET,applications,GlobalDirect",

  // 隐私遥测优先于其他通用规则
  "RULE-SET,privacy_telemetry,PrivacyTelemetry",

  // 广告拦截
  "RULE-SET,category-ads_domain,GlobalBlock",

  // Gemini 独立分流，须位于通用 AI 和 Google 前
  "RULE-SET,google_gemini,Gemini",

  // ChatGPT / OpenAI 独立分流，须位于通用 AI 前
  "RULE-SET,openai_domain,ChatGPT",

  // Claude 独立分流，须位于通用 AI 前
  "RULE-SET,anthropic_domain,Claude",

  // 境外 AI 服务汇总，须位于 Google 前
  "RULE-SET,category_ai_non_cn_domain,AI",

  // Google
  "RULE-SET,google_domain,Google",

  // Microsoft CN
  "RULE-SET,microsoft@cn_domain,GlobalDirect",

  // Apple 国内直连，须位于 geolocation-!cn 前
  "RULE-SET,apple-cn_domain,GlobalDirect",
  "RULE-SET,apple@cn_domain,GlobalDirect",

  // 地区分流与兜底
  "RULE-SET,cn_domain,GlobalDirect",
  "RULE-SET,tld-cn_domain,GlobalDirect",
  "RULE-SET,geolocation-!cn_domain,Proxy",

  // 最终 IP 规则
  "RULE-SET,telegram_ip,Proxy,no-resolve",
  "RULE-SET,cn_ip,GlobalDirect,no-resolve",
  "MATCH,Proxy",
];
